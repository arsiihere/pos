# 08e status

Method: `docs/plans/08e-loop.md`. Lane `lane-05/inventory-08e`. The lead writes this file until `READY FOR QA`; the fixer adds the kit's state with every push until `READY FOR MERGE`.

**State: PHASE 1 (S-1a) READY FOR QA. The fixer is the one writer of code now.** Code to test: `ec803943b` (the commits after it change only this file and the CI timing list).

| Phase | State |
|---|---|
| 1. S-1a screen design | READY FOR QA |
| 2 – 8 | not started |

## Phase 1: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | design approved, rounds 1 and 2 fixed | `docs/specs/08_Inventory_Costing_Spec_v1.4.4.md` Part D §8.3 (S1a-1 – S1a-14) |
| 2 | Built with TDD | built, tests #37 – #42 green locally | `InventoryDesign.test.tsx`, `qty.test.ts`, `inventory-kit.test.ts`, `e2e/08-inventory.spec.ts` |
| 3 | CI green (`gate`, `lane-e2e`), `08-` in `SET` | done | `ec803943b`: `gate` run 51858988292, `lane-e2e` run 51858988283; `08-inventory.spec.ts` 6 of 6 in the log |
| 4 | Chrome QA clean | — | |
| 5 | Lead review | — | |
| 6 | Merged to `main` | — | |

## Log

- 2026-12-25: lane at `0a232274c`, level with `origin/module-02b-tk` (`976819034`). `gate` and `lane-e2e` were still running on it when Phase 1 started.
- 2026-12-25: both green on `0a232274c`. Spec review round 1: 0 BLOCKER, 6 MAJOR, 8 MINOR, 1 NIT; fixes after the design is approved. Design pictures shown to the owner.
- Unapproved draft code, not part of this lane: branch `claude/great-mccarthy-7efd2d`.
- 2026-12-25: owner approved the design with changes (Urdu pictures, "Prepared", the difference in words, no role named, Receive for many items). Pictures in `docs/design/08e/`. **A design change after this is a new decision, not a bug.** Spec fixed (all 15 findings of round 1). Round 2 (last): 0 BLOCKER, 3 MAJOR, 6 MINOR, all fixed.
- 2026-12-25: built, screens compared by the lead with `docs/design/08e/` at 1280 × 800, 800 × 1280 and 390 × 844, en and ur. CI green.
- Not in the pictures, by the spec or the app (not bugs): the app's own top bar and alert strip above the page; "Count last night's day"; the item's figures behind a tap on its name; rule 4 "Count only what you keep"; "Count" in the missing-counts box. "Close sheet" shows only on a device with a list of people (05a D-1, unchanged).

## QA (fixer fills)

- Tested commit:
- Bugs open / closed, class A:
- Class B (owner decisions), open and answered in the owner's words:
- Class C (setup):

## Later (one line each, not now)

