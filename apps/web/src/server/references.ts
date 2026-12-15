import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  checkReferences,
  referenceApproval,
  referenceInput,
  type Reference,
  type ReviewedFact,
} from "@signal-desk/contracts/reference-schema";
import type { Actor } from "./access";
import { manufacturerReferences } from "./db-schema";
import { orm } from "./db";
import { AppError } from "./errors";
import { evidenceTransaction, packet } from "./evidence";
import { locate } from "./imports";
import { parseInput } from "./validation";

// Reference text is stored and cited, never sent to a model, so it cannot steer any tool call.
function citedSpecs(pages: string[], specs: ReturnType<typeof referenceInput.parse>["specs"]) {
  return specs.map((spec) => {
    const at = locate(pages[spec.page - 1], spec.excerpt);
    if (!at)
      throw new AppError(
        422,
        "INVALID_INPUT",
        `The ${spec.field} excerpt must occur exactly once on page ${spec.page}.`,
      );
    return { ...spec, ...at };
  });
}

/** Stores a synthetic or permissioned spec sheet, unapproved. It never becomes vehicle evidence.
 * @throws {AppError} For denied access or an excerpt not found exactly once on its page.
 */
export async function addReference(actor: Actor, opportunityId: string, raw: unknown) {
  const input = parseInput(referenceInput, raw);
  const pages = input.text.split("\f"); // string → string[]
  const specs = citedSpecs(pages, input.specs);
  return evidenceTransaction(actor, opportunityId, async (db) => {
    const id = randomUUID();
    await orm(db).insert(manufacturerReferences).values({
      id,
      opportunity_id: opportunityId,
      owner_id: actor.userId,
      name: input.name,
      pages,
      permission: input.permission,
      provenance: input.provenance,
      specs,
    });
    return { id };
  });
}

/** Records the specialist's approval and the exact build the reference describes. Once only.
 * @throws {AppError} For denied access or an unknown or already approved reference.
 */
export async function approveReference(actor: Actor, opportunityId: string, raw: unknown) {
  const input = parseInput(referenceApproval, raw);
  return evidenceTransaction(actor, opportunityId, async (db) => {
    const updated = await orm(db)
      .update(manufacturerReferences)
      .set({
        make: input.make,
        model: input.model,
        year: input.year,
        build: input.build,
        approved_by: actor.userId,
        approved_at: sql`clock_timestamp()`,
      })
      .where(
        and(
          eq(manufacturerReferences.id, input.referenceId),
          eq(manufacturerReferences.opportunity_id, opportunityId),
          isNull(manufacturerReferences.approved_at),
        ),
      )
      .returning({ id: manufacturerReferences.id });
    if (!updated.length)
      throw new AppError(404, "NOT_FOUND", "Unapproved reference not found for this deal.");
    return { id: input.referenceId };
  });
}

/** Lists the deal's references and compares approved ones with reviewed, visible claims.
 * Specialist-only; buyer and public projections never read this table.
 * @throws {AppError} For denied access.
 */
export async function getReferenceChecks(actor: Actor, opportunityId: string) {
  return evidenceTransaction(
    actor,
    opportunityId,
    async (db, vehicleId) => {
      const rows = await orm(db)
        .select()
        .from(manufacturerReferences)
        .where(eq(manufacturerReferences.opportunity_id, opportunityId))
        .orderBy(asc(manufacturerReferences.created_at), asc(manufacturerReferences.id));
      const references: Reference[] = rows.map((r) => ({
        id: r.id,
        name: r.name,
        specs: r.specs,
        approval:
          r.approved_at && r.make && r.model && r.year !== null && r.build
            ? { make: r.make, model: r.model, year: r.year, build: r.build }
            : null,
      }));
      const evidence = await packet(db, actor, opportunityId, vehicleId);
      const facts = evidence.facts.flatMap((fact): ReviewedFact[] => {
        if (fact.kind !== "reviewed") return [];
        const claim = evidence.claims.find((c) => c.id === fact.claimId && c.visible);
        return claim
          ? [
              {
                field: fact.field,
                value: fact.value,
                unit: fact.unit,
                sourceName: claim.sourceName,
                page: claim.page,
                excerpt: claim.excerpt,
              },
            ]
          : [];
      });
      return {
        references: references.map((r) => ({
          id: r.id,
          name: r.name,
          approved: r.approval !== null,
        })),
        checks: checkReferences(references, facts),
      };
    },
    "specialist",
    "read",
  );
}

export type ReferenceChecks = Awaited<ReturnType<typeof getReferenceChecks>>;
