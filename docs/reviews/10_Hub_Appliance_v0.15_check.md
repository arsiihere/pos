# 10 Hub Appliance v0.15 — focused re-check of HA14-1's rows and T14's A3g test

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.15.md` (branch `spec/hub-appliance`, `f6f48c3a`). `:n` = a line of that spec.
- Scope: HA14-1's four rows, each with `issue-admin-bootstrap` and `app-release`, DB missing and 0 bytes, with and without a hub start before the command; T14's A3g test. The HA14-2 … HA14-8 fixes were **read** in A3g, A24-0 F2, A24c and I-3 steps 0, d, h; only HA14-4 was also run. Not a full review.
- Owner decision: going back after a restore is out of the pilot (L-14). Its absence is not a finding.
- Severity rule: a Major needs at most **one** failure beyond the scenario. Rarer combinations are Minor, with their likelihood.
- Method: a throwaway prototype (not committed), written from the v0.15 text. Builds 11, 12 and 13 are three bundles of the repo's hub with 45, 46 and 47 migrations. Every hub start is the repo's real `boot()`, with A3g in the repo's `openDb({ create })`, the `HubProvisioned` guard, A24c and the `HubRestored` write added. First setup is the repo's real `/setup/provision` against a local cloud stub. Migrations, the pre-migrate backup, encryption and both commands are the repo's own code. Each command is its own process; a cut is a real `SIGKILL`. Every number sold goes to a ledger outside the hub.
- Stubbed: the service manager (two spawns stand for the restart loop; the hub sells, then stops), the launcher and installer (their rules in a script, no pages), typed answers (given), one invoice series stored as events, "not ready in 180 s" (assumed), the operator lock (only the token).
- Not done: Windows, systemd, Inno Setup, a real power loss.

**Verdict: 0 Major / 3 Minor / 2 Nit.** HA14-1 is closed. No number was issued twice in any v0.15 run. HA15-1 is a contradiction in the text and should be corrected before the plan is written.

| Question | Answer |
|---|---|
| 1. Can a lost or emptied `hub.sqlite` still lead to a hub that sells from 1? | **No** (run). The accepted limit HA14-7 (a lost `-wal` alone) is unchanged |
| 2. Can an invoice number be issued twice in these rows? | **No** (run): 0 repeats in 448 v0.15 row runs. The control with v0.14's rules repeats 1, 2, 3 in rows 1–3 |
| 3. Does any fix add a dead end? | **No**, when S4, A24a and step d are followed. One sentence of A3g, read literally, would add one (HA15-1). Two rare gaps remain: HA15-2, HA15-3 |

---

## Major

None.

## Minor

**HA15-1 — A3g and T14 list three openers that must not refuse on a lost DB.** A3g (`:119`) and T14 (`:469`) say that `db-version` and `verify-backup` refuse with `db_missing`, exit `1`; A3g adds "the restore's copies". Other rules need the opposite:
- **`db-version`**: step d (`:342`), and A3g itself further on, need the answer `missing`. "Any other failure to read a number" means "call support".
- **`verify-backup`**: it checks a backup file, not the live DB (A20). Step e (`:343`) runs it exactly when the live DB is lost. If it refuses, the go-back ends in "call support".
- **The restore's copies**: S4 (`:236`) says a folder with no DB file has nothing to compare, and A24a (`:243`) says a missing or empty live DB → `DAMAGED`.

| Run as written (one lost file) | Result |
|---|---|
| `db-version` and `verify-backup` exit `1` (T14 literally), 32 runs | Rows 2 and 3: the go-back stops at step d with "call support". Not a dead end: a pair restore then works, held, no repeat. What was written after that pair is lost, although the pre-migrate file was newer |
| The restore refuses a missing or 0-byte live DB (A3g literally), 32 runs | **Every** restore ends in `db_missing`, whose advice is to run that restore. No way forward |

Minor and not Major, because the specific rules are explicit, and T14 ("on a PC without one") and T15r ("missing or 0 bytes → `DAMAGED`, held") fail on the second reading. The first reading passes T15r ("held or refused"), so no test catches it. *Likelihood: certain after a lost DB if built literally; otherwise none.*

A smaller form of the same conflict: T14 still expects `restored_db_short` for a 0-byte restored DB in `finishing`. A3g's check runs first, so the hub says `db_missing` (run; the same restore command then finishes it, held).

**Fix** (the run rows below use it):
- A3g: the refusal applies to the **live** DB, in boot, `issue-admin-bootstrap`, `app-release` and any later command that needs it. `db-version` prints `missing` and exits `0`. `verify-backup` and the restore never need the live DB: a missing or 0-byte live DB is S4's / A24a's case. A decrypted or staged copy that is missing or 0 bytes is a bad backup file, not `db_missing`.
- T14: `db-version` → `missing`; `verify-backup` of a good file → ok with the live DB missing and 0 bytes; a 0-byte restored DB → `db_missing`.
- T15r: HA14-1's installer rows → the go-back **finishes, held**, not "held or refused".

**HA15-2 — The old build is not repaired while the go-back's restore is in `staging` or `aborting` (the HA14-6 fix; read, not run).** Step 0 (`:333`) allows the repair with no journal and in `switched` / `finishing`; A6f refuses it in the other phases. But a cut in step h during `staging` leaves exactly such a journal. Continuing h and aborting both need the old build, and `pos-hub restore` → `RESTORE_GO_BACK_OPEN`. Only support can help. v0.14 had this gap too. *Likelihood: very low:* a cut inside the staging seconds **and** damaged program files. Nothing has been switched and no number is at risk.
**Fix**: with `going_back`, the repair of `old` is allowed in every journal phase when the installer's token is given. It rewrites files only: `current.json` stays as it is until step i.

**HA15-3 — A DB lost before the first backup pair has no way back on this PC.** After setup the hub correctly refuses to start (run, missing and 0 bytes), but the message names a backup pair that does not exist yet, and `/setup` is closed. v0.14 already behaved so; v0.15 makes it plain in every command. *Likelihood: very low:* the file must be lost between setup and the first catch-up backup (A22a, the next quiet time), normally while the installer is still on site. Selling from 1 again would be worse, so the refusal is right.
**Fix**: RB-5: do not leave before the first `BackupCompleted` for the local folder **and** the USB drive. RB-7: no pair exists → call support, the developer re-registers the branch.

## Nit

**HA15-4** — A3g does not say where the second guard runs. It should say: before the migrations, with "no `events` table" counted as no `HubProvisioned`. Placed after them, with the first guard switched off, the empty DB is migrated first; `issue-admin-bootstrap` then succeeds on it and writes an event, so step d no longer reports `missing`. Still held or refused in all 32 runs, no repeat.

**HA15-5** — Plan, task 10 (HA14-8) is sized on `boot()` only. `openDb`'s new default also stops tests that create their own DB. Measured on the 70 hub test files that use `boot()`, `openDb` or `freshDb` (610 tests; 1 test and 3 files already fail in the review copy for missing paths, not counted here):

| Change | Extra failing tests |
|---|---|
| `openDb` default `create: false`, nothing else | 570 |
| plus `create: true` in `test/helpers/db.ts` (one line) | 111, in 29 files |
| plus the `HubProvisioned` guard | 118, in 34 files |

The shared helper must also write `HubProvisioned`. The lint ban on `new Database(` needs an exception for `:memory:` in tests (`src/alerts/*.test.ts`).

---

## HA14-1's rows (run)

Each row = 2 commands × missing / 0 bytes × with / without a hub start = 8 runs. In all 32 the command and every hub start on the lost DB answer `db_missing`, and the file stays missing or at 0 bytes.

| Row | v0.15 | First number after Confirm, "none found" |
|---|---|---|
| 1. No upgrade, 110 sold, DB lost, the command, next start | **Closed.** Refused; a pair restore (backup at 100) → held | 10100 |
| 2. Installer: 12 sells 111–113, DB lost, the command, answer Yes | **Closed.** Step d `missing`, `DAMAGED`, on 11, held | 10110 |
| 3. The same, answer No and a PC start, then the go-back | **Closed.** The hub on 12 refuses; then as row 2 | 10110 |
| 4. By hand: 115 sold, DB lost, the command, `--pre-migrate` | **Closed.** `DAMAGED`, held | 10110 |

Every first number is above every sale in its row.

| Variant of the 32 rows | Runs | Result |
|---|---|---|
| Control: v0.14's rules (check only at boot) | 32 | Rows 1–3 sell **1, 2, 3 again**: the prototype reproduces HA14-1 |
| Only the first guard / only the second guard | 32 + 32 | Each closes every row alone |
| `SIGKILL` in the restore: start of S1, after S3, after S4, inside S6, after the `switched` journal write, after the config write, at S8 | 224 | All finish, held, no repeat |
| `SIGKILL` in the command, before it opens the DB | 32 | File unchanged, no repeat |
| `SIGKILL` in the first boot, after `HubRestored` | 32 | Held, no repeat |
| Hub killed after selling, only the main file lost, `-wal` / `-shm` left | 32 | `db_missing`, then held, no repeat |
| File full of zeros, same size | 16 | SQLite refuses it ("file is not a database"). Step d says "call support"; a pair restore works, held |
| A valid but empty DB in its place | 16 | Second guard: `db_missing`; step d `missing`; held, no repeat |

## T14's A3g test and other walks (run)

| Walk | Result |
|---|---|
| Boot and both commands on a missing / 0-byte DB | `db_missing`, exit `1`, file unchanged |
| `db-version`, `verify-backup` in the same state | Must not refuse: HA15-1 |
| A DB without this branch's `HubProvisioned` | Boot refuses |
| First setup | Creates the DB, sells 1, 2 |
| First setup cut after the event, before the config write | `/setup` opens again and finishes, also with the DB then missing or 0 bytes; nothing had been sold |
| First setup cut after the config write | The hub starts; with the DB then lost → `db_missing` (HA15-3) |
| HA14-4: 13 installed on a lost DB, only an old pre-migrate file (missing, 0 bytes) | "Restore the last backup pair", nothing changed; that restore works, held |
| Restored DB lost before its first boot (missing, 0 bytes) | `db_missing`; the same command finishes, held |
| Ordinary go-back, DB intact, no cut + 7 cuts | 8 runs: on 11, **no hold**, next 111 |

## The other fixes (read)

| Fix | Result |
|---|---|
| HA14-2, step h | Fits F1, A24-0 (0) and step i; no new dead end found |
| HA14-3, step 0 | The order is right: a build that becomes ready while the restore is finished is not rejected |
| HA14-4, steps d, e | Right; also run |
| HA14-5, F2 and A24c | Right: the file is deleted only when the hold is already in the DB |
| HA14-6, step 0 | Right after step h; gap in `staging` / `aborting`: HA15-2 |
| HA14-7 | Recorded as a known limit in A3g and §7.4 |
| HA14-8 | HA15-5 |

## Conclusion

The lost-DB check now covers the commands that caused HA14-1, and either guard alone is enough. Nothing in scope leads to a hub that sells from 1 or to a repeated number. Correct HA15-1's three sentences (A3g, T14, T15r) before the plan; the rest can go to the plan and the runbooks. No further review round is needed for these changes.

ready for owner approval
