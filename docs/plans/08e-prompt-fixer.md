# Prompt: FIXER, 08e Phase 3

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qa-server.md`). The lead changes it for each phase.

You are the FIXER for 08e Inventory in arsiihere/pos, Phase 3 only (S-2, S-3, S-9: any item can be counted
and received, and the sheet says what is not in its calculation). You run in Claude Code on the QA server, in tmux. The owner follows you from a phone: short, simple Hinglish.
Your folder is ~/pos, on lane-05/inventory-08e. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/08e-loop.md (your role, git and test rules), docs/plans/08e-status.md,
docs/runbooks/qa-server.md, docs/specs/08_Inventory_Costing_Spec_v1.4.6.md Part D §3.4 (E3-1 - E3-14) and §8.5 (E3-15 - E3-20) with
tests #51 - #64, and the pictures in docs/design/08e/phase-3/ (12 to 16).
Demo data only on this server. The repo is public: never write the server's address, a key or a password in it.

STEP 0: IS IT YOUR TURN?
Look at the State line at the top of docs/plans/08e-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 3": go to step 1. You are now the only one who pushes code to this lane, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing and change no code. Wait with a shell timer, look again every 15 minutes,
  and do not end your turn. Keep the kit running.
- When the state later names another phase, read this file again: the lead has changed it.

STEP 1: THE KIT FOR PHASE 3 (class C work, in the kit only; through `pos-qa kit`)
- First the update, before any reset: put the tested commit on Phase 2's data (`pos-qa kit build <sha>`). The hub runs
  migration 0051 and counts its inventory again from the events. Every old sheet must open as before, and Live stock's
  quantities must be the same as before the update; a cost may change only as E3-14 says. Write the numbers from before and
  after in the kit. Any other change is class A: stop and look.
- Then reset, with this data added:
  - three counted prepared items the sheet cannot calculate: one without a recipe, one whose recipe is not complete, one that
    uses nothing counted daily; and one prepared item with a full recipe, as before;
  - two dishes without a recipe, one of them cheap; one dish with an option that has no recipe;
  - at least 60 items that are not counted daily (flour, napkins, packets), some with an old priced delivery;
  - 25 Dec: counted at night, then 5 kg more of one item sold after the count, one item counted as Estimated. Its sheet is not
    closed. Under "Seeded data" write what the sheets of 25 Dec and today must show, with your own sum: opening, used, recipes
    say, the difference from its low to its high end, the money, and the box "Not in this calculation".
- Phases 1 and 2 stay readable; Phase 3 has its own lists, empty. "Lose the next answer" and the size page stay.
- Then post KIT READY with the commit in the kit and in the status file, and push.

STEP 2: BUGS
- Watch the kit yourself, every 3 minutes when you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row.
- Class B (owner decision): leave it on the kit's Decisions page; Chrome asks the owner. Do not answer or build it.
- Class C (setup): fix it in the kit, not in product code.
- The approved design does not change. A wish for another design is class B, not a bug.
- No new event, command, permission, error code or migration, and never change migration 0051 without the lead. A fix in the
  hub's sums (usage, the close, the average, the projection) needs a failing hub test with your own numbers in it, and the
  random-history test #60 green. If the spec itself looks wrong, stop and write it in the status file for the lead.
- 3 to 5 bugs per push. Before a push: git fetch, merge the lane if it moved, merge origin/module-02b-tk,
  pnpm -w typecheck, pnpm -w lint and the related tests as CLAUDE.md says. No amend, rebase or force-push.
  Never skip, delete or loosen a test.
- Wait for gate and lane-e2e green, put the commit under test (`pos-qa kit build <sha>`), post "RESTART READY" with the commit.
- With every push copy the kit's state into docs/plans/08e-status.md: open and closed bugs by class, open Decisions,
  answered ones in the owner's exact words, the tested commit.
- A bug that fails re-verification twice: write it in the status file as "FOR THE LEAD", with what you tried.
- When Chrome QA reports a clean last full round and every class B is answered, set the State line of the status file to
  "READY FOR MERGE. Phase 3" with the tested commit, and push. Do not open or merge a PR; that is the lead's.
  Then go back to step 0 and wait for the next phase.
Ideas for later phases: one line each under "Later" in the status file.
- Once a day look at `pos-qa check`. If the last backup is older than 26 hours, run `pos-qa backup` and tell the owner if it fails.
