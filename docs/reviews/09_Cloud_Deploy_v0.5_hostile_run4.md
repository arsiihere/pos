# 09 Cloud Deploy v0.5 — hostile review, run 4

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.5.md` (branch `spec/cloud-deploy`, head `121efa1`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§5, §7, §8.1, §8.4, §14), foundation v1.19 (§6.7–§6.9), CLAUDE.md, run 3 (`09_Cloud_Deploy_v0.4_hostile_run3.md`), the v0.4 → v0.5 diff, and the cited code.
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read everything. Local checks on Ubuntu 24.04 (coreutils 9.4, bash 5.2) under `/tmp`, removed afterwards: `install -D` with each target shape, bash `EXIT` trap under TERM / HUP / KILL, `git archive` of a `100755` file, `flock` call forms. Port 5433 was not touched. Web facts are dated.

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 1 Minor / 4 Nit.

v0.5 fixes all six run-3 findings. The first-time bootstrap is now right. The rebuild path still has the certificate timing problem that SP3-1 fixed for the first setup. The rest are small wording and "exact command" gaps.

---

## Run 3 findings and run 2 partials: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP3-1 | Minor | FIXED (first time) | §6.12 "First time" now sets the A record and waits for `dig` **before** `setup.sh`, and runs a TLS check with a `restart caddy` fallback before the first deploy. Caddy is running by then: the apt package "automatically starts and runs Caddy as a systemd service" (caddyserver.com/docs/install, stored copy 2026-12-15, read 2026-12-16), so setup step 10's `systemctl reload caddy` loads the site and starts ACME. The rebuild path still has the gap: see SP4-1. |
| SP3-2 | Minor | FIXED | Step 6 says `install -D`. Checked: `install -D -m 0644 f /x/a/b/pos.conf` creates `a/` and `b/` as `0755 root` even with umask 077, and overwrites on a re-run (exit 0). The `bin/*` → `/usr/local/bin/` form with several sources works because the folder exists (it fails only when the target folder is missing and no `-t` is given; `/usr/local/bin`, `/etc/systemd/system` and, after step 2, `/etc/caddy` all exist). |
| SP3-3 | Minor | FIXED | §6.8 step 4: `rm -rf` of `.tmp-<sha12>` at step 1 + `trap … EXIT`. Checked: the trap runs on normal exit, on `set -e` exits, on TERM and on HUP (an SSH drop). The trap still firing after the `mv` is harmless (the path is gone). One overstated word: SP4-5. |
| SP3-4 | Nit | FIXED | §6.12 "Executable bit". Checked: a `100755` file comes out of `git archive` as `-rwxrwxr-x` and stays executable after `tar -x`. Only `setup.sh` really depends on it (bootstrap); `bin/*` is re-moded by `install -m 0755`. |
| SP3-5 | Nit | FIXED | §6.9 step 9 prints only the deploy command. §3.3, §3.4, §6.8 step 4–5 and design §14 RB-2 all agree: the box prints the line, the operator writes it. No other spec text names CI as the source (`grep` for "summary", "note line", "deploy note"). |
| SP3-6 | Nit | FIXED | §11 rows 11–12 list `gate.yml` with the append; §10.4 has the `cloud-release.yml` → R1–R3 row; headings are 6A / 6B; DoD and task 16 exclude L4b; S2 names `jq` (installed at setup step 2, before step 6 installs the script). |
| SP2-2 | Minor | FIXED | Via SP3-6 (task rows 11 and 12). |
| SP2-6 | Nit | PARTIAL | First setup fixed (SP3-1). A rebuild still has no order and no TLS check (SP4-1). |
| SP2-11 | Nit | FIXED | Via SP3-4. |

---

## New findings

### SP4-1 — Minor — §6.12 "Rebuild": a new box needs a new certificate, but the rebuild has no order and no TLS check

**Evidence.**
- The certificate lives on the box. Design §8.1 says the Caddy certificate is "recreated by the setup script". So a rebuilt box must get a fresh certificate, even with the same static IP.
- The new Caddy can only pass the ACME challenge once the static IP points at the **new** instance.
- §6.12 "Rebuild" says to move the static IP, but not **when**. Design §8.4 lists it **after** setup: "new instance from the setup script → env file → same static IP".
- Followed in the design's order, setup step 10 reloads Caddy while the IP still points at the old box (or at nothing). Every challenge fails. Caddy then backs off "with at most one day between attempts" (caddyserver.com/docs/automatic-https, "Errors", stored copy 2026-12-15, read 2026-12-16). This is exactly the SP3-1 problem.
- The rebuild deploy uses `--no-start` in both branches (design §8.4), so §6.8 step 5's health check does not run. The operator's own health check after `enable --now` goes through `https://pos.linecard.co`. With no certificate it fails, and hubs cannot reach the cloud either. This happens during an outage with a "under 2 hours" target.
- The TLS check and the `restart caddy` fallback exist only in the "First time" bullet.
- The header says that where spec and design differ, the spec says why. Moving the IP before setup is such a change, and §1.5 does not list it.

**Fix.**
- §6.12 "Rebuild": "Move the static IP to the new instance **before** `setup.sh` (design §8.4 lists it after; §1.5 S8). Before `systemctl enable --now pos-cloud`, run the same TLS check as the first time."
- Add §1.5 **S8**: design §8.4 order "setup → env → static IP" → "static IP → setup"; why: Caddy backs off after a failed challenge.

### SP4-2 — Nit — §6.12 "First time": the TLS check never sees a 502

**Evidence.**
- The check is `curl -sS -o /dev/null --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/`. It asks for `/`.
- The Caddyfile has `redir / /owner/`. In Caddy's directive order, `redir` runs before `reverse_proxy` (caddyserver.com/docs/caddyfile/directives, stored copy 2026-12-15, read 2026-12-16). So `/` always gets a 302 from Caddy, whether the app runs or not.
- The check still works (curl without `-f` exits 0 on any HTTP status, and a handshake error exits non-zero). But the text "a 502 is fine, the app is not running yet" is wrong. RB-4 may copy it as the expected result.
- With `-o /dev/null` and `-sS`, success prints nothing, so the operator sees no result at all.

**Fix.** `curl -sS -o /dev/null -w '%{http_code}\n' --resolve … https://pos.linecard.co/` → expect `302` (Caddy's `redir`; the app is not needed). A TLS or connection error means no certificate yet.

### SP4-3 — Nit — §6.8: the lock is not a runnable command

**Evidence.**
- §6.8 says "Lock: `flock -n /run/pos-cloud-deploy.lock`". As written, `flock` with only a path fails: `flock: bad file descriptor`, exit 64 (checked locally, util-linux on 24.04). It needs a command or a file-descriptor number.
- §6.8 also says a busy lock exits 1 "another deploy is running". That needs the fd form, not the command form (which would re-exec the script).
- ShellCheck does not catch this.

**Fix.** "`exec 9>/run/pos-cloud-deploy.lock; flock -n 9 || { echo 'another deploy is running' >&2; exit 1; }` as the first line of work, before step 1's `rm -rf`."

### SP4-4 — Nit — §6.11: the laptop service file has no content and no install path

**Evidence.**
- §6.11 gives the timer (`OnCalendar=*-*-* 06:00`, `Persistent=true`), but not `pos-backup-pull.service`. Its `ExecStart` path is not given.
- The spec does not say where the script goes on the laptop. It could stay in a repo checkout, or be copied. It also does not say who edits `BOX=` (it is a line in a committed file).
- §6.10 gives the box's service in full, so the gap is uneven. A coding agent has to guess the path that RB-4 then uses.

**Fix.** Add: service = `[Service]` `Type=oneshot`, `ExecStart=%h/.local/bin/pos-backup-pull`. RB-4 (laptop): `install -D -m 0755 pos-backup-pull ~/.local/bin/pos-backup-pull`, set `BOX=` in that copy, `install -D -m 0644` the two units to `~/.config/systemd/user/`, then `systemctl --user daemon-reload && systemctl --user enable --now pos-backup-pull.timer`.

### SP4-5 — Nit — two overstated words

- §6.8 step 4: "a crash leaves nothing behind". A `SIGKILL` or power loss does not run the trap (checked locally). The folder stays until the next run of the **same** sha12. Say: "a crash may leave `.tmp-<sha12>`; the next run of that release removes it".
- §1.5 S2: "One parser for the deploy script (via `jq` …) and the app". Since v0.5 these are two parsers (`jq` and `JSON.parse`) of one format. Say "One format for …".

---

## YAGNI check of v0.5 additions

| Addition | Verdict | Why |
|---|---|---|
| A record before setup + TLS check | KEEP | One reorder and one `curl`. It stops a false FAILED at go-live. |
| `install -D` | KEEP | One flag. Without it, setup stops on a fresh box. |
| `rm -rf` + `trap … EXIT` for `.tmp-<sha12>` | KEEP | Two lines. The data-migration flow refuses by design, so it is a normal path. |
| `100755` rule | KEEP | No code. Bootstrap needs it for `setup.sh`. |
| Rebuild bullet | KEEP (fix order, SP4-1) | One sentence. Keeping the IP keeps DNS and the laptop config valid. |
| CI note line removed | KEEP | A removal; one source of truth. |

Nothing in v0.5 goes beyond a 3-branch pilot.

---

## Verified correct

- **Bootstrap order (first time).** Static IP + A record → download, hash check, untar → `setup.sh` (step 2 installs and starts Caddy; step 10 reloads it with the site, which starts ACME with DNS already right) → DB → `pos-cloud-set-db` → TLS check → first deploy. The health check (`curl --resolve … 127.0.0.1`) uses the same path as the TLS check, so a passing TLS check means step 5 can pass.
- **Caddy restart as the fallback.** A config change "aborts in-flight tasks, including ACME transactions"; a new process starts certificate management again. Retries use Let's Encrypt staging, which limits rate-limit risk (caddyserver.com/docs/automatic-https, read 2026-12-16).
- **Caddyfile with the app down.** `/` → 302 (Caddy `redir`); any other path → 502 from `reverse_proxy`. That is fine for both the TLS check and the deploy health check, which polls until the version matches.
- **`trap` vs the existing-folder path.** If `releases/<sha12>/` exists, there is no download and no untar. The start-of-run `rm -rf` and the trap only touch `.tmp-<sha12>` and the download dir, never `releases/`. The `mv` target never exists before the `mv` (else the existing-folder path is taken), so `mv` cannot nest the tree.
- **`trap` vs concurrent runs.** All modes share one lock, so two runs never share `.tmp-<sha12>` (once SP4-3 gives the exact form).
- **`install -D` targets.** All six target folders either exist (`/usr/local/bin`, `/etc/systemd/system`, `/etc/caddy` after step 2, `/etc/apt/apt.conf.d`, `/etc/ssh/sshd_config.d`) or are created as `0755 root:root` (`apt-daily-upgrade.timer.d/`, `journald.conf.d/`).
- **Deploy-note line source.** §3.3 ("written by the operator, never by a script"), §3.4, §6.8 step 4 (printed when links change, including `--no-start`), step 5 (still goes in on FAILED), §6.9 step 9 (not printed) and design §14 RB-2 agree. A retry and `--no-start` on `current` print no line, which is right (no new deploy).
- **Labels and counts.** §1.2, §4.3, §10.1–§10.4, §11 and §12.1–§12.2 agree: F-1–F-9, R40, R-2, H-1, T1–T7, R1–R3, L1–L9 with L4b excluded, tasks 0–16. §12.7 lists all six run-3 items and the three partials.
- **Cited code is unchanged since run 3.** `main.ts` listens on `0.0.0.0` and migrates at boot; `CloudEnvSchema` has no `HOST`; `createPool` is `new pg.Pool({ connectionString: url })`; health returns `CLOUD_VERSION`; `boot.ts` calls `loadHubConfig` then `Fastify({ logger: false })` in the setup phase; `gate.yml`'s `checks` job runs on `ubuntu-24.04`. The `RELEASE` path `../../../RELEASE` from `apps/cloud/src/main.ts` resolves to the release root.
