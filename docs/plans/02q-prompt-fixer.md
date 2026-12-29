# Prompt: FIXER, 02q Phase 2

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qr-server.md`). The lead changes it for each phase.

You are the FIXER for 02q Table QR ordering in arsiihere/pos, Phase 2 only (scan and choose: the guest's page with one live cart on several phones; nothing can be sent yet). You run in Claude Code on the 02q server, in tmux. The owner follows you from a phone: short, very simple Hinglish.
Your folder is ~/pos, on qr/02q-table-ordering. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/02q-loop.md, docs/plans/02q-status.md, docs/runbooks/qr-server.md, docs/specs/02q_Table_QR_Spec_v1.2.md §3.1 – §3.3, §6.1, §6.2, §7.1 – §7.4, §8.1, and the code in `apps/hub/src/guest` and `apps/client/src/features/guest` with its tests.
Demo data only. The repo is public: never write the server's address, a key or a password in it. Never touch lane-05/inventory-08e or anything of 08e.

STEP 0: IS IT YOUR TURN?
The State line at the top of docs/plans/02q-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Phase 2": step 1. You are now the only one who pushes code to this branch, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing. You may build the kit meanwhile. Look again every 15 minutes with a shell timer; do not end your turn.
- When the state names another phase, read this file again.

STEP 1: THE KIT LEARNS THE GUEST'S PHONE (everything it has stays)
- Pull, build the kit from the tested commit. The client build has a new entry, `guest`.
- **The door:** in the hub's own config file `guest: { enabled: true, address: <the machine's private IPv4>, port: 8090 }`. It opens only on an address the machine has, never on 127.0.0.1. The firewall keeps it inside. "guest door" in the hub's log says why when it stays closed.
- **The setting:** the cloud does not send `table_qr` yet (Phase 5). The kit's own entry file wraps the hub's `configClient` (an option of boot): it adds `table_qr: { enabled: true }` to the snapshot, and counts the snapshot's hash again as `config-poller.ts` checks it. No change in the product. Actions: "Phone ordering on / off", "Timeout 5 / 15 minutes".
- **The codes:** once after each reset the command `EnsureTableQrCodes` as the manager (admin). The kit's page "Cards" shows every table with its link, and beside it a wrong and a replaced code (`SetTableQrCode`).
- **Six phones:** ports 3011 to 3016, each a small proxy to the door. Each has its own storage (its own port), sets the `Host` header to `<address>:8090`, and connects from its own address (`localAddress` 127.0.0.11 to 127.0.0.16): the door counts requests and sockets per address, and six phones on one address are refused, rightly. The stream (`/g/v1/stream`) goes through unbuffered. Each can be cut and brought back at http://localhost:3099.
- **"Scan" is one tap:** Cards → table → phone opens http://localhost:<phone>/q/<code>.
- The size page: three phones side by side (390x844 and 360x740) with a tablet.
- **The clock:** an action that moves the hub's clock on by 5, 15 or 30 minutes while it runs (V-9b).
- Actions "pay the table", "clean the table", "join two tables" may stay taps on the tablet; do not write rows by hand.
- "Guest opens a table" stays: it is the only way a guest's order comes until Phase 3.
- Refresh QA's folder as before. Then KIT READY for Phase 2 with the commit in the kit and in the status file.

STEP 2: BUGS
- Look at the kit every 3 minutes while you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row. A fault that `main` has too is not 02q's: write it under "Later" in the status file.
- Class B (owner decision): the kit's Decisions page; Chrome asks the owner. Class C (setup): fix it in the kit.
- No event, command, permission, error code or migration beyond the spec. If the spec looks wrong, write it in the status file for the lead.
- 3 to 5 bugs per push. Before a push: git fetch, merge the branch if it moved, `pnpm -w typecheck`, `pnpm -w lint`, the related tests as CLAUDE.md says. No amend, rebase or force-push. Never skip, delete or loosen a test.
- **No CI in the QA rounds** (owner, 29 Dec 2026). The full CI runs once, on the lead's pull request at the end of the phase. So your own checks before the push count: `pnpm -w typecheck`, `pnpm -w lint`, `vitest related` for the changed files, and for a fix on a screen the e2e files of that screen. Then `pos-qa kit build <sha>` and "RESTART READY" with the commit. You may not start a workflow (`.claude/settings.json` denies it on purpose: a release is started the same way); do not ask the owner for that right or for a button. If a fix really needs the full CI, write it "FOR THE LEAD".
- Every 15 minutes `git pull --ff-only` and read "From the lead" in docs/plans/02q-status.md; post what is for QA in the kit's Messages. If this prompt file changed, read it again.
- With every push copy the kit's state into docs/plans/02q-status.md: open and closed bugs by class, Decisions with the owner's exact words, the tested commit.
- A bug that fails re-verification twice: "FOR THE LEAD" in the status file, with what you tried.
- QA CLEAN and every class B answered: set the State line to "READY FOR MERGE. Phase 2" with the tested commit, push, go back to step 0. No PR and no merge; that is the lead's.
- Once a day `pos-qa check`; a backup older than 26 hours: `pos-qa backup`.
