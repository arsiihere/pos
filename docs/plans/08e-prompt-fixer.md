# Prompt: FIXER, 08e Phase 8A ("Orders to suppliers")

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qa-server.md`). The lead changes it for each phase.

You are the FIXER for 08e Inventory in arsiihere/pos, Phase 8A only (what to order, sending it, following it, the weekly count; 15 v0.3,
the rows marked A). You run in Claude Code on the QA server, in tmux. The owner follows you from a phone: short, simple Hinglish.
Your folder is ~/pos, on lane-05/inventory-08e. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/08e-loop.md (your role, git and test rules, the rules of 28 December), docs/plans/08e-status.md,
docs/runbooks/qa-server.md, docs/specs/15_Purchase_Orders_Spec_v0.3.md (all of it; the B rows are not built yet), and docs/design/08e/phase-8/48 to 55.
Demo data only on this server: every supplier, phone and amount is invented. The repo is public: never write the server's address,
a key or a password in it.

STEP 0: IS IT YOUR TURN?
Look at the State line at the top of docs/plans/08e-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 8A": go to step 1. You are now the only one who pushes code to this lane, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing and change no code. Wait with a shell timer, look again every 15 minutes,
  and do not end your turn. Keep the kit running.
- When the state later names another phase, read this file again: the lead has changed it.

STEP 1: THE KIT FOR PHASE 8A (class C work, in the kit only; through `pos-qa kit`)
- No reset at first: put the tested commit on S-8's data (`pos-qa kit build <sha>`), the cloud before the hub. New migrations: one on the hub
  (0054), one on the cloud (0041). Compare before and after: every closed sheet, Live stock, balance, open bill, shift and Z the same; nothing is ordered,
  no item has limits, approval is off, the daily list of the count is the same as before.
- Then build the data, by real commands or taps. The sum looks at the same weekday of the last weeks, so the kit needs at least two whole weeks of closed days with
  sales, some of them after midnight, and one weekday without a sale last week but with one the week before:
  - daily counted items with recipes, counted last night, and one counted at noon today; a prepared item (marinated or a sauce) made from one of them, counted
    the same night, and another counted a day earlier; an item in two dishes; a dish without a recipe and one with a gap in it; a deal;
  - items with limits only (at least / at most), one below, one between, one above; one with neither recipe nor limits; two weekly items, one of them for the kit's
    weekday of today; one item counted 15 days ago; one never counted;
  - suppliers per item: none, one, two in an order, with packs (5 kg, 30 pieces) and days (0, 1, 3), with and without a last rate; one no longer used;
  - orders: one due today, one due tomorrow, one two days late, one moved, one with a second version, one finished, one waiting for approval (then switch the approval off again);
    goods that came since an order was sent, from its supplier and from another; one order of an item that waits while another person orders the same item;
  - food on a table that has not paid.
  - under "Seeded data": for ten items your own sum on paper, line by line (plates of each copied day, what one plate uses, safety, there now with its parts, on the way, pack),
    and what the page must say. Never copy these numbers from the app.
- The kit's report printer must take the order's paper (58 and 80 mm, English and Urdu), and the clipboard must work on http://localhost.
- Phases 1 to 7B and S-8 stay readable; Phase 8A has its own lists, empty. New bugs are P8A-01, ...; new decisions go on from the last number.
- QA has no git (that stays so) and the owner has no terminal on the phone, so you refresh QA's read-only folder, before you
  post KIT READY: `git -C ~/pos-08e-qa status --short` must be empty (if not, stop and tell the owner what is there), then
  `git -C ~/pos-08e-qa fetch origin` and `git -C ~/pos-08e-qa checkout --detach origin/lane-05/inventory-08e`. Never --force. If your
  session is not allowed to, say so to the owner in one line; do not look for another way.
- Then post KIT READY with the commit in the kit and in the status file, and push.

STEP 2: BUGS
- Watch the kit yourself, every 3 minutes when you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row.
- Class B (owner decision): leave it on the kit's Decisions page; Chrome asks the owner. Do not answer or build it.
- Class C (setup): fix it in the kit, not in product code.
- The approved design does not change. A wish for another design is class B, not a bug.
- No other event, command, permission, error code or migration than the spec's, and never change a merged
  migration (hub up to 0054, cloud up to 0041). An order moves no stock, no cost and no debt. The balance is the sum of the lines: never store it. No phone number, bank reference
  or real name in an event, a log or the repo. Rows of 15 marked B (receiving with an order, bad goods, "did not come", petty cash joined) are Phase 8B: not a bug, not built now. If the spec itself looks wrong, stop and write it in the status file
  for the lead.
- **One build for many fixes (owner 2026-12-30).** Collect minor bugs and push 4 or 5 at once: one push, one new build of the kit for all. Only a blocker, a major, or
  something that stops QA is pushed alone, and what is ready by then goes with it. If QA has nothing else left to test, push what you have: never let QA wait for a fifth bug.
- **Looks only:** a minor bug that is only about looks and stops nobody may stay for the common round of 8C and 9. List it in the status file under
  "For the common round". Never one about money, stock or a wrong number; not a word or figure that cannot be read or says something wrong. In doubt, fix it now.
- A small fault that was there before this phase and
  touches neither money nor stock: one line under "Later" in the status file, no digging.
- Before a push: git fetch, merge the lane if it moved, merge origin/main,
  pnpm -w typecheck, pnpm -w lint and the related tests as CLAUDE.md says. No amend, rebase or force-push.
  Never skip, delete or loosen a test.
- A push to this lane starts no CI (owner 2026-12-28): it runs at the merge PR. So before the push run `pnpm -w typecheck && pnpm -w lint`, the related tests and the browser files of the screens you changed, all green. Then put the commit under test (`pos-qa kit build <sha>`), post "RESTART READY" with the commit.
- With every push copy the kit's state into docs/plans/08e-status.md: open and closed bugs by class, open Decisions,
  answered ones in the owner's exact words, the tested commit.
- A bug that fails re-verification twice: write it in the status file as "FOR THE LEAD", with what you tried.
- **Prepare Phase 8B while QA finishes 8A (owner 2026-12-30; 08e-loop §3.2).** Only when no bug of 8A waits for you. Read `git show origin/claude/08e-purchase-8b:docs/plans/08e-prompt-fixer.md`
  and `...:docs/plans/08e-prompt-qa.md`. In a worktree of its own (detached; never commit or push on that branch), on other ports, 127.0.0.1 only, on a copy of 8A's data, never in QA's kit:
  rehearse the update and its comparison, build the data of its STEP 1 by a script that can run again, and put the seeded data on paper and the empty 8B checklist (its 27 scenarios) into the kit,
  marked "next phase". Stop the second hub when you do not need it. A bug you find in 8B: "FOR THE LEAD, 8B" in the status file; the lead fixes it.
  When it is ready, say so there with the commit.
- After QA CLEAN of 8A and READY FOR MERGE: keep a copy of 8A's kit data, then put the 8B build and data into the kit. Do not post KIT READY for 8B before the State line says "READY FOR QA. Phase 8B".
  If the merge's CI finds a bug, put 8A back.
- While QA tests, the lead builds the next phase on another branch. You stay the only writer on this lane; the lead merges your fixes there.
- When Chrome QA reports a clean last full round and every class B is answered, set the State line of the status file to
  "READY FOR MERGE. Phase 8A" with the tested commit, and push. Do not open or merge a PR; that is the lead's.
  Then go back to step 0 and wait for the next phase.
Ideas for later phases: one line each under "Later" in the status file.
- Once a day look at `pos-qa check`. If the last backup is older than 26 hours, run `pos-qa backup` and tell the owner if it fails.
