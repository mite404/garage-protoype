import Link from "next/link";
import MunicipalityWorkspace from "@signal-desk/catalog/municipality-workspace";
import { requireActor } from "@/server/auth";
import { getMunicipalityWorkspace } from "@/server/municipalities";
import { readStreams } from "@/server/streaming";
import { getOrganizationGrowth } from "@/server/growth-views";
import { GrowthSummary } from "../../growth-profile";
import { AppError } from "@/server/errors";
import ChatAdapter from "../../chat-adapter";
import { getReferenceChecks } from "@/server/references";
import { referenceLabel, type ReferenceCheck } from "@signal-desk/contracts/reference-schema";

export const dynamic = "force-dynamic";

/** Loads authorized municipality data and renders its shared catalog presentation. */
export default async function MunicipalityPage({ params }: { params: Promise<{ id: string }> }) {
  let workspace;
  let streams;
  let growth;
  const conflicts: { id: string; title: string; checks: ReferenceCheck[] }[] = [];
  try {
    const actor = await requireActor();
    workspace = await getMunicipalityWorkspace(actor, (await params).id);
    streams = await readStreams(actor, workspace.acquisitions[0].id);
    growth =
      actor.role === "specialist"
        ? await getOrganizationGrowth(actor, workspace.organization.id)
        : null;
    for (const deal of workspace.acquisitions)
      conflicts.push({
        id: deal.id,
        title: deal.title,
        checks: (await getReferenceChecks(actor, deal.id)).checks,
      });
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    return (
      <main id="main-content" className="municipal-main py-10">
        <h1>Department unavailable.</h1>
        <p className="mt-4">{error.message} No private records have been loaded.</p>
        <Link className="quiet-button mt-6" href="/desk">
          Back to departments
        </Link>
      </main>
    );
  }
  const { organization, acquisitions } = workspace;
  const flagged = conflicts.flatMap(({ id, title, checks }) =>
    checks.flatMap((check) => check.conflicts.map((conflict) => ({ id, title, conflict }))),
  ); // per-deal checks → flat conflict rows
  const enrichment = (
    <>
      {growth && <GrowthSummary profile={growth} />}
      {flagged.length > 0 && (
        <section aria-labelledby="reference-conflicts">
          <h2 id="reference-conflicts">Manufacturer reference conflicts</h2>
          <p className="mt-1 text-xs text-muted-foreground">{referenceLabel}</p>
          {flagged.map(({ id, title, conflict }) => (
            <p key={`${id}-${conflict.field}`} className="mt-3 text-sm">
              <Link href={`/desk/opportunities/${encodeURIComponent(id)}`}>{title}</Link>:{" "}
              {conflict.question}
            </p>
          ))}
        </section>
      )}
    </>
  );
  return (
    <MunicipalityWorkspace
      workspace={workspace}
      enrichment={growth || flagged.length ? enrichment : undefined}
      chat={
        <ChatAdapter
          subjectId={acquisitions[0].id}
          context={`${organization.city} · ${organization.unit || organization.name}`}
          initialStreams={streams}
        />
      }
    />
  );
}
