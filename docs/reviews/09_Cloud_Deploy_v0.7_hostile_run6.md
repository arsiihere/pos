# 09 Cloud Deploy v0.7 — hostile review, run 6

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.7.md` (branch `spec/cloud-deploy`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§3.3, §3.4a, §3.6, §7.2–§7.3, §8.1–§8.4), CLAUDE.md, run 5 (`09_Cloud_Deploy_v0.6_hostile_run5.md`), and the cited code (`cli/restore-bump.ts`, `migrations/0001_platform.sql`, `config-poller.ts`, `owner-auth`).
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end. Local checks under `/tmp` (OpenSSH 9.6p1 on Ubuntu 24.04), removed afterwards. Port 5433 was not touched. Web facts are dated.

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 2 Minor / 5 Nit.

v0.7 fixes all four run-5 findings. The two rebuild branches now follow design §8.4. What is left: the live-DB branch picks R without checking it against the DB, the restored branch drops the laptop-dump source, and a few small command-text gaps.

---

## Run 5 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP5-1 | Major | FIXED (small gaps: SP6-1, SP6-2, SP6-7) | §6.12 "Rebuild" now has a shared start (new instance → static IP → setup bootstrap "exactly as in *First time*") and two branches. Live DB: `set-db` → R from the newest unmarked note line → TLS check → `pos-cloud-deploy cloud-<R sha12> --sha256 <R hash> --no-start` → `enable --now` → health; no `restore-bump`. Restored DB: restore → §3.4a checklist → `set-db` → R by §3.4 → TLS check → `--no-start` → `restore-bump` for every tenant → `enable --now` → health. This matches design §8.4 and the §3.5 rule. The `cloud-` prefix is there. "A fresh box has no `current` link" is stated. |
| SP5-2 | Minor | FIXED (order nit: SP6-4) | §6.11 adds the fingerprint check: `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the box, `ssh-keyscan -t ed25519 <IP> > /tmp/k && ssh-keygen -lf /tmp/k` on the laptop, then `cat /tmp/k >> ~/.ssh/known_hosts`. Checked locally: `ssh-keygen -lf` reads a known_hosts-format line and prints the same `SHA256:` fingerprint as for the `.pub` file (only the comment differs: `root@vm` vs the IP). `ssh-keyscan` output is not hashed by default and is "usable as an ssh(1) known_hosts file" (man.openbsd.org ssh-keyscan(1), stored copy 2026-12-15, read 2026-12-16). Its `#` banner lines are comments either way. An IP on port 22 is stored bare, which is what `ssh posbackup@<IP>` looks up. |
| SP5-3 | Nit | FIXED (failure-path nit: SP6-5) | §6.11: "First line of work: `mkdir -p "$DIR" && cd "$DIR"`". Steps 3–5 now run in `$DIR`. |
| SP5-4 | Nit | FIXED (order nit: SP6-6) | §6.8 step 6: no old `current` → compare skipped; `diff` exit 1 handled under `set -e`. |

---

## New findings

### SP6-1 — Minor — §6.12 live-DB rebuild: "R = newest unmarked note line" can pick a release production never ran

**Evidence.**
- §3.4 step 1 marks `current`'s line only when `current`'s own code damaged the data. A restore for another reason (an operator mistake, found soon after a migration release X) can still pick an older R = A by migration name. X's line stays unmarked.
- §3.3 says "one line per deploy", written by the operator in RB-2. §6.8 step 4 prints a note line after a `--no-start` switch too, but nothing says that line goes into the note during a restore. The design says this only for D ("D gets its deploy-note line like any deploy", §7.3).
- If A's switch line is not written, the newest unmarked line is still X. If the box then dies, the live-DB branch deploys X on a DB without X's migration. The DB-newer guard (§6.8 step 2) does not catch it: the release is newer than the DB, not older. `enable --now` then runs X's migration during an outage — a silent roll-forward the restore had undone. If X has a `-- data-migration` file, step 3 refuses with a message that makes no sense in a rebuild.

