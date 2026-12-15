"use client";
import type { FormEvent } from "react";
import { fieldLabels } from "@signal-desk/contracts/evidence-schema";
import { referenceLabel } from "@signal-desk/contracts/reference-schema";
import type { ReferenceChecks } from "@/server/references";

type Check = ReferenceChecks["checks"][number];

function approvalCommand(form: FormData, referenceId: string) {
  return {
    referenceId,
    make: String(form.get("make") ?? ""),
    model: String(form.get("model") ?? ""),
    year: Number(form.get("year")),
    build: String(form.get("build") ?? ""),
  };
}

function Approve({
  id,
  pending,
  approve,
}: {
  id: string;
  pending: boolean;
  approve: (command: unknown) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    approve(approvalCommand(new FormData(event.currentTarget), id));
  }
  return (
    <form className="mt-3" onSubmit={submit}>
      <fieldset disabled={pending}>
        <div className="form-grid">
          <div>
            <label htmlFor={`make-${id}`}>Make</label>
            <input id={`make-${id}`} name="make" required maxLength={200} />
          </div>
          <div>
            <label htmlFor={`model-${id}`}>Model</label>
            <input id={`model-${id}`} name="model" required maxLength={200} />
          </div>
          <div>
            <label htmlFor={`year-${id}`}>Year</label>
            <input id={`year-${id}`} name="year" type="number" required min={1900} max={2100} />
          </div>
          <div>
            <label htmlFor={`build-${id}`}>Build</label>
            <input id={`build-${id}`} name="build" required maxLength={500} />
          </div>
        </div>
        <button className="quiet-button mt-3 w-full">Approve for this build</button>
      </fieldset>
    </form>
  );
}

function Conflicts({ check }: { check: Check }) {
  if (check.match === "unmatched")
    return <p className="mt-2 text-xs text-muted-foreground">{check.reason}</p>;
  if (!check.conflicts.length)
    return <p className="mt-2 text-xs text-muted-foreground">No reviewed claim conflicts.</p>;
  return check.conflicts.map((conflict) => (
    <div key={conflict.field} className="mt-3">
      <span className="state state-conflict">{fieldLabels[conflict.field]}</span>
      <p className="mt-2 text-sm">{conflict.question}</p>
      <blockquote className="mt-2 text-xs text-muted-foreground">
        {conflict.claim.sourceName}, page {conflict.claim.page}: {conflict.claim.excerpt}
      </blockquote>
      <blockquote className="mt-1 text-xs text-muted-foreground">
        {conflict.reference.name}, page {conflict.reference.page}: {conflict.reference.excerpt}
      </blockquote>
    </div>
  ));
}

/** Specialist-only spec comparison. Flags questions; never decides which side is right. */
export default function ReferencePanel({
  view,
  pending,
  approve,
}: {
  view: ReferenceChecks;
  pending: boolean;
  approve: (command: unknown) => void;
}) {
  if (!view.references.length) return null;
  return (
    <section className="evidence-panel context-panel" aria-labelledby="references-heading">
      <h2 id="references-heading">Manufacturer references</h2>
      <p className="mt-2 text-xs text-muted-foreground">{referenceLabel}</p>
      {view.references.map((reference) => {
        const check = view.checks.find((c) => c.referenceId === reference.id);
        return (
          <div key={reference.id} className="mt-5">
            <h3 className="text-sm font-semibold">{reference.name}</h3>
            {check ? (
              <>
                <p className="mt-1 text-xs text-muted-foreground">
                  {check.approval.year} {check.approval.make} {check.approval.model} ·{" "}
                  {check.approval.build}
                </p>
                <Conflicts check={check} />
              </>
            ) : (
              <Approve id={reference.id} pending={pending} approve={approve} />
            )}
          </div>
        );
      })}
    </section>
  );
}
