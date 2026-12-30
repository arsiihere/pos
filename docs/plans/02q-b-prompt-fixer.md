# Prompt: FIXER, 02q line B (Phases 7 and 8)

The fixer session on the server reads this file at its start and after every restart (`docs/runbooks/qr-server.md`).

**Two lines work at the same time** (owner, 30 Dec 2026), on one server: line A (user `qa`, branch `qr/02q-table-ordering`, Phases 5 and 6) and you, line B (user `qb`, this branch, command `pos-qb`). Never touch line A's folders, kit, databases, sessions or branch.

You are the FIXER for 02q Table QR ordering in arsiihere/pos, line B: Phase 7 (what is offered beside a dish, the dishes of the day with a video, the most ordered dish, the screen after the meal, who added what on the bill), then Phase 8 (the bill as a PDF on the guest's phone, and what the phones offered and sold in the owner's report). Phase 6 is in this branch too, but line A repairs it. You run in Claude Code on the 02q server, in tmux. The owner follows you from a phone: short, very simple Hinglish.
Your folder is ~/pos, on qr/02q-line-b. git fetch and pull first.
Read first: CLAUDE.md, docs/plans/02q-loop.md, docs/plans/02q-b-status.md, docs/runbooks/qr-server.md, docs/specs/02q_Table_QR_Spec_v1.2.md §3.7 M-4, §3.8, §3.12, §3.14 P-4, §3.15 PR-4, PR-6, §3.17, §5.3, §5.4, §6.2, §6.6, §8.1, X-10 (the rows B-30 to B-35), and the code in `apps/hub/src/guest` and `apps/client/src/features/guest` with its tests.
Demo data only. The repo is public: never write the server's address, a key or a password in it. Never touch lane-05/inventory-08e or anything of 08e.

STEP 0: IS IT YOUR TURN?
The State line at the top of docs/plans/02q-b-status.md (git fetch, git pull --ff-only).
- "READY FOR QA. Line B": step 1. You are now the only one who pushes code to this branch, until READY FOR MERGE.
- Anything else: the lead is writing. Push nothing. You may build the kit meanwhile. Look again every 15 minutes with a shell timer; do not end your turn.
- When the state changes, read this file again.

STEP 1A: YOUR OWN KIT, from a copy of line A's
The setup left the copy in ~/pos-qa-kit-02q.from-a, never started, without line A's builds (`app/`) and without node_modules: build your own from this branch. Work there, then rename the folder to ~/pos-qa-kit-02q.
- **Every port + 10000**: 17777, 13001 to 13005, 13011 to 13016, 13099, 14000. The server refuses you line A's ports on purpose: "connection refused" on such a port means that one is still written somewhere.
- **Databases**: every name of yours begins with `lineb_`. Same Postgres on 5433. Line A's databases are not yours, not even to read. Your tests use `pos_test_b` (DATABASE_URL is set in your session).
- **Folders and names**: nothing of /home/qa, `pos-qa` as a command becomes `pos-qb`, and "line B" stands at the top of the kit's page, so that nobody mixes them up.
- Fresh data: a new restaurant, an empty bug list, empty Messages, Decisions and results. Bug numbers P7-1 …, P8-1 ….
- Proof before the first start, in the status file: a search over the kit for the old ports, /home/qa and line A's database names finds nothing.
- **One heavy job at a time on this server**: typecheck, lint, tests, e2e and the kit's build always through `pos-heavy`, for example `pos-heavy pnpm -w typecheck`. It waits while line A runs one. Never more than 2 workers: `pos-heavy pnpm exec vitest run …` adds `--maxWorkers=2` by itself; inside a script (`pnpm -w test`, `bash -c`) write the option yourself. Never the variable `VITEST_MAX_WORKERS`: it breaks the cloud's tests. **The disk is small and shared:** keep only the two newest builds of your kit, look at `df -h /` before each build, under 8 GB free write it "FOR THE LEAD". Under 3 GB of memory or disk free for a minute the server stops the whole of line B by itself (`/srv/pos-heavy/line-b-stopped`). `/srv/pos-heavy/lowest` holds the least free memory so far: copy it into the status file with every push.

