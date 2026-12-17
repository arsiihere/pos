# 09 Cloud Deploy v0.6 — hostile review, run 5

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.6.md` (branch `spec/cloud-deploy`, head `55505be`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§5, §7.2–§7.3, §8.1–§8.4), foundation v1.19 (§6.7–§6.9), CLAUDE.md, run 4 (`09_Cloud_Deploy_v0.5_hostile_run4.md`), the v0.5 → v0.6 diff, and the cited code.
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end. Local checks under `/tmp` (bash 5.2, util-linux 2.39.3 `flock`, systemd 255 on Ubuntu 24.04), removed afterwards. Port 5433 was not touched. Web facts are dated.

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 1 Major / 1 Minor / 2 Nit.

v0.6 fixes all five run-4 findings. But the new one-line rebuild order (S8) is written as the whole rebuild. It drops the restored-DB branch: no R choice and no `restore-bump`. That breaks the spec's own §3.5 rule. The laptop install text is new and misses the host-key step, so the first pull always fails.

---

## Run 4 findings and the run-3 partial: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP4-1 | Minor | FIXED (the certificate timing) | §6.12 "Rebuild" now moves the static IP before `setup.sh` and runs the TLS check before `enable --now`. §1.5 S8 records the change from design §8.4 and says why. The new order line has a gap of its own: see SP5-1. |
| SP4-2 | Nit | FIXED | The check is now `curl -sS -o /dev/null -w '%{http_code}\n' --resolve … https://pos.linecard.co/` and expects `302`. Caddy's path matching "is an exact match by default, not a prefix match", so `redir / /owner/` matches only `/` (caddyserver.com/docs/caddyfile/matchers, stored copy 2026-12-15, read 2026-12-16). The default `redir` code is "`302 Found`, this is the default" (caddyserver.com/docs/caddyfile/directives/redir, read 2026-12-16). `redir` runs before `reverse_proxy`, so the app is not needed. A handshake error prints `000` plus curl's error text. HTTP→HTTPS does not matter here: the check talks `https://` to 443 directly. |
| SP4-3 | Nit | FIXED | §6.8: `exec 9>/run/pos-cloud-deploy.lock; flock -n 9 || { …; exit 1; }` at the top. Checked under `set -euo pipefail`: a second run prints "another deploy is running" and exits 1; the `||` list is exempt from `-e`; a bad lock path exits 1. The lock comes before step 1's `rm -rf` and `trap … EXIT`, so a refused run never sets the trap and never deletes the other run's `.tmp-<sha12>` (checked: the trap did not run on refusal). Nothing the script starts outlives it (`systemctl restart` starts the app from PID 1, not as a child), so no child keeps fd 9 and the lock. |
| SP4-4 | Nit | FIXED (new gaps: SP5-2, SP5-3) | §6.11 gives the service and timer text, the install path and the `BOX=` rule. `%h` is "the home directory of the user running the service manager instance" (freedesktop.org systemd.unit, stored copy 2026-12-15, read 2026-12-16), so `ExecStart=%h/.local/bin/pos-backup-pull` is right in a user unit. `timers.target` exists in the user manager (`/usr/lib/systemd/user/timers.target` on 24.04; `systemd-tmpfiles-clean.timer` uses it), so `WantedBy=timers.target` works with `systemctl --user enable`. The `notify-send` note is accurate: GLib needs the session bus address, and Ubuntu's `dbus-user-session` puts it in the user manager's environment; L6's forced failure proves it on the real laptop. |
| SP4-5 | Nit | FIXED | §6.8 step 4 now says TERM/HUP clean up and SIGKILL / power loss may leave the folder for the next run. S2 says "One format, read by … `jq` … and by the app (`JSON.parse`)". |
| SP2-6 | Nit (partial since run 3) | FIXED | The rebuild now has the TLS check before the service starts (§6.12). The first-time path was fixed in v0.5. |

---

## New findings

### SP5-1 — Major — §6.12 "Rebuild" order (S8) drops the restored-DB branch: no R choice, no `restore-bump`

