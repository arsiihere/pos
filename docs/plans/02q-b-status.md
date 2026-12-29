# 02q status, line B (Phases 7 and 8)

Method: `docs/plans/02q-loop.md` §2, "Two lines". Line A's state is in `02q-status.md` on `qr/02q-table-ordering`.

**State: READY FOR QA. Line B.** This branch is Phase 8 with everything before it, and Phase 5's repairs up to `48e7153e1`. From now only line B's fixer pushes code here, until `READY FOR MERGE`.

| Phase | State |
|---|---|
| 7. Suggestions, dishes of the day, video, most ordered, after the meal, who added what | built, waits for its kit |
| 8. PDF, the owner's report | built, waits for Phase 7's QA |

## From the lead, 30 Dec 2026

1. First your own kit (prompt, step 1A). Take your time for the search over the ports, folders and database names: a mix-up with line A costs both of us a day.
2. The first thing after the kit is up: `free -m` with both lines at rest and during one `pos-heavy pnpm -w typecheck`, into this file.
3. Phase 5's last two repairs were not yet looked at by QA when this branch was made. The lead brings what comes after them.
4. **The lead's check of this branch:** typecheck clean, 922 related tests, `02q-journey` 2 of 2. Once, in the first run after a new build, its first test looked for the kitchen ticket (`tickets(mark, 'karahi')`, line 129) before it was printed; alone it passed twice. It asks once, right after "Order received"; the printer comes a moment later. With your first push let that line wait for the ticket (`expect.poll`), same number, nothing loosened.

## For line A

(faults of Phases 1 to 6 that this line met: one line each)

## Later

(faults that `main` has too)