**Fix.** Two lines:
1. §3.3: "Every line `pos-cloud-deploy` prints goes into the note, including the `--no-start` switch to R or D in a restore or rebuild."
2. §6.12 live-DB branch: "R = the newest unmarked note line whose last migration equals the live DB's last migration (§3.4 steps 2–3; skip step 1). No such line → stop and use §3.4 step 4." One query, and it gives the same R in the normal case.

### SP6-2 — Minor — §6.12 restored-DB rebuild drops the laptop-dump source

**Evidence.**
- Spec: "PITR or snapshot restore into a new DB". Design §8.4: "DB from PITR, snapshot, **or the newest laptop dump**", and the AWS-account-lost bullet rebuilds "from the laptop dump". U6 / D-4 exist for exactly this case.
- The spec header says the spec wins where they differ. So RB-3 written from the spec has no way to load the laptop dump, and nothing says how. It is not obvious: the DB is in private mode (the laptop cannot reach it), and `pos-cloud-psql` wraps `psql` only, not `pg_restore`.

**Fix.** Restored branch: "PITR, snapshot, or the newest laptop dump (new empty Lightsail DB `dbmasteruser` / `pos` → checklist 1–5 → `pos-cloud-set-db` → copy the `.age` file to the box → `age -d -i <key from the password manager> <file> | sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf PGSERVICE=pos pg_restore --no-owner --no-privileges -d pos` → delete the key and the file)". Then R by §3.4 as now.

### SP6-3 — Nit — §6.12 rebuild drops the design's "env file" step without saying why

**Evidence.**
- Design §8.4: "new instance from the setup script → **env file** → same static IP". §8.1: `cloud.env` has a "copy in the password manager". §7.2 of the spec also says secrets live "in `/etc/pos-cloud/` … and the password manager".
- The spec's rebuild has no env-file step, and nothing in RB-4 tells the operator to save `JWT_SECRET` / `REFRESH_TOKEN_SECRET` in the password manager. Setup (§6.12 step 5) writes fresh secrets on a new box.
- Effect is small: the secrets sign owner access tokens only (`server.ts:95`) and derive the refresh successor (`owner-auth/service.ts:374`); refresh tokens are looked up by SHA-256. Owners get one 401 and refresh, or sign in again. No data is lost. But the spec differs from the design and does not say so.

**Fix.** Pick one and write it down. Either add to the shared start "→ replace the two secrets in `cloud.env` with the password-manager copy" (and to RB-4: "save both secrets in the password manager"), or add §1.5 S9: "Rebuild keeps setup's new secrets; owners may sign in again once. Saves a manual step."

### SP6-4 — Nit — §6.11: `ssh-keygen -R` after the append removes the new key too

**Evidence.** The text says the step "is repeated, the old line removed with `ssh-keygen -R <static IP>`", with no order. Checked locally: with the new line appended and an old line for the same IP, `ssh-keygen -R 203.0.113.9 -f kh` printed "found: line 1" and "found: line 2" and removed both. Every later pull then fails with host key verification. Design §8.4 runs `-R` first.

**Fix.** "After a rebuild: **first** `ssh-keygen -R <static IP>`, then repeat the step."

### SP6-5 — Nit — §6.11: the `mkdir -p "$DIR" && cd "$DIR"` line has no failure path

**Evidence.** The script runs `set -uo pipefail` **without** `-e`, and says "every failure goes through `fail()`". This line is the one place without `|| fail`. If it fails (full disk, bad permissions), the script carries on in `$HOME`. Step 1 then fails on `"$DIR/new.tmp"` and reports "cannot reach the box", which is wrong. `fail()` then deletes `~/new.tmp` and runs the 2-day check on `~/last-new`.

**Fix.** `mkdir -p "$DIR" && cd "$DIR" || { notify-send "POS backup pull failed: cannot use $DIR"; exit 1; }` (not `fail`, whose file names assume `$DIR`).

### SP6-6 — Nit — §6.8 step 6: cleanup runs before the `diff`, so a `--no-start` switch can delete the old `current` first

