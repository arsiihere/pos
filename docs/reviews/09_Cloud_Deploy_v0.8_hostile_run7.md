# 09 Cloud Deploy v0.8 — hostile review, run 7

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.8.md` (branch `spec/cloud-deploy`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§3.3, §3.4a, §6, §7.2–§7.3, §8.1–§8.4), CLAUDE.md, run 6 (`09_Cloud_Deploy_v0.7_hostile_run6.md`), and the cited code (`db/migrate.ts`, `migrations/*.sql`, `owner-auth/service.ts`, `server.ts`).
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end. Local checks under `/tmp`, removed afterwards: a throw-away PostgreSQL 16.15 on port 5499 (a non-superuser `dbmasteruser`, all 31 cloud migrations, `pg_dump -Fc` through a pipe, `pg_restore` with the spec's flags); `sudo` 1.9.15p5 (`sudo -e`, `use_pty`); ShellCheck 0.9.0-1. Port 5433 was not touched. Web facts are dated.

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 3 Minor / 3 Nit.

v0.8 fixes six of the seven run-6 findings fully. The laptop-dump restore works as written (checked locally). What is left: the new `mkdir` line fails the gate's ShellCheck, the laptop-dump path leaves plaintext and the `age` private key behind, and a secret rotation can be undone by a later rebuild.

---

## Run 6 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP6-1 | Minor | FIXED (wording nit: SP7-5) | §3.3 now says every printed note line goes in, including the `--no-start` switch line. §6.12 live branch picks R by §3.4 steps 2–3 with the exact query. The migration match alone already stops the silent roll-forward: an unmarked newer line whose migration differs is never picked. Missing: what to do when no line matches on a live DB (SP7-5). |
| SP6-2 | Minor | FIXED (cleanup gaps: SP7-2, SP7-4) | Third source in the restored branch with commands run on the box. Checked locally: a `-Fc` dump written through a pipe, restored as a non-superuser with `--no-owner --no-privileges --exit-on-error -d 'service=pos'` and `PGSERVICEFILE`, into a fresh database owned by that user → exit 0, `schema_migrations` has all 31 rows. The cloud migrations create no extension, schema, role or grant (`grep` over `migrations/*.sql`), and the dump has no `EXTENSION` / `SCHEMA` / `COMMENT` entries, so a fresh Lightsail `pos` database has nothing to clash with. Restored rows keep their checksums, so `migrate()` passes when R boots. Order is right: checklist 1–6 (incl. `set-db`) on the empty DB, then `pg_restore` (it needs `service=pos`), then R by §3.4. |
| SP6-3 | Nit | FIXED (gaps: SP7-3, SP7-6) | §1.5 S9 + "env file" step in the shared start. Checked: `sudo -e` (sudo 1.9.15p5, Ubuntu 24.04's) writes back into the same inode; owner `root:<group>` and mode `0640` stay. Setup's "write only if absent" means a later `setup.sh` re-run keeps the edited values; `pos-cloud-set-db` rewrites only the `DATABASE_URL=` line. |
| SP6-4 | Nit | FIXED | §6.11: `ssh-keygen -R <old IP>` **first**, with the reason, then `BOX=`, fingerprint step, one pull. |
| SP6-5 | Nit | PARTIAL → SP7-1 | Behaviour is right (`a && b \|\| { … }` runs the block when either fails). But the exact line fails the gate's ShellCheck. |
| SP6-6 | Nit | FIXED | §6.8 step 6: compare first, then cleanup; `diff` exit 2 → warning; skipped without an old `current`. |
| SP6-7 | Nit | FIXED | `sudo pos-cloud-psql` in both branches; "its step 6 **is** `sudo pos-cloud-set-db`"; bootstrap from the newest unmarked note line with its hash. |

---

## New findings

### SP7-1 — Minor — §6.11: the exact `mkdir`/`cd` line fails ShellCheck, so the gate goes red at task 11

**Evidence.**
- §6.11 gives the line word for word: `mkdir -p "$DIR" && cd "$DIR" || { notify-send …; exit 1; }`.
- ShellCheck 0.9.0-1, the version on the `ubuntu-24.04` runner (actions/runner-images `Ubuntu2404-Readme.md`, apt table row `shellcheck 0.9.0-1`, stored copy 2026-11-01, read 2026-12-16), reports `SC2015 (info): Note that A && B || C is not if-then-else` and **exits 1**. The default severity is `style`, which includes `info`. Checked locally on that line.
- §6.9 step 7 / T7 run plain `shellcheck` on `laptop/pos-backup-pull` from task 11. So the spec's own text turns the gate red, and the coding agent must guess a rewrite or a `# shellcheck disable`.

**Fix.** Write it as
`if ! mkdir -p "$DIR" || ! cd "$DIR"; then notify-send "POS backup pull failed: cannot use $DIR"; exit 1; fi`.
Checked: ShellCheck 0.9.0 exits 0, and with an impossible `DIR` the block runs and the script exits 1. (`{ mkdir -p "$DIR" && cd "$DIR"; } || { …; }` is also clean.)

### SP7-2 — Minor — §6.12 laptop-dump path: plaintext copies and the `age` private key are left behind

**Evidence.**
- The commands make **three** plaintext dumps: `pos.dump` on the laptop, `pos.dump` in the developer's home on the box (the `scp` target), and `/var/tmp/pos.dump` (`install` copies, it does not move). The text then says "`shred -u` both copies". One copy is not named, and a runbook written from this text leaves it.
- `/var/tmp/pos.dump` is `0600 poscloud` in sticky `/var/tmp`. A plain `shred -u` by the developer fails ("Permission denied"); it needs `sudo`.
- `age -d -i <key file from the password manager>` needs the private key as a **file** on the laptop. Nothing says to delete it. The laptop then holds 30 encrypted dumps **and** their key. Design §8.2 rests on "the laptop cannot read the content (no private key there)". Run 6's fix had "delete the key and the file"; v0.8 dropped the key.
- The plaintext dump holds owner password hashes, PIN hashes and hub API key hashes (design §8.4).

**Fix.** Replace the last part with: "then on the box `sudo shred -u /var/tmp/pos.dump` and `shred -u ~/pos.dump`; on the laptop `shred -u pos.dump <key file>`." (Or drop the `install` copy: `sudo -u poscloud env PGSERVICEFILE=… pg_restore … -d 'service=pos' < ~/pos.dump` — checked locally through `sudo` with `use_pty`, exit 0 — then only two plaintext files and the key file remain to shred.)

### SP7-3 — Minor — S9: a secret rotation that is not copied to the password manager is undone by the next rebuild

**Evidence.**
- S9 makes the password-manager copy of `JWT_SECRET` / `REFRESH_TOKEN_SECRET` the source on every rebuild (`sudo -e`, "put back").
- Design §6.2 has the lever "a secret leaked → rotate **both** in `cloud.env`". Neither the spec nor S9 says to update the password-manager copy at that point. The spec does not mention rotation at all.
- So after a leak and a rotation, a later rebuild puts the **leaked** `JWT_SECRET` back. Anyone holding it can sign access tokens again (the `credential_version` check helps only if the owner password was also reset, and that value is a small integer).

**Fix.** One line in S9 (and RB-1/RB-4 where the rotation lever is written): "Whenever the secrets change (setup, or the design §6.2 rotation), update the password-manager copy in the same session; the rebuild puts back whatever is stored there."

### SP7-4 — Nit — §6.12 laptop-dump path: no failure path for `pg_restore`, and the login is not named

**Evidence.**
- With `--exit-on-error` and no `--single-transaction`, a failure part-way leaves a half-filled database. Checked locally: a second run then stops at once with `function "comp_reason_chips_valid" already exists`. The text does not say what to do next (drop and recreate the DB? `--clean`?).
- "`scp pos.dump` to the box (developer's own login …)" names no user or key. The setup drop-in keeps the `ubuntu` user and key-only SSH; the only key the developer is sure to have is the instance's Lightsail key pair (in a new AWS account, a new one). The next command uses the bare `pos.dump`, so it assumes `scp`'s default target (the home) and that the developer `cd`s nowhere else.

**Fix.** Add `--single-transaction` (checked locally with the other flags and a file or pipe input: exit 0; a failure then leaves the DB empty, so a re-run works). Write the copy as `scp pos.dump ubuntu@<static IP>:` (the instance's SSH key pair) and use `~/pos.dump` in the next command.

### SP7-5 — Nit — §3.3 / §6.12: "every line `pos-cloud-deploy` prints" is too wide; RB-4 missing; live branch has no "no match" path

**Evidence.**
- §3.3 and §6.12 say "Every line `pos-cloud-deploy` prints goes into the note". Read literally that includes the two migration lists, "empty database: all N migrations are new", `OK`, `FAILED`, journal tails, and "mark … 'rolled back'". Only the deploy-note line is meant.
- §3.3: "Written by the operator (RB-2, RB-3)". The first deploy is in RB-4 (§6.12 *First time*), and DoD needs "the deploy note has its first line". A runbook writer following §3.3 leaves RB-4 without the step.
- §6.12 live branch: "R by §3.4 steps 2–3". If no unmarked line matches the live DB (a two-migration release whose boot committed one and failed on the second, then the box died), the text stops there. Run 6's fix had "No such line → stop and use §3.4 step 4".

**Fix.** "Every **deploy-note line** `pos-cloud-deploy` prints …" in both places; §3.3 "(RB-2, RB-3, RB-4)"; live branch: "no match → start nothing, §3.4 step 4 (any exit then follows the restore order, with `restore-bump`)".

### SP7-6 — Nit — §6.12: the reason given for putting the secrets back is wrong about refresh tokens

**Evidence.**
- §6.12: "with new ones every owner session and refresh token stops working".
- Code: refresh tokens are found by `sha256(token)` (`owner-auth/service.ts:361-362`). `REFRESH_TOKEN_SECRET` only makes the HMAC successor (`:374`), which matters only in the 30 s grace path (lookup of `sha256(successor)` → `successor missing` → 500). A new `JWT_SECRET` makes access tokens fail (`server.ts:95`), the client refreshes, and the refresh works.
- So owners stay signed in after one refresh. The step is still worth doing (fewer odd errors; matches design §6.1 "copies of the env values"), but the stated reason is not true.

**Fix.** "(setup generated new ones; with them every owner access token fails once and is refreshed, and a refresh inside its 30 s grace window fails)" — or just "(setup generated new ones; keep the old ones, design §6.1)".

---

## YAGNI check of v0.8 additions

| Addition | Verdict | Why |
|---|---|---|
| Note-line rule for `--no-start` switches | KEEP | Text only; keeps §3.4's "newest unmarked line" honest. |
| Live-DB R by migration match | KEEP | One query; same R in the normal case. |
| Laptop-dump restore commands | KEEP | Design D-4 / §8.4 exist for this case; without commands the runbook writer guesses. |
| Secrets put back with `sudo -e` (S9) | KEEP | One edit; the design already keeps copies in the password manager. |
| `ssh-keygen -R` first; compare before cleanup; `mkdir` failure path | KEEP | Each is an ordering or one-line fix. |

Nothing in v0.8 goes beyond a 3-branch pilot.

---

## Verified correct

- **`pg_restore` into a fresh DB as a non-superuser.** PostgreSQL 16.15, role `dbmasteruser` (LOGIN CREATEDB CREATEROLE, not superuser), all 31 migrations, `pg_dump -Fc` through a pipe (no data offsets, as `pg_dump -Fc | age` gives), restored with the spec's exact flags and `-d 'service=pos'` + `PGSERVICEFILE` → exit 0, from a file, from a pipe, and through `sudo -u … <` with `use_pty`. `-d` takes a conninfo string because it contains `=`.
- **Ownership and grants.** `--no-owner` makes every object owned by the connecting `dbmasteruser`, the same user the app connects as; `--no-privileges` drops nothing the app needs (migrations grant nothing).
- **Checklist order with the laptop dump.** §3.4a steps 1–5 do not depend on data; step 6 (`set-db`) must come before `pg_restore`, and does; step 7 `select 1` works on the empty DB.
- **`sudo -e` on `cloud.env`.** Same inode, `root:<group> 0640` kept (sudo 1.9.15p5). `/etc/pos-cloud` is not writable by the editing user, so sudoedit's writable-directory refusal does not apply.
- **Setup's "write only if absent".** A fresh box gets new secrets; the `sudo -e` edit then sticks across `setup.sh` re-runs, which "never overwrite `cloud.env`".
- **Bootstrap release and R.** Bootstrap from the newest unmarked note line (hash on that line); in the live branch it is normally R. A fresh box has no `current`, so every rebuild switches with `--no-start` and §6.8 step 6 skips the compare.
- **Compare before cleanup.** Step 6 runs the `diff` while the old `current` is guaranteed to exist; `--unpack-only` stops at step 4 and never reaches it.
- **Other exact shell lines.** The `flock` fd form, both `trap` lines, `SRC=$(dirname "$(readlink -f "$0")")`, the dump pipeline and the `cd … && exec sudo …` line pass ShellCheck 0.9.0 with no finding.
- **Labels and counts.** Changelog v0.8 row, §12.10 (seven rows, 2 Minor / 5 Nit as run 6), §1.5 S9, §3.3, §6.11 and §6.12 agree with each other.
