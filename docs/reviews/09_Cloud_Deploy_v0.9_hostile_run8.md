# 09 Cloud Deploy v0.9 — hostile review, run 8

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.9.md` (branch `spec/cloud-deploy`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§3.4a, §6, §7.2–§7.3, §8.1–§8.4, §14), CLAUDE.md, run 7 (`09_Cloud_Deploy_v0.8_hostile_run7.md`), and the cited code (`plugins/jwt.ts`, `plugins/tenant-scope.ts`, `owner-auth/service.ts`, `owner-auth/routes.ts`, `server.ts`, `lib/env.ts`, `main.ts`, `apps/client/src/api/cloud-admin.ts`, hub `sync/config-client.ts`, `owner-view/cloud-client.ts`, `setup/cloud-client.ts`, `migrations/0001_platform.sql`).
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end. Local check under `/tmp/r8` (removed afterwards): ShellCheck 0.9.0 (same version as the `ubuntu-24.04` runner) on the §6.11 `if` line, and the line run with an impossible `DIR`. Port 5433 was not touched. Web: PostgreSQL 16 `pg_restore` page (read 2026-12-16); AWS Lightsail SSH docs (search 2026-12-16).

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 1 Minor / 2 Nit.

All six run-7 findings are fixed. The S9 reversal is correct: a bad access-token signature gives `401 JWT_INVALID`, the owner app refreshes once on exactly that code, and the refresh works with a new `REFRESH_TOKEN_SECRET`. Nothing else uses the two secrets. What is left: the laptop still keeps the `age` key in L6 and the drill, S9 leaves the password-manager copy undefined, and the laptop-dump `scp` trusts the new box's host key blindly.

---

## Run 7 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP7-1 | Minor | FIXED | §6.11 now has `if ! mkdir -p "$DIR" \|\| ! cd "$DIR"; then notify-send …; exit 1; fi`. ShellCheck 0.9.0: no finding, exit 0. With `HOME=/proc/nonexist` the block runs and the script exits 1. |
| SP7-2 | Minor | FIXED (laptop-side gaps elsewhere: SP8-1) | §6.12: key file in a `umask 077` temp file, `shred -u` right after `age -d`; laptop `pos.dump` shredded after `scp`; box `~/pos.dump` shredded after `install`; `/var/tmp/pos.dump` removed with `sudo shred -u`. All three plaintext copies and the key file are named. |
| SP7-3 | Minor | FIXED | S9 reversed: the rebuild keeps setup's new secrets. No copy is read back, so a rotation can no longer be undone. Claim checked in code (see "Verified correct"). |
| SP7-4 | Nit | FIXED | `--single-transaction` added. The PG 16 docs say it wraps the restore in `BEGIN`/`COMMIT`, so either everything is applied or nothing, and that it implies `--exit-on-error` (so that flag is redundant but harmless). It is incompatible only with `-j`, which is not used. `scp -i <instance SSH key> pos.dump ubuntu@<static IP>:` names the login; the next command uses `~/pos.dump`. |
| SP7-5 | Nit | FIXED | §3.3 and §6.12 say "deploy-note line"; §3.3 lists RB-4; live branch has "no such line → §3.4 step 4: start nothing, roll forward with a fixed release". |
| SP7-6 | Nit | FIXED (moot) | S9 now gives the correct reason (refresh lookup by SHA-256, `service.ts:361`). |

---

## New findings

### SP8-1 — Minor — L6 and L8 still leave the `age` private key (and, in the drill, a plaintext copy) on the laptop

**Evidence.**
- v0.9 fixes the key file only in the §6.12 laptop-dump path. Two other places in this spec decrypt on the laptop and say nothing about cleanup:
  - **L6** (a go-live check): "laptop pull once, decrypt with the private key, `pg_restore --list` OK".
  - **L8** = design §8.3, whose step 4 restores the newest laptop dump "into a **local PostgreSQL 16 on the laptop**". Step 6 deletes the drill DB on AWS, `drill.env` and the `drill` entry, but not the laptop's local database.
  - RB-2's monthly content check (design §14, "`age -d … | pg_restore --list`") has the same key-file step. It is written from this spec in task 14.
- `age -d -i` needs the key as a file. So after go-live the laptop holds 30 encrypted dumps, their key, and a full plaintext copy in a local database (owner password hashes, PIN hashes, hub API key hashes). Design §8.2 rests on "the laptop cannot read the content (no private key there)". This is the same risk as SP7-2, in the steps that run first and most often.

**Fix.** Write the rule once, in §6.11 or §7.2, and point L6, L8 and task 14's RB-2 / RB-3 at it: "Laptop rule: the `age` private key is written to a `umask 077` temp file only for the one command that needs it and is `shred -u` right after. Any plaintext (a `pos.dump`, or the drill's local database, design §8.3 step 4) is removed in the same session (`shred -u`, `dropdb`)." Add "drop the laptop's local drill database" to the L8 / §8.3 step 6 list.

### SP8-2 — Nit — S9 does not say whether the password manager still holds the two secrets

**Evidence.**
- Design §6.1 lists "copies of the env values" in the password manager. Design §8.1 says "`cloud.env` (copy in the password manager)". Spec §7.2 says "Secrets only in `/etc/pos-cloud/` and the password manager".
- S9 records only the §8.4 "env file" change. After S9, nothing ever reads a stored copy of `JWT_SECRET` / `REFRESH_TOKEN_SECRET`. A copy made at RB-4 is wrong after the first rebuild or rotation, and it is one more place a secret can leak from. Task 14 writes RB-4 from design §14 and §8. So the runbook writer must guess whether to keep the copy.
- Small wording point in the same row: "`REFRESH_TOKEN_SECRET` only derives the successor in the 30 s grace path (`:374`)". In fact `:374` derives the successor on **every** refresh, and the normal path stores `sha256(successor)`. A changed secret matters only in the grace path. The conclusion is right; the sentence is not.

**Fix.** Add to S9: "The two secrets are **not** copied to the password manager. Design §6.1's 'copies of the env values' and §8.1's '`cloud.env` copy' narrow to the DB master password (the `pos-cloud-set-db` prompt). A rebuild or a rotation never reads a copy." Change the clause to "`REFRESH_TOKEN_SECRET` derives each successor (`:374`); a changed secret matters only in the 30 s grace path".

### SP8-3 — Nit — §6.12 laptop-dump path: `scp` sends the plaintext dump to a host key nobody checked

**Evidence.**
- The laptop-dump source applies only after losing the AWS account, so the box is new and so is its IP. `scp … ubuntu@<static IP>:` then asks the first-use host-key question. The spec gives no fingerprint to compare against at that point. The fingerprint check is in §6.11, but it is written for "after a rebuild … run one pull by hand", and nothing orders it before the `scp`.
- The file sent is the plaintext dump, the most sensitive file in the whole flow. The checked path already exists (browser-SSH fingerprint against `ssh-keyscan`).

**Fix.** In the laptop-dump sentence, before `scp`, add: "first do the §6.11 host-key step for the new IP (fingerprint from browser SSH against `ssh-keyscan`, append to `known_hosts`); `scp` then asks nothing". This also covers the later pull, so the §6.11 after-rebuild step only needs `BOX=` and one pull.

---

## YAGNI check of v0.9 additions

| Addition | Verdict | Why |
|---|---|---|
| S9 reversal (keep setup's new secrets) | KEEP | It removes a step and a sync duty. The cost is one silent refresh per owner. |
| `if ! … ; then … fi` form | KEEP | Same behaviour, and it passes the gate. |
| `shred -u` of each copy and the key file | KEEP | One command per copy; the data is password and key hashes. |
| `--single-transaction` | KEEP | One flag. It makes a failed restore repeatable. |
| Note wording, RB-4, live no-match path | KEEP | Text only. |

Nothing in v0.9 goes beyond a 3-branch pilot.

---

## Verified correct

- **Bad JWT signature → `401 JWT_INVALID`.** `plugins/jwt.ts` `verifyJwt` throws `DomainError('JWT_INVALID')` on a signature mismatch (the same code as for expiry). `packages/domain/src/errors.ts:10` maps it to 401. `plugins/tenant-scope.ts:57–66` uses the same code for a missing token and for a `cv` mismatch. Route-local checks (`recipes`, `billing-settings`, `restaurant`, `menu-variants`) also use `JWT_INVALID`.
- **The owner app refreshes once on exactly that.** In `apps/client/src/api/cloud-admin.ts`, `isJwtInvalid` checks 401 + `JWT_INVALID`. `call()` then shares one `refreshOnce()` (POST `/v1/auth/refresh` with the stored refresh token), stores the new pair and repeats the request with the same headers, so the `Idempotency-Key` stays the same. A second `JWT_INVALID` logs out.
- **Refresh survives a new secret.** `refreshTokens` looks the token up by `sha256(token)` (`service.ts:361`), checks expiry, revocation and `credential_version`, and then rotates. The new `REFRESH_TOKEN_SECRET` only changes the successor's value. The grace path (`:381–386`) needs the stored `sha256(HMAC(old secret))` and fails as `successor missing`. That needs a second use of an already-rotated token within 30 s of its rotation, across a rebuild that takes hours. The client always keeps the newest token. Access tokens live 1 h (`TOKEN_TTL_S`) and sit in `sessionStorage`, so most have expired anyway.
- **No other use of the two secrets.** `grep` over `apps/cloud/src`, `apps/hub/src` and `packages`: `JWT_SECRET` appears only in `server.ts:95` (`registerJwt`) and `env.ts`. `REFRESH_TOKEN_SECRET` appears only in `owner-auth/routes.ts:66` → `service.ts:374` and `env.ts`. Hubs authenticate with `Bearer <branchApiKey>` (`config-client.ts:27`, `owner-view/cloud-client.ts:32, 47`, `setup/cloud-client.ts:54`), and the cloud stores only their SHA-256 (`hub-registration/service.ts:64`). Other secrets on disk: registration codes (SHA-256, `hub-registration/repository.ts:20`), idempotency rows (no secret), QR images (content SHA-256). Owner password reset is a CLI with a call-back check, so there are no signed reset links. CLIs load the env file but do not sign anything.
- **No R26 row needed for S9.** Foundation v1.19, 00 HPA v1.19 (M49 at `:620`; env list at `:2135`), 01b v1.19 and 07 v0.9.10 define the secrets and the successor HMAC, but say nothing about keeping them across hosts. Design §6.2 (rotate both, restart, `reset-owner-password`) still works unchanged. Design §8.4's "env file" step is recorded in S9; §6.1 / §8.1 are SP8-2.
- **`openssl rand -base64 48`.** 48 bytes → exactly 64 characters on one line with no `=` padding, so it is ≥ 32 bytes (`env.ts:4–5`) and safe for `EnvironmentFile` and `--env-file`.
- **Laptop-dump commands on the box.** `~` expands in `ubuntu`'s shell before `sudo`. `install -m 0600 -o poscloud` makes a file only `poscloud` can read. `pg_restore` runs as `poscloud` with `PGSERVICEFILE` set after `sudo`. `sudo shred -u` is needed in sticky `/var/tmp` and is given. Lightsail Ubuntu instances use the `ubuntu` login with the instance's key pair (AWS Lightsail SSH docs, 2026-12-16).
- **Restored-branch tenant query.** `select tenant_id from tenants` matches `0001_platform.sql:5–6`.
- **Live branch.** The no-match path stops before any start. "No `restore-bump`" is right: §3.5's rule applies only after `set-db` points at a **restored** DB, and the live DB is not restored. §6.8 step 2's "DB newer than release" guard still protects the roll-forward with D.
- **Labels and counts.** Changelog v0.9 row, §12.11 (six rows, 3 Minor / 3 Nit as run 7), §1.5 S9, §3.3 and §6.12 agree. No `sudo -e` / "put back" text is left over from v0.8, apart from the historical §12.10 row.