**Evidence.**
- §6.12 now gives one chain for every rebuild: "`pos-cloud-set-db` (live DB if it answers, else the restored one) → the TLS check → `pos-cloud-deploy <current sha12> --sha256 <hash> --no-start` → `systemctl enable --now pos-cloud` → health".
- For the "else the restored one" case this chain has no new-database checklist (design §3.4a), no choice of R (§3.4), and no `restore-bump` for every tenant.
- §3.5 says: once `pos-cloud-set-db` points production at a restored DB, `restore-bump` runs for every tenant **before** the service starts, "whatever path follows". The S8 chain starts the service straight after the switch. Hubs then ignore the restored config and the owner's next edits (`config-poller.ts:162` applies config only when `config_version` rises — checked, the line still reads `checked.config.config_version > currentConfig`). This is the exact failure the design closed in CD4-3, CD8-4 and CD12-1.
- Design §8.4 has two branches. The live-DB branch skips the bump on purpose (same DB). The restored branch has checklist → R → `--no-start` → `restore-bump` → `enable --now`. The spec header says "where this spec and the design differ, this spec wins". So a coding agent writing RB-3 (task 14) from the spec's explicit "Order (S8)" line gets a rebuild without the bump.
- "`<current sha12>`" has no meaning on a new box: there is no `current` link yet. For the live DB the design says "the release in the deploy note's newest unmarked line"; for a restored DB it is R from §3.4, which may not be the old `current`.
- The command also lacks the `cloud-` prefix that §6.8's usage and regex need (`pos-cloud-deploy cloud-<sha12> …`).
- The chain does not say how `setup.sh` reaches the new box. It is the first-time bootstrap (download, `sha256sum -c`, `tar -x --no-same-owner`, `sudo <tmp>/…/setup.sh`), but the text does not say so.

**Fix.** Replace the "Order (S8)" sentence with:
"**Order (S8):** create the new instance → move the static IP to it → bootstrap `setup.sh` exactly as the first time (release asset, `sha256sum -c`, untar, `sudo <tmp>/apps/cloud/deploy/setup.sh`) → then one of two branches:
- **Live DB answers:** `pos-cloud-set-db <its endpoint>` → TLS check → `pos-cloud-deploy cloud-<sha12 of the newest unmarked note line> --sha256 <its hash> --no-start` → `systemctl enable --now pos-cloud` → health. No `restore-bump` (same DB).
- **Otherwise:** new DB from PITR, snapshot or laptop dump → design §3.4a checklist (incl. `pos-cloud-set-db`) → TLS check → pick R by §3.4 → `pos-cloud-deploy cloud-<R> --sha256 <hash> --no-start` → `restore-bump --tenant <id>` for every tenant (§3.5) → `systemctl enable --now pos-cloud` → health."
Add "restored-DB rebuild bumps every tenant before start" to RB-3's review in task 14.

### SP5-2 — Minor — §6.11 install: the first pull always fails, because the laptop has never seen the box's host key

**Evidence.**
- The script runs `ssh -i "$KEY" -o BatchMode=yes … posbackup@"$BOX"`. With `BatchMode=yes`, ssh turns off "host key confirmation requests" (ssh_config(5), `BatchMode`). With the default `StrictHostKeyChecking=ask` and no `known_hosts` entry, ssh stops with "Host key verification failed".
- The v0.6 install steps (key, copy, `enable --now`) never add the box's key to `~/.ssh/known_hosts`. So the first timer run and L6's "laptop pull once" fail with "cannot reach the box".
- A by-hand `ssh posbackup@<IP>` to accept the key is not a good workaround: the forced command `cat`s the binary dump to the terminal (or errors before the first dump).
- Design §8.4 covers this only for a rebuild ("check the new host-key fingerprint … then run one pull by hand"), not for the first install.

**Fix.** Add to the laptop install (RB-4), and reuse it in RB-3 after a rebuild: "In the browser SSH session run `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. On the laptop run `ssh-keyscan -t ed25519 <IP> > /tmp/k; ssh-keygen -lf /tmp/k`. If the fingerprints match, `cat /tmp/k >> ~/.ssh/known_hosts`." After a rebuild, run `ssh-keygen -R <IP>` first.

### SP5-3 — Nit — §6.11: the script uses relative file names, but a user unit runs in `$HOME`

