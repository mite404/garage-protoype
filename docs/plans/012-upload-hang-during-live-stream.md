---
linear: ETH-84
github: 25
filed: 2026-10-19
---
# Stop source uploads hanging while the workbench stream is open

## Status
- **Goal**: Every source upload finishes promptly, with success or the expected lock timeout,
  while the workbench's live stream is open on the same deal.
- **Initial priority**: P2
- **Effort**: Medium
- **Risk**: MEDIUM
- **Category**: bug
- **Planned at**: commit `f434eee`, 2026-12-15

## Why this matters

A specialist uploading seller documents while the workbench page is open can wait over 100
seconds for a request that then fails. The page shows "Saving…" with no outcome. While the
request hangs it holds the vehicle row lock, so every other change to that deal also stalls or
fails. The hosted database has no idle-in-transaction timeout, so a stuck transaction holds its
locks until its connection dies.

## Current state

* Reproduced on Node (`next start`) and on the OpenNext Worker against the spike Supabase
  project. The steps: open `/desk/opportunities/:id`, then send a text upload, a PDF upload and
  a page render for the same deal at once, four rounds. Some uploads fail fast with the expected
  5-second lock timeout (`503`). On both runtimes, at least one round instead hangs past a
  100-second client timeout.
* During a hang, `pg_stat_activity` showed:
  * An upload transaction stuck on `insert into evidence_blockers`, waiting on another
    transaction's ID.
  * A second upload waiting on `select … from vehicles … for update`.
  * The live-stream read transaction sitting `idle in transaction`, waiting on its client.
* The live stream (`GET /api/v1/desk/opportunities/:id/stream`) calls `readStreams` every
  350 ms. That calls `getAssistance`, which runs `evidenceTransaction(..., "read")`, a
  transaction that takes `FOR SHARE` locks on the vehicle and opportunity.
* Inside that read, `readInquiry` calls `ensureBlocker` (`assistance.ts`), which inserts
  `inquiry:<id>` rows into `evidence_blockers`, and then updates the blocker's state. So a read
  path writes, and an upload's transaction can block on that uncommitted write.
* Why the read transaction then idles instead of committing is not yet known. It is the gap that
  turns a lock wait into a hang.
* `idle_in_transaction_session_timeout` is `0` on the Supabase project.

## Approach

Find the hang's root cause before changing anything. The leading hypothesis has two halves. The
read path writes blocker rows, so a read can hold a lock an upload needs. The read transaction
also stalls with that write uncommitted, likely by waiting on a second pooled connection or on
work outside its transaction client. Reads should never write. The likely fix is to create
`inquiry:` blockers when an inquiry is created or routed, and keep `getAssistance` read-only.

Rejected:

* Raising or lowering `lock_timeout` only moves where the wait ends.
* A session-wide idle timeout alone ends the stuck transaction but keeps the cause. It is still
  worth adding as a backstop, set per transaction, after the root cause is fixed.
* Serializing all evidence work through one queue would hide the bug behind latency.

## Scope

* In: `apps/web/src/server/assistance.ts` (`ensureBlocker`, `readInquiry`, `getAssistance`)
  and `apps/web/src/server/evidence.ts` (`evidenceTransaction`, `addSource`).
* In: where inquiries are created or routed, if blocker creation moves there.
* Out: the stream route's 350 ms polling design. Polling is not the bug; a read that writes is.
* Out: Cloudflare-specific changes. The hang reproduces on Node.

## Steps

* Reproduce with an automated concurrency test against a local database: one stream poller,
  plus concurrent text and PDF uploads to one vehicle.
* Capture `pg_stat_activity` and `pg_locks` during the hang, and find what the idle read
  transaction is waiting on in JavaScript.
* Make `getAssistance` read-only by creating `inquiry:` blockers at inquiry creation or routing.
  Backfill existing inquiries that lack one.
* Add a per-transaction `idle_in_transaction_session_timeout` backstop in `beginLocked`.

## Test plan

* The new concurrency test fails on the current code: at least one upload exceeds 30 seconds.
* After the fix, every upload in the same test finishes within 10 seconds, with either success
  or the `503` lock timeout.
* Existing evidence, assistance and streaming tests pass unchanged.
* A read of a deal with an unrouted inquiry still shows its blocker.

## Done when

* No upload in the concurrency test hangs, on Node or the OpenNext Worker.
* `getAssistance` performs no inserts or updates.
* No `idle in transaction` session older than 30 seconds remains after the test.

## Findings

* On 2026-12-15 the hang did not reproduce at `f434eee`: 17 local runs, 6 more with about
  10 ms of added round-trip delay, and 36 requests against the spike project through the
  transaction pooler (Node, `next start`, live stream open). Every request returned 200; on the
  spike, uploads took 4 to 5 seconds and page renders about 9.
* The read path did write: a test that snapshots each blocker row's `xmin` showed every
  assistance read rewriting every inquiry blocker. That test now guards the fix.
* No request path takes a second pooled connection inside a transaction; with the pool limited
  to one connection, only `retryImport` did, and it is not on this path.
* The fix creates the `inquiry:` blocker with the inquiry, updates it on routing changes, and
  resolves it in the evidence projection refresh. No backfill was needed: every inquiry was
  created in the same transaction as its first read, and the spike had none without a blocker.
* The OpenNext Worker was not rerun. The backstop bounds any remaining stall to 30 seconds.

## Notes

* Risk: MEDIUM. Moving blocker creation changes when blockers appear, which the assistance and
  handoff flows read.
* Found while verifying PR #24 (OpenNext website and import queue); see
  `docs/opennext-spike.md` and that PR's description.
