You are a hostile reviewer. FRESH session: you did not build this and owe it nothing.

Repo: arsiihere/pos, branch `build/10-hub-appliance` (draft PR #731 into main; do not merge, do not push to it).
Read CLAUDE.md first. The source of truth is `docs/specs/10_Hub_Appliance_Spec_v0.22.md` (read §13 Build record first, incl. §13.4;
where §13 and an earlier section differ, §13 wins), plus Foundation `docs/specs/00_Foundation_Spec_v1.21.md` §6 and the
rows other specs carry for module 10 (07 O-2, 05 B-2, 03a, 04). Plan `docs/plans/10-plan.md`, status
`docs/plans/10-status.md`, spikes `docs/plans/10-spikes.md`, runbooks `docs/runbooks/RB-5-hub-install.md`,
`docs/runbooks/RB-7-hub-restore.md`.

Context: a restaurant POS hub (Node 22 + Fastify + SQLite) made an installable appliance on a Windows 11 mini PC
(WinSW service, Inno Setup installer, launcher in Node builtins only), Linux kept (systemd, install.sh). Pilot: one
restaurant in Lahore, end Feb 2027; the PC is switched off at night; the shift runs past midnight (till 02:00–03:00).
Tier T2. Money and invoice numbers must never repeat or go backwards, and a lost database must never be silently
recreated.

This is build review 2. Review 1 is `docs/reviews/10-build-review-1.md`; its fixes are §13.4 BR-18…BR-33. First check every review-1 finding is really fixed (re-run its experiments), then attack the fixes themselves. Then: find what will hurt the restaurant or lose data. Review the BUILD against the spec, not the spec alone.
Go area by area and, for each, read the code AND the tests:
1. Launcher (`apps/hub/src/launcher/`): run/install/activate/upgrade/config, build choice A6g, operator lock A6i, run
   files A6j, exit codes 0/2/3/4 and what WinSW does with each (spike: exit 0 leaves the service Running).
2. Install/upgrade/uninstall (`apps/hub/deploy/windows/PosHubSetup.iss`, `apps/hub/deploy/linux/`, `package-hub.mjs`):
   question-file contract I-3 / AD-8 (both sides, with the contract test), what a power cut at each step leaves,
   upgrade rollback, what uninstall leaves behind.
3. DB safety: A3g (`openDb({create})`, `HubProvisioned` second guard), migrations under the launcher, newer-data hold.
4. Backups (`apps/hub/src/backup/`): pairs, encryption, schedule A19/A22a incl. BR-1 (one pair per closing, closing
   after midnight, PC off at night), catch-up, USB stick, `backup_age`, the owner 30 h alert, day-close hook.
5. Restore (`apps/hub/src/restore/`): data-folder switch, rule R, hold + Confirm, jump `max(10000, 5000×days)`,
   `422 RESTORE_CONFIRMATION_REQUIRED`, the developer `pos-hub support use-folder` (BR-7). Try to produce a repeated
   or lower invoice number by any sequence of restore, Confirm, crash and restart.
6. Host checks, clock A31, hub address change + restart BR-12, key card, admin screens and texts.
7. Tests: which spec rules have no test, which tests assert too little, which root/Windows-only checks never run.
8. YAGNI: anything built that the spec does not ask for.

Rules for you: cite file:line for every finding and the spec section it breaks. Do not fix code. Run targeted tests
only (2 CPU cores; `TMPDIR=/dev/shm pnpm exec vitest run <files>` from apps/hub); never the full gate, never
`pnpm test:perf`, never stop or restart Postgres. Say what you could not check (Windows-only, power loss, real
hardware) instead of guessing.

Output: write `docs/reviews/10-build-review-2.md` with a table
| # | Severity (BLOCKER / MAJOR / MINOR) | Area | Finding | Evidence file:line | Spec § | Failure scenario | Proposed fix |
BLOCKER = can lose money/data or stop the restaurant during service. End with: the 5 things to fix before the pilot,
and the live checks on the mini PC you consider essential. Commit only that file on a new branch
`review/10-build-2` and push it; open no PR.