**Evidence.**
- Step 1 writes `"$DIR/new.tmp"`. Step 3 and `fail()` then use `new.tmp`, `last.sha256`, `last-new` and `pos-*.age` without `$DIR` (`h=$(sha256sum new.tmp)`, "delete `new.tmp`", "rename to `pos-<…>.age`").
- A user service with no `WorkingDirectory=` runs in "the respective user's home directory" (freedesktop.org systemd.exec, stored copy 2026-12-15, read 2026-12-16). So taken literally, step 3 hashes `~/new.tmp`, which does not exist.
- This text is older than v0.6, but v0.6's unit text is what makes the working directory `$HOME`.

**Fix.** §6.11: "First line of work: `mkdir -p "$DIR" && cd "$DIR"`; every file name below is in `$DIR`." Optionally say `h=$(sha256sum < new.tmp)` so the stored value holds no file name.

### SP5-4 — Nit — §6.8 step 6: the `diff -rq` against the old `current` is undefined when there is no old `current`

**Evidence.**
- Step 6 compares `apps/cloud/deploy/` of the new release with "the old `current`". On the first deploy (L3) and on every rebuild there is no old `current`.
- An unguarded `diff -rq <new> <missing>` exits 2. Under `set -euo pipefail` the script then stops with a non-zero code after a good deploy, and the cleanup in the same step may not run. L3 would see an error on a deploy that worked.

**Fix.** Step 6: "No old `current` (first deploy, rebuild) → skip the compare (setup just ran from a release tree)."

---

## YAGNI check of v0.6 additions

| Addition | Verdict | Why |
|---|---|---|
| S8 (IP before setup, TLS check in the rebuild) | KEEP (fix SP5-1) | One reorder and one `curl`. It stops a dead certificate during an outage. |
| `-w '%{http_code}'`, expect `302` | KEEP | One flag; the operator sees a clear result. |
| `flock` fd form | KEEP | The only form that does what the text says. |
| Laptop unit text and install steps | KEEP (add SP5-2, SP5-3) | Three short lines; a coding agent no longer guesses paths. |
| TERM/HUP/SIGKILL wording | KEEP | Wording only. |

Nothing in v0.6 goes beyond a 3-branch pilot.

---

## Verified correct

- **First-time bootstrap order.** Static IP + A record → download, hash check, untar → `setup.sh` (Caddy loads the site at step 10, DNS already right) → DB → `pos-cloud-set-db` → TLS check `302` → first deploy. The deploy health check uses the same `--resolve … 127.0.0.1` path, so a passing TLS check means step 5 can pass.
- **Live-DB rebuild with `--no-start`.** On a new box step 2's retry test finds no `current`, step 2's DB-newer guard and step 3's marker check see no new migrations when the note line matches the DB, and `--no-start` leaves `previous` empty. `systemctl enable --now` then starts it. Only the restored branch is missing (SP5-1).
- **S8's reason.** A new box has no certificate; Caddy backs off after failed challenges (run 4 checked "at most one day between attempts"). Moving the IP from a broken box first costs nothing; a lost static IP sends the operator back to the A-record step, which the text says.
- **Lock vs trap.** The lock is taken before the trap is set; the trap only touches `.tmp-<sha12>` and the download dir; all modes share the one lock.
- **Laptop timer.** `OnCalendar=*-*-* 06:00` local with `Persistent=true` runs on wake (§7.4). The timer activates `pos-backup-pull.service` by name; the service needs no `[Install]`.
- **Labels and counts.** §1.2, §1.5 (S1–S8), §4.3, §10.1–§10.4, §11, §12.1–§12.2 and §12.8 agree: F-1–F-9, R40, R-2, H-1, T1–T7, R1–R3, L1–L9 with L4b excluded, tasks 0–16. §12.8 lists all five run-4 items. The changelog counts match run 4's verdict.
- **Cited code is unchanged.** `main.ts` listens on `0.0.0.0` and migrates at boot; `createPool` lives in `db/client.ts` and is re-exported by `db/migrate.ts` (so "`db/migrate.ts` (export)" fits); the 8 `pool.connect()` sites are at the cited lines; `IP_LIMIT = 30` (`owner-auth/service.ts:31`); `boot.ts:113` `loadHubConfig`, `:131` `logger: false`; `config-poller.ts:162`; 31 migration files under `apps/cloud/src/db/migrations/`; `gate.yml`'s final job is named `gate`. `../../../RELEASE` from `apps/cloud/src/main.ts` resolves to the release root.