**Evidence.** Step 6 reads "Cleanup (§3.2). If there was an old `current` … `diff -rq` …". Step 6 also runs for `--no-start`. A `--no-start` switch removes `previous`, so the old `current` is neither `current` nor `previous` and is not protected. If it is not among the newest 3 folders (for example two rejected `--unpack-only` rehearsals since it, and R freshly downloaded), cleanup deletes it. The `diff` then exits 2 ("No such file"), which the text does not handle, and the script fails under `set -e` after a good switch, in the middle of a restore.

**Fix.** "Run the compare first, then the cleanup." (Or: "save the compare result before the cleanup.")

### SP6-7 — Nit — §6.12 rebuild command text: three small gaps

**Evidence and fix.**
- `pos-cloud-psql -tAc 'select tenant_id from tenants'` has no `sudo`, but §6.6 says `pos-cloud-psql` must run as root ("Root via sudo"), and the next command in the same line has `sudo pos-cloud-cli`. → write `sudo pos-cloud-psql -tAc …`. (The query itself is right: `tenants.tenant_id TEXT PRIMARY KEY`, `0001_platform.sql:5-6`.)
- "the design §3.4a new-database checklist (RB-3) → `sudo pos-cloud-set-db <new endpoint>`": checklist step 6 **is** `pos-cloud-set-db`, and step 7 comes after it. Read literally, `set-db` runs twice and step 7 runs before the switch. → "checklist steps 1–5 → `sudo pos-cloud-set-db <new endpoint>` (step 6) → step 7".
- Bootstrap from "any recent `cloud-<sha12>` release" gives no source for the hash that `sha256sum -c` needs. → "the release on the newest unmarked note line (its hash is on that line)". In the live branch this is R itself, so the installed box scripts match the release that runs.

---

## YAGNI check of v0.7 additions

| Addition | Verdict | Why |
|---|---|---|
| Two rebuild branches | KEEP | Required by §3.5; text only, taken from the design. |
| Host-key fingerprint step | KEEP | Without it, `BatchMode=yes` fails every pull. Three commands. |
| `cd "$DIR"` | KEEP | One line; the unit starts in `$HOME`. |
| `diff` skip without an old `current` | KEEP | One condition; stops a false error on L3 and every rebuild. |

Nothing in v0.7 goes beyond a 3-branch pilot.

---

## Verified correct

- **`restore-bump` through the wrapper.** `restore-bump` is on the `pos-cloud-cli` allow-list (§6.6, design §6.3). The wrapper passes `"$@"` after the name, so `--tenant <id>` arrives as exactly 2 args, which `runRestoreBump` requires (`restore-bump.ts:58`). It runs from `/opt/pos-cloud/current/apps/cloud`, which exists because `--no-start` has just set `current` = R. Unknown tenant → exit 1, nothing written.
- **`--no-start` on a fresh box.** No `current` → not a retry (step 2), so the PITR line is new; the DB-newer guard compares the DB to R's `RELEASE` and passes when R was chosen by migration name; no new migrations → step 3 has nothing to check; links: `current` = R, `previous` absent; no health check (step 5 is "Normal only"); step 6 skips the compare. `enable --now` then starts R.
- **R ≠ `current` case never arises on a rebuild.** A fresh box has no `current`, so every rebuild switches with `--no-start`, as U7 and §3.5 need.
- **Hubs need the bump.** `config-poller.ts:162` still reads `checked.config.config_version > currentConfig`; the restored branch bumps before `enable --now`; the live branch does not (same DB), as design §8.4 says.
- **TLS check in both branches.** It runs before `enable --now`, after the static IP moved and setup reloaded Caddy (S8). `redir / /owner/` answers `302` without the app.
- **Known_hosts mechanics.** `ssh-keyscan` output is plain (not hashed) and comments start with `#`; `ssh-keygen -lf` prints the same fingerprint for the keyscan line and the box's `.pub` (checked locally, OpenSSH 9.6p1); `ssh-keygen -R <IP>` removes plain and hashed entries for that host.
- **Labels and counts.** Changelog v0.7 row, §12.9 (four rows, severities as run 5's verdict), §1.4 U7, §1.5 S8, §3.1, §3.5 and §6.12 agree with each other.
