# Prompt: FIXER, 08e Phase 5

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qa-server.md`). The lead changes it for each phase.

You are the FIXER for 08e Inventory in arsiihere/pos, Phase 5 only (S-5 and S-7: the bill of a delivery,
now or later, and a check of a rate that looks wrong). You run in Claude Code on the QA server, in tmux. The owner follows you from a phone: short, simple Hinglish.
Your folder is ~/pos, on lane-05/inventory-08e. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/08e-loop.md (your role, git and test rules), docs/plans/08e-status.md,
docs/runbooks/qa-server.md, docs/specs/08_Inventory_Costing_Spec_v1.4.8.md Part D §3.6 (E5-1 - E5-12) and §8.7 (E5-13 - E5-20) with
tests #72 - #82, and the pictures in docs/design/08e/phase-5/ (21 to 29).
Demo data only on this server. The repo is public: never write the server's address, a key or a password in it.

STEP 0: IS IT YOUR TURN?
Look at the State line at the top of docs/plans/08e-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 5": go to step 1. You are now the only one who pushes code to this lane, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing and change no code. Wait with a shell timer, look again every 15 minutes,
  and do not end your turn. Keep the kit running.
- When the state later names another phase, read this file again: the lead has changed it.

STEP 1: THE KIT FOR PHASE 5 (class C work, in the kit only; through `pos-qa kit`)
- First the update, before any reset: put the tested commit on Phase 4's data (`pos-qa kit build <sha>`). The hub runs migration
  0052; the cloud has no migration. Every old sheet, Live stock quantity, last delivery and today's cost must be the same as
  before, to the last digit. Old deliveries without a price must stand under Deliveries, "Amount missing". Write what you
  compared in the kit. Any other change is class A: stop and look.
- Then reset, with this data:
  - at least 6 items with an earlier delivery and its rate, 2 that were never bought, 2 with a set price in the owner app and no
    delivery, 1 counted in pieces;
  - deliveries of the last days: with every amount; with a bill total and one rate missing; with no amount at all; one of these
    before the last closed sheet; and more than 20 in all, so that "Show more" shows;
  - today open and partly counted, the day before closed with its sheet.
- Write under "Seeded data" each delivery with its rate and your own sum of today's cost for 3 items, and by which real taps QA
  gets a refused delivery whose items were counted that night ("lose the next answer" or hub-stop, count and close on the other
  tablet, then Try again).
- Phases 1 to 4 stay readable; Phase 5 has its own lists, empty. "Lose the next answer" and the size page stay.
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
- No other event, command, permission, error code or migration than the spec's, and never change hub migration 0052 without the
  lead. An amount never moves stock and never changes a closed sheet. If the spec itself looks wrong, stop and write it in the status file
  for the lead.
- 3 to 5 bugs per push. Before a push: git fetch, merge the lane if it moved, merge origin/module-02b-tk,
  pnpm -w typecheck, pnpm -w lint and the related tests as CLAUDE.md says. No amend, rebase or force-push.
  Never skip, delete or loosen a test.
- Wait for gate and lane-e2e green, put the commit under test (`pos-qa kit build <sha>`), post "RESTART READY" with the commit.
- With every push copy the kit's state into docs/plans/08e-status.md: open and closed bugs by class, open Decisions,
  answered ones in the owner's exact words, the tested commit.
- A bug that fails re-verification twice: write it in the status file as "FOR THE LEAD", with what you tried.
- When Chrome QA reports a clean last full round and every class B is answered, set the State line of the status file to
  "READY FOR MERGE. Phase 5" with the tested commit, and push. Do not open or merge a PR; that is the lead's.
  Then go back to step 0 and wait for the next phase.
Ideas for later phases: one line each under "Later" in the status file.
- Once a day look at `pos-qa check`. If the last backup is older than 26 hours, run `pos-qa backup` and tell the owner if it fails.