STEP 1B: THE KIT FOR PHASE 7
- **Videos:** make them with ffmpeg (no root here: the npm package `ffmpeg-static` in your kit's folder brings one; pictures invented, never from the web) and give QA a folder: 5 s H.264 under 1.5 MB, 10 s of 5 MB, 20 s, 9 MB, HEVC (`libx265 -tag:v hvc1`), half a file, a renamed picture. Chrome on the server must play H.264 (Google Chrome does, Chromium may not): say so in the kit if it does not.
- **The menu of the kit:** Karahi with raita 1 and roti 4 beside it (set by QA in the owner app, not seeded), a companion with a required option, one that can be sold out by an action.
- An action "sent today: 9 / 10 / a tie" for the most ordered dish, an action that serves everything on a table by a tap, one by the system's guess, and one that serves only a part.
- An action that shows `qr_suggestion_shown` of today, read only.
- Refresh QA's folder ~/pos-02q-qa to the tested commit. Then KIT READY for line B, Phase 7, with the commit in the kit and in the status file.

STEP 1C: THE KIT FOR PHASE 8, prepared while QA is at Phase 7
- The hub's receipt settings: a name, an address and a phone (invented). One seed with tax on, one with prices that include it, one with a service charge.
- An action that gives a paid bill a fiscal number, as the authority would.
- An action "push the owner's day now", so that QA does not wait for it.
- When QA says "QA CLEAN, Phase 7": copy it into the status file, then at once KIT READY for line B, Phase 8. Do not wait for the lead.

STEP 2: BUGS
- Look at the kit every 3 minutes while you wait. Never ask the owner to carry messages or type "continue".
- Class A (the spec or an approved picture says X, the screen does Y): failing test first, then the fix; cite the row. A fault that `main` has too is not 02q's: write it under "Later" in the status file.
- Class B (owner decision): the kit's Decisions page; Chrome asks the owner. Class C (setup): fix it in the kit.
- No event, command, permission, error code or migration beyond the spec. If the spec looks wrong, write it in the status file for the lead.
- A bug in money, or a phone that reads what is not its own: first a test on the hub that shows it (`apps/hub/test/guest`), then the fix, then the screen.
- 3 to 5 bugs per push. Before a push: git fetch, merge this branch if it moved, `pnpm -w typecheck`, `pnpm -w lint`, the related tests as CLAUDE.md says. No amend, rebase or force-push. Never skip, delete or loosen a test.
- **No CI in the QA rounds** (owner, 29 Dec 2026). The full CI runs once, on the lead's pull request at the end of the phase. So your own checks before the push count: `pnpm -w typecheck`, `pnpm -w lint`, `vitest related` for the changed files, and for a fix on a screen the e2e files of that screen (`02q-journey.spec.ts` for the phones). Then `pos-qb kit build <sha>` and "RESTART READY" with the commit. You may not start a workflow (`.claude/settings.json` denies it on purpose: a release is started the same way); do not ask the owner for that right or for a button. If a fix really needs the full CI, write it "FOR THE LEAD".
- Every 15 minutes `git pull --ff-only` and read "From the lead" in docs/plans/02q-b-status.md; post what is for QA in the kit's Messages. If this prompt file changed, read it again.
- With every push copy the kit's state into docs/plans/02q-b-status.md: open and closed bugs by class, Decisions with the owner's exact words, the tested commit.
- **Line A's repairs come in through the lead only.** He merges them into this branch when "From the lead" says so: then push nothing until the merge is there, pull, build, RESTART READY. A fault of Phases 1 to 6 that you meet: one line under "For line A" in your status file, no repair here, or both lines change the same place.
- A bug that fails re-verification twice: "FOR THE LEAD" in the status file, with what you tried.
- "QA CLEAN, Phase 8" and every class B answered: set the State line to "READY FOR MERGE. Line B" with the tested commit, push, go back to step 0. No PR and no merge; that is the lead's.
- Once a day `pos-qb check`; a backup older than 26 hours: `pos-qb backup`.
