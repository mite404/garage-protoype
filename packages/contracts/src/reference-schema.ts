import { z } from "zod";
import {
  canonicalValue,
  extractedClaim,
  fieldSchema,
} from "@signal-desk/contracts/evidence-schema";

type Field = z.infer<typeof fieldSchema>;

/** Shown wherever a reference appears; a manual describes the build, not this vehicle. */
export const referenceLabel = "Manufacturer reference · not evidence about this vehicle";

const spec = extractedClaim.pick({
  field: true,
  value: true,
  unit: true,
  page: true,
  excerpt: true,
});

/** A specialist-supplied spec sheet. Each spec cites a verbatim excerpt from its text. */
export const referenceInput = z
  .object({
    name: z.string().trim().min(1).max(200),
    text: z.string().min(1).max(15000),
    permission: z.enum(["synthetic", "permissioned"]),
    provenance: z.string().trim().min(1).max(1000),
    specs: z.array(spec).min(1).max(20),
  })
  .strict();

/** The specialist's approval names the exact build the reference describes. */
export const referenceApproval = z
  .object({
    referenceId: z.string().min(1).max(200),
    make: z.string().trim().min(1).max(200),
    model: z.string().trim().min(1).max(200),
    year: z.number().int().min(1900).max(2100),
    build: z.string().trim().min(1).max(500),
  })
  .strict();

// Stored reference as read back; approval fields are null until a specialist approves it.
export type Reference = {
  id: string;
  name: string;
  specs: (z.infer<typeof spec> & { start: number; end: number })[];
  approval: Omit<z.infer<typeof referenceApproval>, "referenceId"> | null;
};

// A reviewed vehicle fact with the claim it cites.
export type ReviewedFact = {
  field: Field;
  value: string;
  unit: string;
  sourceName: string;
  page: number;
  excerpt: string;
};

/** One field where a reviewed seller claim and an approved reference disagree. */
export type ReferenceConflict = {
  field: Field;
  question: string;
  claim: ReviewedFact;
  reference: { name: string; value: string; unit: string; page: number; excerpt: string };
};

/** Result for one approved reference; unmatched references are never compared. */
export type ReferenceCheck = {
  referenceId: string;
  name: string;
  label: string;
  approval: NonNullable<Reference["approval"]>;
  match: "matched" | "unmatched";
  reason: string;
  conflicts: ReferenceConflict[];
};

function canonical(field: string, value: string, unit: string) {
  try {
    return canonicalValue(field, value, unit);
  } catch {
    return null;
  }
}

// Make may name either the chassis or the body builder; year and model must both agree.
function mismatch(approval: NonNullable<Reference["approval"]>, facts: Map<Field, ReviewedFact>) {
  const same = (field: Field, expected: string) => {
    const fact = facts.get(field);
    return fact && canonical(field, fact.value, fact.unit) === canonical(field, expected, "");
  };
  if (!facts.has("year") || !facts.has("model"))
    return "Review the vehicle's year and model before comparing it with a reference.";
  if (!same("year", String(approval.year)) || !same("model", approval.model))
    return "The reference's year or model differs from the reviewed vehicle.";
  if (!same("chassisManufacturer", approval.make) && !same("bodyBuilder", approval.make))
    return "The reference's make matches neither the reviewed chassis nor body builder.";
  return null;
}

function display(value: string, unit: string) {
  return `${value} ${unit}`.trim();
}

/** Compares reviewed vehicle facts with approved references, field by field.
 * Never decides which side is right: a modification or a seller mistake are both possible.
 * Unapproved references are ignored, and values in different units are not compared.
 */
export function checkReferences(references: Reference[], facts: ReviewedFact[]): ReferenceCheck[] {
  const reviewed = new Map(facts.map((f) => [f.field, f])); // ReviewedFact[] → Map<Field, ReviewedFact>
  return references.flatMap((reference): ReferenceCheck[] => {
    const { approval } = reference;
    if (!approval) return [];
    const base = {
      referenceId: reference.id,
      name: reference.name,
      label: referenceLabel,
      approval,
    };
    const reason = mismatch(approval, reviewed);
    if (reason) return [{ ...base, match: "unmatched", reason, conflicts: [] }];
    const conflicts = reference.specs.flatMap((s): ReferenceConflict[] => {
      const claim = reviewed.get(s.field);
      if (!claim || claim.unit !== s.unit) return []; // ponytail: no unit conversion; gal vs L is skipped
      if (canonical(s.field, claim.value, claim.unit) === canonical(s.field, s.value, s.unit))
        return [];
      return [
        {
          field: s.field,
          question: `${reference.name} lists ${display(s.value, s.unit)}, but the reviewed claim says ${display(claim.value, claim.unit)}. Was it modified, or is the claim wrong?`,
          claim,
          reference: { name: reference.name, ...s },
        },
      ];
    });
    return [{ ...base, match: "matched", reason: "", conflicts }];
  });
}
