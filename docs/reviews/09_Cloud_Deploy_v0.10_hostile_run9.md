# 09 Cloud Deploy v0.10 — hostile review, run 9

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.10.md` (branch `spec/cloud-deploy`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§3.4a, §6.1–§6.2, §7.2–§7.3, §8.1–§8.4, §14), CLAUDE.md, run 8 (`09_Cloud_Deploy_v0.9_hostile_run8.md`), and the cited code (`owner-auth/service.ts:355–392`, `server.ts:95`, `owner-auth/routes.ts:66`, `lib/env.ts`, `test/helpers/test-cloud.ts`, `billing-settings.int.test.ts:133`, `db/migrations/`).
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end, then the design sections it cites. Local check under `/tmp/r9` (removed afterwards): a throw-away PostgreSQL 16.15 cluster on a Unix socket, port 5499 (port 5433 not touched), `age` 1.x. Tested `pg_dump -Fc | age -r` → `age -d | pg_restore --list`, `| pg_restore -d`, `| pg_restore -f /dev/null`, with a small dump, a 7.7 MB dump, and the 7.7 MB file cut in half. Web: PostgreSQL mailing list, Tom Lane on archive version 1.15 (read 2026-12-16).

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 2 Minor / 1 Nit.

All three run-8 findings are fixed. The new laptop rule is the right shape, but its check command does not check what it claims, and the drill half of it leaves the database name and the laptop's tools to guessing.

---

## Run 8 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP8-1 | Minor | FIXED (gaps in the rule itself: SP9-1, SP9-2) | §7.2 now has one "Laptop decryption rule": `umask 077`, key in a temp file, `age -d -i`, `shred -u` of the key, plaintext `shred -u`'d, drill DB dropped, all in one session. L6 and L8 (§10.3) and task 14 (§11) point at it. §6.12's laptop-dump path uses it. |
| SP8-2 | Nit | FIXED (one leftover: SP9-3) | S9 says the password manager keeps no copy of `JWT_SECRET` / `REFRESH_TOKEN_SECRET` and lists what it does keep; §7.2 repeats it. The grace-path sentence is now right: `:374` derives the successor on every refresh, and only the 30 s grace path (`:381–386`) needs the old secret. Checked in `service.ts`. |
| SP8-3 | Nit | FIXED | §6.12 laptop-dump path: host key checked "exactly as in §6.11" before the decrypt and the `scp`. The order is right: the new IP has no old line, so `ssh-keygen -R` is not needed here; the later §6.11 after-rebuild step only adds a duplicate line for the same key, which is harmless. `scp` and the pull share `~/.ssh/known_hosts`, and with an ed25519 line present the client prefers ed25519, so the checked key is the one used. |

---

## New findings

### SP9-1 — Minor — §7.2 / L6 / RB-2: `age -d … | pg_restore --list` passes on a broken dump

**Evidence.**
- §7.2 says the monthly check and L6 use `age -d … | pg_restore --list`. Design §8.2 says content "is proven by the drill (§8.3) and by a monthly `age -d … | pg_restore --list`".
- `pg_restore --list` reads only the archive header and the table of contents, then stops. `age` checks each 64 KiB chunk only as it is read. So the rest of the file is never decrypted or checked.
- Local test (PG 16.15): a 7.7 MB dump cut to its first 3 MB. `age -d -i key trunc.age | pg_restore --list` → pipe status `141 0`: `pg_restore` exits **0** and prints a full list. The check says OK on a file that cannot be restored.
- The same test on the good 7.7 MB file also gives `141 0`: `age` dies of SIGPIPE when `pg_restore` stops reading. In a shell or script with `pipefail`, the good file "fails". A real dump is far above 64 KiB, so this happens every time.
- `age -d -i key big.age | pg_restore -f /dev/null` reads and decompresses every block and writes the SQL to nowhere: good file → `0 0`; truncated file → `age: error: failed to decrypt and authenticate payload chunk`, `pg_restore: error: could not read from input file: end of file`, status `1 1`. No plaintext file is made.

**Fix.** In §7.2, L6 and the RB-2 monthly check, use `age -d -i <key file> <file> | pg_restore -f /dev/null` (exit 0 from both = the whole file decrypts and every block reads), and optionally `… | pg_restore --list | head` to look at the table list. Add §1.5 **S10**: "design §8.2 / §14 say `pg_restore --list`; this spec uses `pg_restore -f /dev/null`, because `--list` reads only the header and passes on a truncated file (and `age` exits 141 when the reader stops early)".

### SP9-2 — Minor — §7.2 / L8 / §6.11: the laptop drill database and the laptop's tools are not named

**Evidence.**
- §7.2 says "a local drill database is dropped (`dropdb`) in the same session". Design §8.3 step 4 says only "restore the newest laptop dump into a local PostgreSQL 16 on the laptop with `pg_restore --no-owner --no-privileges`". Neither names the database or says how it is created. `pg_restore -d` needs an existing database; with `-C` it creates one named after the dump (`pos`). So the runbook writer must pick a name, and the `dropdb` target follows that guess. A wrong guess drops the wrong local database, or leaves the drill copy (owner password hashes, PIN hashes, hub API key hashes) on the laptop.
- The laptop needs `age` and a PostgreSQL **16 or newer** `pg_restore` (and a 16 server for the drill). A PG 16 `pg_dump` writes archive version 1.15 (seen in the local `--list` header: "Dump Version: 1.15-0"). Tom Lane, PostgreSQL mailing list (2023-12-29, read 2026-12-16): you need a `pg_restore` at least as new as the `pg_dump`, and 1.15 needs PG 16. Ubuntu 22.04's packaged client is 14. §6.11's laptop install list (RB-4) has the script, the units, the key and the host key, but no packages. L6 (first decrypt, at go-live) then fails with "unsupported version (1.15) in file header" on such a laptop.
- Local test: `createdb posdrill`, then `age -d -i key d.age | pg_restore --no-owner --no-privileges -d posdrill` → `0 0`, tenants count right; `dropdb posdrill` → 0. A pipe works for the full restore too, so no plaintext file is needed.

**Fix.** In §7.2 (or L8), write the drill step: `createdb posdrill`; `age -d -i <key file> pos-<date>.age | pg_restore --no-owner --no-privileges -d posdrill`; counts; `dropdb posdrill`; `shred -u <key file>`. Add to §6.11's laptop install line: "the laptop has `age` and PostgreSQL 16 (server and client; `pg_restore --version` ≥ 16)".

### SP9-3 — Nit — S9 does not name design §8.1; two §7.2 sentences sit in the wrong paragraph

**Evidence.**
- S9 says "design §6.1 otherwise unchanged", but design §8.1 still says "`cloud.env` (copy in the password manager)". A copy of `cloud.env` holds both secrets, which S9 now forbids. Task 14 writes the runbooks from design §8. S9's "no copy" sentence implies the answer, so the risk is small. Run 8's fix text named §8.1.
- §7.2: "`seed-demo` never runnable on the box. Login limits correct only with C-1." now end the laptop-rule paragraph. They are box rules, not laptop rules.

**Fix.** S9 "Design says" column: add "§6.1 'copies of the env values', §8.1 '`cloud.env` (copy in the password manager)'"; S9 text: "design §6.1 and §8.1 narrow to the DB master password". Move the two §7.2 sentences back to the first §7.2 paragraph.

---

## YAGNI check of v0.10 additions

| Addition | Verdict | Why |
|---|---|---|
| One laptop decryption rule (§7.2) | KEEP | One paragraph replaces four separate cleanups; the data is password and key hashes. |
| No password-manager copy of the two secrets | KEEP | Removes a sync duty and a leak path; nothing reads the copy. |
| Host-key check before `scp` | KEEP | One existing step, moved earlier; protects the most sensitive file in the flow. |

Nothing in v0.10 goes beyond a 3-branch pilot.

---

## Verified correct

- **`pg_restore` from a pipe works with a custom-format dump written to a pipe.** The box writes `pg_dump -Fc | age`, so the archive has no data offsets. `age -d | pg_restore --list` prints the full table list, and `age -d | pg_restore -d <db>` restores it (both status `0`, small dump; full restore checked by row count). Only `-j` needs a seekable file, and it is not used.
- **Box-side laptop-dump restore.** Order is new DB → §3.4a checklist with `pos-cloud-set-db` (writes `[pos]`) → host key → decrypt → `scp` → `install` → `pg_restore -d 'service=pos' --single-transaction`. `service=pos` exists when `pg_restore` runs. Migrations hold no `CREATE EXTENSION`, so an empty Lightsail `pos` DB needs nothing extra.
- **S9 code claims.** `refreshTokens` looks up by `sha256(token)` (`service.ts:361`); the successor HMAC is computed on every refresh (`:374`); the grace path (`:381–386`) reads `sha256(successor)` and throws `successor missing` if the secret changed. `JWT_SECRET` is used only at `server.ts:95`; `REFRESH_TOKEN_SECRET` only at `owner-auth/routes.ts:66` (and `env.ts`). No R26 row is needed: the design is not a spec, and §1.5 is the place for design differences.
- **Test files and callers.** `buildCloudServer` is called only by `test/helpers/test-cloud.ts:42` and `billing-settings.int.test.ts:133` (matches §4.2). `test/lib/env.test.ts` and `release.test.ts` are new files, as T2/T3 say.
- **Consistency sweep.** Every `§` reference in the spec points to a section that exists, in the spec or the design (§0.1, §0.2, §3.4a, §8.2–§8.4, §10.2, §14, §15). Changelog v0.10, header ("runs 1–8, §12.5–§12.12") and §12.12 (three rows, 1 Minor / 2 Nit) agree with run 8. T1–T7, R1–R3, L1–L9 (+ L4b) match across §10.1–§10.4, §11 and §12.1. ShellCheck growth (tasks 9, 11, 12, 13) matches §11. Task 14 cites the laptop rule; L6 and L8 cite it. §6.12 step 6's install list matches §7.6.
