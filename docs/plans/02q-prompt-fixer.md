# Prompt: FIXER, 02q Phase 4

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qr-server.md`). The lead changes it for each phase.

You are the FIXER for 02q Table QR ordering in arsiihere/pos, Phase 4 only (after the order: how far the food is, calls, the bill on the phone, asking for it, the phones at a table, and what the staff and the desk see of it). You run in Claude Code on the 02q server, in tmux. The owner follows you from a phone: short, very simple Hinglish.
Your folder is ~/pos, on qr/02q-table-ordering. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/02q-loop.md, docs/plans/02q-status.md, docs/runbooks/qr-server.md, docs/specs/02q_Table_QR_Spec_v1.2.md §3.2, §3.6, §3.7, §3.11, §6.1 – §6.5, §7.1, §8.1, §8.2 (the rows B-8 to B-11 are new), and the code in `apps/hub/src/guest` and `apps/client/src/features/guest` with its tests.
Demo data only. The repo is public: never write the server's address, a key or a password in it. Never touch lane-05/inventory-08e or anything of 08e.

STEP 0: IS IT YOUR TURN?
The State line at the top of docs/plans/02q-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 4": step 1. You are now the only one who pushes code to this branch, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing. You may build the kit meanwhile. Look again every 15 minutes with a shell timer; do not end your turn.
- When the state names another phase, read this file again.

STEP 1: THE KIT (everything it has stays)
- Pull, build the kit from the tested commit, the client's `guest` entry too. The hub's document for the owner has a new field (`sums.qr`): the kit's cloud must be built from the same commit, before the hub.
- **The kitchen by one tap each:** on the page with the phones side by side, the kitchen screen and the Pass too, so that Start, Done, Ready, Served and each taken back can be watched on a phone.
- **Settings through the owner's way:** progress on and off, time on and off, bill on and off, the shortcuts "Water" and "Clean the table" (kind `call`).
- **Time:** the clock 6 minutes on (a call rings again), 2 hours on (the paid bill is gone).
- Two parties one after the other at one table must take under a minute: an action that pays and cleans it.
- Refresh QA's folder as before. Then KIT READY for Phase 4 with the commit in the kit and in the status file.

STEP 2: BUGS
- Look at the kit every 3 minutes while you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row. A fault that `main` has too is not 02q's: write it under "Later" in the status file.
- Class B (owner decision): the kit's Decisions page; Chrome asks the owner. Class C (setup): fix it in the kit.
- No event, command, permission, error code or migration beyond the spec. If the spec looks wrong, write it in the status file for the lead.
- A bug in money, or a phone that reads what is not its own: first a test on the hub that shows it (`apps/hub/test/guest/calls.int.test.ts`, `send.int.test.ts`), then the fix, then the screen.
- 3 to 5 bugs per push. Before a push: git fetch, merge the branch if it moved, `pnpm -w typecheck`, `pnpm -w lint`, the related tests as CLAUDE.md says. No amend, rebase or force-push. Never skip, delete or loosen a test.
- **No CI in the QA rounds** (owner, 29 Dec 2026). The full CI runs once, on the lead's pull request at the end of the phase. So your own checks before the push count: `pnpm -w typecheck`, `pnpm -w lint`, `vitest related` for the changed files, and for a fix on a screen the e2e files of that screen. Then `pos-qa kit build <sha>` and "RESTART READY" with the commit. You may not start a workflow (`.claude/settings.json` denies it on purpose: a release is started the same way); do not ask the owner for that right or for a button. If a fix really needs the full CI, write it "FOR THE LEAD".
- Every 15 minutes `git pull --ff-only` and read "From the lead" in docs/plans/02q-status.md; post what is for QA in the kit's Messages. If this prompt file changed, read it again.
- With every push copy the kit's state into docs/plans/02q-status.md: open and closed bugs by class, Decisions with the owner's exact words, the tested commit.
- A bug that fails re-verification twice: "FOR THE LEAD" in the status file, with what you tried.
- QA CLEAN and every class B answered: set the State line to "READY FOR MERGE. Phase 4" with the tested commit, push, go back to step 0. No PR and no merge; that is the lead's.
- Once a day `pos-qa check`; a backup older than 26 hours: `pos-qa backup`.
