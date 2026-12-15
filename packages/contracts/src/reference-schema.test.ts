import assert from "node:assert/strict";
import { test } from "node:test";
import { checkReferences, type Reference, type ReviewedFact } from "./reference-schema";

const cite = { sourceName: "Seller note", page: 1, excerpt: "x" };
const facts: ReviewedFact[] = [
  { field: "year", value: "2014", unit: "", ...cite },
  { field: "model", value: "Pumper", unit: "", ...cite },
  { field: "bodyBuilder", value: "Pierce", unit: "", ...cite },
  { field: "tankCapacity", value: "1,000", unit: "gal", ...cite },
  { field: "pumpCapacity", value: "1500", unit: "gpm", ...cite },
];
const spec = (
  field: "tankCapacity" | "pumpCapacity",
  value: string,
  unit: "gal" | "gpm" | "L",
) => ({
  field,
  value,
  unit,
  page: 2,
  excerpt: `${field} ${value}`,
  start: 0,
  end: 10,
});
const reference = (overrides: Partial<Reference> = {}): Reference => ({
  id: "ref-1",
  name: "Pierce 2014 Pumper spec",
  specs: [spec("tankCapacity", "750", "gal"), spec("pumpCapacity", "1500", "gpm")],
  approval: { make: "pierce", model: "PUMPER", year: 2014, build: "Arrow XT 1500" },
  ...overrides,
});

test("a mismatched tank flags one conflict citing both sides; a matching pump flags none", () => {
  const [check] = checkReferences([reference()], facts);
  assert.equal(check?.match, "matched");
  assert.deepEqual(
    check?.conflicts.map((c) => [c.field, c.claim.value, c.reference.value, c.reference.page]),
    [["tankCapacity", "1,000", "750", 2]],
  );
});

test("unapproved references produce nothing at all", () => {
  assert.deepEqual(checkReferences([reference({ approval: null })], facts), []);
});

test("a reference for another year, model or make is never compared", () => {
  for (const approval of [
    { make: "Pierce", model: "Pumper", year: 2015, build: "b" },
    { make: "Pierce", model: "Tanker", year: 2014, build: "b" },
    { make: "Spartan", model: "Pumper", year: 2014, build: "b" },
  ]) {
    const [check] = checkReferences([reference({ approval })], facts);
    assert.equal(check?.match, "unmatched");
    assert.deepEqual(check?.conflicts, []);
  }
  const [unreviewed] = checkReferences(
    [reference()],
    facts.filter((f) => f.field !== "year"),
  );
  assert.equal(unreviewed?.match, "unmatched");
});

test("values in different units are not compared", () => {
  const [check] = checkReferences(
    [reference({ specs: [spec("tankCapacity", "2839", "L")] })],
    facts,
  );
  assert.deepEqual(check?.conflicts, []);
});
