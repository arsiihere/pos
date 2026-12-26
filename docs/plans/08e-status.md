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

## The server (2026-12-26)

- The kit, the fixer and Chrome QA move from the owner's laptop to a server. Guide `docs/runbooks/qa-server.md`, script `tools/qa-server/setup.sh`, prompts `docs/plans/08e-prompt-fixer.md` and `docs/plans/08e-prompt-qa.md`.
- **KIT READY ON THE SERVER** 2026-12-26, commit under test `51e8c9f5e` (same product code as `e84b74ee9`; `gate` and `lane-e2e` green). No fixer, QA or kit runs on the laptop any more.
- Proof: 34 bugs and D-1 to D-7 as on the laptop before the copy; the fixer's browser proof 23 of 23 (sign-in and receive on `localhost:3001`, the 25 Dec sheet against the seeded numbers, hub stop / start, next day), then a reset; the kit comes up by itself from nothing (`pos-kit` service, 4 s); `pos-qa check`: only SSH can be reached from outside.
- Class C, fixed in the kit: hub and cloud listened on every address (`systemd-run` drops the loopback file, now given to each unit by name); `restart` did not start the kit page and the devices when nothing ran; the laptop's paths and LAN address in the hub's settings; the client build was not in the copy.
- From the laptop, never pushed before: P1-33 and P1-34 (three commits, merged) and the start of P1-32 (finished here).

## QA (fixer fills)

- **KIT READY** 2026-12-26. Round 1 of Chrome QA is running.
- Commit under test: `c20a2b3b2` (`gate` and `lane-e2e` green). The ninth batch below goes under test when both are green on this push.
- **Bugs, class A.**
- Class A, seventh batch, on the QA hub, waiting for Chrome QA's re-check:
  - P1-29 MINOR, by the lead's answer below: an Undo that succeeds drops the kept command of a waiting form of its kind; the form says "Saving now makes a second entry" and its next Save is a new command (S1a-9, #39).
- Class A, eighth batch, on the QA hub, waiting for Chrome QA's re-check:
  - P1-32 MAJOR, by the lead's answer below, the one hub change of the phase: with no day open, a day that a later sheet has passed is no longer offered for the count; the page says "Start the day first" (§6.6, S14, #43).
  - P1-33 MAJOR: a closed day shown by itself has "Back to today" as soon as a day is open, also one started on another device (S1a-3, #38).
  - P1-34 MAJOR: "‹ Inventory" from the closed sheet no longer opens the finished day again, and a day with a sheet offers no counts (S1a-3, S1a-9, S14, #38).
- Class A, closed by Chrome QA: P1-02, P1-04, P1-05, P1-06, P1-07, P1-08, P1-09, P1-10, P1-11, P1-13, P1-14, P1-15, P1-16, P1-17, P1-18, P1-19, P1-20, P1-21, P1-22, P1-23, P1-24, P1-25, P1-26, P1-27, P1-28, P1-30, P1-31.
- **Class B (owner decisions).** Open: none. Answered: D-1 to D-7, see "Owner's decisions" below; in the kit too, in the owner's words. Ninth batch, built in this push: D-1, D-3, D-4, D-6 (S1a-15, #44). Next: D-2, D-5, D-7.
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
- **P1-32, last night's count opens a day that refuses every number: build it in Phase 1, in this lane, by the fixer.** It is the one hub change of the phase. Only the default day of `inventory-day` changes (spec 08 v1.4.4 §6.6, S14, test #43). `RecordCount`'s own default stays. Tried by the lead on `e84b74ee9`: in `DAY_ROW`, replace the `LEFT JOIN daily_sheets … IS NULL` of the default with `AND NOT EXISTS (SELECT 1 FROM daily_sheets ls WHERE ls.day_seq >= l.seq)`; 16 of 17 tests in `day-view.int.test.ts` pass, and the one that fails pins the old default (its case with a later sheet follows §6.6 now, and opens that day by its id for its other assertions).

### Owner's decisions (2026-12-26, in the owner's words)

The fixer copies these to the kit's Decisions page. The rule for each is spec 08 v1.4.4 **S1a-15**, test #44.

| # | The owner's words | Built by |
|---|---|---|
| D-1 | "Accept "1,000" as 1000 in quantity, same as in price." | fixer, this phase, screen only |
| D-2 | "Yes, "Large quantity, sure?" must name the item." | fixer, this phase, screen only |
| D-3 | "Yes, the waste reason "Other" must have a note." | fixer, this phase, screen only |
| D-4 | "Yes, past sheets open any time, even before the next day is started." | fixer, this phase, screen only |
| D-5 | "Yes, name transfer in on the "Used =" line." | fixer, this phase, screen only |
| D-6 | "Do not round silently. Refuse 2.5 eggs and say whole pieces only. Half a dozen is fine, it is 6 pieces." | fixer, this phase, screen only |
| D-7 | "Other words: say the last night has no sheet, so there is no opening count. "First sheet" only for the real first one." | fixer, this phase, screen only |

None of D-1 to D-7 needs a hub change. The hub change of this phase is P1-32 alone. Suggested order: P1-32 with D-4 (the same page state), then D-1, D-3 and D-6 (the same form checks), then D-2, D-5 and D-7.

### Fixer's notes for the lead

- D-1: a number whose first comma group begins with 0 ("0,500") is refused too: it is more likely a half than 500.
- `vitest related` with a change in `i18n/en.ts` runs 471 test files (9 minutes on the server).

## Later (one line each, not now)

- App-wide, its own task (owner, 2026-12-26): on a phone the empty alert band takes about a third of the screen, so Count shows one item at a time. The owner wants the band thin when there is no alert.
