# 02q status

Method: `docs/plans/02q-loop.md`. The lead writes this file until `READY FOR QA`; the fixer adds the kit's state with every push until `READY FOR MERGE`.

**State: BUILDING. Phase 1.** The lead builds; there is no server yet (owner's yes to the phases, 28 Dec 2026).

| Phase | State |
|---|---|
| 1. Ground | tasks 2, 3 done; 5: the hub part done, the tablet part open |
| 2. Scan and choose | – |
| 3. To the kitchen | – |
| 4. Bill and calls | – |
| 5. The look | – |
| Load, isolation, trial | – |
| 6. Design C and comforts | – |
| 7. Suggestions | – |
| 8. PDF, report | – |

Server: not created (loop §3). Open Decisions: none. Later: –

## Phase 1: what is done and what is open

| Part | State | Proof |
|---|---|---|
| 2. Ids, status words, codes, events | done | `packages/domain`, `packages/events` tests |
| 3. `submitRound` out of `SubmitOrder` | done | every hub test under `test/orders` and `test/delivery` passes, none of them changed |
| 5. Nobody's table, on the hub | done | `apps/hub/test/tables/claim-table.int.test.ts` (18), all of `test/tables` |
| 5. Nobody's table, on the tablet: "Nobody's table · I'll take it", names in lists and the audit | open | – |
| H-4: a late alert (`slip_warning`) for a guest's order; managers when nobody is there | open | – |
| Task 1 rows: 02a X-5, 02b X-6, 03a X-7a | open | – |
| Two fresh reviews of tasks 3 and 5 | open | – |
| Full CI by hand | open | the whole hub suite is too slow for this session (2 cores); `client-dist.int.test.ts` needs a client build and fails here for that reason only |
