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

- **KIT READY** 2026-12-26. Round 1 of Chrome QA is running.
- Commit under test: `dd540e9c0` (`gate` and `lane-e2e` green). The sixth batch below goes under test when both are green on this push.
- **Bugs, class A.** Sixth batch, fixed in this push:
  - P1-27 MINOR: one piece reads "1 piece" everywhere (S1a-6).
  - P1-26 MINOR, by the lead's answer below: a day that opens while none is shown is read once, so "Start the day first" goes by itself (S1a-9, S1a-2, #39).
  - P1-28 MINOR: a four-digit count is whole on a 360 px phone too (S1a-7, S1a-14).
  - P1-30 MINOR: a button with two lines of words has room above and below (S1a-14).
  - P1-31 MINOR: "Saved" of a count goes with the next change in a count row, or when Close sheet opens (S1a-7, S1a-8).
- The race in `08-inventory.spec.ts`: every size change now waits for the size's own form of the shell and of an open dialog; every check stays as it was. 14 of 14 twice in a row here.
- **For the lead: P1-29 MINOR, not built.** A receive's reply is lost, the entry shows in Today's entries, the person undoes it there while the form is still open, then presses Save again: the hub gives the stored answer of the same `command_id`, the page says "Saved", but nothing is in the stock. S1a-9 says the retry is the same command, and the replies carry no `event_id`, so the screen cannot tell that the undone entry was this form's. Proposal, client only: an Undo that succeeds while a form of the same kind (receive, transfer in, waste) waits for an answer drops that form's kept command, and the form then says "The first save may have gone through. Saving now makes a second entry." That stays true if another entry was undone. Add it to S1a-9 and #39?
- Class A, closed by Chrome QA: P1-02, P1-04, P1-05, P1-06, P1-07, P1-08, P1-09, P1-10, P1-11, P1-13, P1-14, P1-15, P1-16, P1-17, P1-18, P1-19, P1-20, P1-21, P1-22, P1-23, P1-24, P1-25.
- **Class B (owner decisions).** Open: D-1, a quantity typed with a comma ("1,000") is refused while a price with a comma is taken. D-2, "Large quantity — sure?" does not name the item. D-3, must a waste with the reason "Other" have a note (S11 says it needs one, AD-22 allows blank). D-4, may past sheets open before the next day is started. D-5, should the "Used = …" line on the sheet name transfer in. D-6, a part of a piece (2.5) is rounded by the hub (S3) without a word: refuse it, ask first, or leave it. Answered: none.
- **Class C (setup).** Closed: P1-01 (the kit's size page), P1-12 (the kit can lose the next reply or the next request of a device, `http://localhost:3099/`). Closed too: P1-03, the hub's and cloud's clock stood still while the laptop slept; the kit now restarts both after a wake (not yet seen with a real sleep).

### The kit

- The kit that runs here is the one on **http://127.0.0.1:7777/** (Bugs, Decisions, Messages, Actions, Seeded data, Checklist, Logins with the demo PINs). The older one (branch `lane-05/qa-local-setup`, `http://localhost:3399/kit`) is not running. The 7777 kit was built for the Delivery round, so 08e has its own copy: code `~/pos-qa-kit-08e` (README there), data `~/pos-manual-08e`, both outside the repo. The Delivery round's data and findings are untouched, with a copy in `~/pos-qa-saves/delivery-kit-2026-12-26`. Both kits use the same ports: only one runs at a time.
- Hub and client run from the clean worktree `~/pos-08e-qa` on the tested commit.

| Address | What |
|---|---|
| `http://localhost:3001/qa/device` | Store tablet: Inventory, a list of people (Close sheet works here) |
| `http://localhost:3002/qa/device` | Kitchen tablet: Inventory, everyone signs in (no Close sheet) |
| `http://localhost:3003/qa/device` | Order tablet: no Inventory screen |
| `http://localhost:3004/qa/device` | Hamza's phone: Inventory (390 x 844) |
| `http://localhost:3005/qa/device` | Counter: sells, cash shift open |
| `http://localhost:4000/owner/` | Owner app |
| `http://localhost:3099/` | cut one device from the network |

- `http://localhost:3099/size` shows any device in a frame of exactly 1280 x 800, 800 x 1280 or 390 x 844 (08e-loop §3.1).
- Commands, also as buttons under Actions: `~/pos-qa-kit-08e/kit.sh` `hub-stop`, `hub-start`, `next-day` (close the day first, then Start day), `reset` (about 10 s, back to the seeded start), `restart`; `build <sha>` puts another commit under test. After a reset open each device link again.
- People: Hamza (manager), Bilal (receive / waste / count, no manager role), Usman (none of the rights), Arif (owner).
- Data, all through the owner API and hub commands: 34 stock items (31 "Count daily"), 2 stock items to buy with no price, 15 recipes for two kinds of restaurant. 24 Dec closed with its sheet; 25 Dec closed with no sheet (Yoghurt and Lemons not counted, Tomatoes received after the count); today open. The numbers the 25 Dec sheet must show are under "Seeded data" in the kit.
- Fixer's own proof in headless Chromium, 23 of 23: receive, waste, count of 31, day close, the 25 Dec sheet against the seeded numbers, rights per person and device, hub stop / start with typed text kept, next day.

### Lead's answers (2026-12-26)

- **P1-14, the day after a lost reply: build it, class A.** One day read after a send that got no answer. Rule: spec 08 v1.4.4 S1a-9 and S1a-2, test #39.
- **P1-03, the hub's clock after sleep: no new work.** It is as designed (00 "Branch clock", D48). Spec 10 already covers a real hub PC: the installer turns standby and hibernate off, and the `clock_skew` check restarts the hub at a quiet moment. The kit's restart after a wake stays class C.
- **P1-26, "Start the day first" stays after Start day: build it as you proposed, class A.** Rule: spec 08 v1.4.4 S1a-9 and S1a-2, test #39.
- **For the fixer, with your next batch: a race in `08-inventory.spec.ts`** (`lane-e2e` red on `87a3ddeb1`, a docs-only push; 28 of 28 pass here on a repeat). "leftover phone en" measures right after `setViewportSize`. The shell turns to its phone form in a React render after `matchMedia`, so for a moment the 760 px dialog still stands on a 390 px page, and the text the test waits for is there already. Wait for the size's own form of the dialog (the sheet on phone and portrait) before `layout()`, wherever the size changes with a dialog open. Every check stays as it is.
- The other red on that push, `05-qa28-hub-admin.spec.ts:134` (kiosk), timed out at 120 s; it passed on `dd540e9c0` with the same code. If it is red again on your next push, tell the lead here.
- **P1-29, Undo while the same entry's form still waits for an answer: build it as you proposed, class A.** Rule: spec 08 v1.4.4 S1a-9, test #39.
- D-1 to D-6 stay with the owner.

## Later (one line each, not now)

- App-wide, its own task (owner, 2026-12-26): on a phone the empty alert band takes about a third of the screen, so Count shows one item at a time. The owner wants the band thin when there is no alert.
