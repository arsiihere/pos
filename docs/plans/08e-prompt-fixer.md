# Prompt: FIXER, 08e Phase 4

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qa-server.md`). The lead changes it for each phase.

You are the FIXER for 08e Inventory in arsiihere/pos, Phase 4 only (S-4: closing the day reminds about the count;
it never stops the day). You run in Claude Code on the QA server, in tmux. The owner follows you from a phone: short, simple Hinglish.
Your folder is ~/pos, on lane-05/inventory-08e. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/08e-loop.md (your role, git and test rules), docs/plans/08e-status.md,
docs/runbooks/qa-server.md, docs/specs/08_Inventory_Costing_Spec_v1.4.7.md Part D §3.5 (E4-1 - E4-5) and §8.6 (E4-6 - E4-12) with
tests #66 - #71, and the pictures in docs/design/08e/phase-4/ (17 to 20).
Demo data only on this server. The repo is public: never write the server's address, a key or a password in it.

STEP 0: IS IT YOUR TURN?
Look at the State line at the top of docs/plans/08e-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 4": go to step 1. You are now the only one who pushes code to this lane, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing and change no code. Wait with a shell timer, look again every 15 minutes,
  and do not end your turn. Keep the kit running.
- When the state later names another phase, read this file again: the lead has changed it.

STEP 1: THE KIT FOR PHASE 4 (class C work, in the kit only; through `pos-qa kit`)
- First the update, before any reset: put the tested commit on Phase 3's data (`pos-qa kit build <sha>`). The cloud runs
  migration 0038; the hub has no migration. Every old sheet, Live stock and the setting of a branch that never chose
  ("Remind") must be right. Write what you compared in the kit. Any other change is class A: stop and look.
- Then reset, with this data:
  - at least 8 items counted daily, one of them a prepared item without a recipe (counted, no shortage calculation);
  - today open and partly counted, with a cash shift that QA can close: at least 4 items not counted, so that "+N" shows;
  - the day before closed WITH its sheet, so that QA starts without an old reminder.
- QA must be able to go through several evenings and mornings: "next-day", or closing the day and Start day in the app. Write
  under "Seeded data" how to reach each of these four, by real taps: a day closed with items not counted; a day closed with
  all counted and no sheet; two business days on one date; a second branch or a reset where no sheet was ever made.
- Devices: the Counter needs Manager tools and no Inventory screen; the Store tablet needs both Inventory and Manager tools.
- Phases 1 to 3 stay readable; Phase 4 has its own lists, empty. "Lose the next answer" and the size page stay.
- Then post KIT READY with the commit in the kit and in the status file, and push.

STEP 2: BUGS
- Watch the kit yourself, every 3 minutes when you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row.
- Class B (owner decision): leave it on the kit's Decisions page; Chrome asks the owner. Do not answer or build it.
- Class C (setup): fix it in the kit, not in product code.
- The approved design does not change. A wish for another design is class B, not a bug.
- No new event, command, permission, error code or migration, and never change migration 0038 without the lead. No guard: a fix
  must never stop or delay closing or starting a day. If the spec itself looks wrong, stop and write it in the status file
  for the lead.
- 3 to 5 bugs per push. Before a push: git fetch, merge the lane if it moved, merge origin/module-02b-tk,
  pnpm -w typecheck, pnpm -w lint and the related tests as CLAUDE.md says. No amend, rebase or force-push.
  Never skip, delete or loosen a test.
- Wait for gate and lane-e2e green, put the commit under test (`pos-qa kit build <sha>`), post "RESTART READY" with the commit.
- With every push copy the kit's state into docs/plans/08e-status.md: open and closed bugs by class, open Decisions,
  answered ones in the owner's exact words, the tested commit.
- A bug that fails re-verification twice: write it in the status file as "FOR THE LEAD", with what you tried.
- When Chrome QA reports a clean last full round and every class B is answered, set the State line of the status file to
  "READY FOR MERGE. Phase 4" with the tested commit, and push. Do not open or merge a PR; that is the lead's.
  Then go back to step 0 and wait for the next phase.
Ideas for later phases: one line each under "Later" in the status file.
- Once a day look at `pos-qa check`. If the last backup is older than 26 hours, run `pos-qa backup` and tell the owner if it fails.
