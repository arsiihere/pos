# 10 Hub Appliance v0.1 — hostile review, run 1

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.1.md`.
- Against: decision record `docs/design/deploy/hub-appliance-decision.md`; code at `main` (`apps/hub/src/lib/boot.ts`, `setup/provision.ts`, `config/write.ts`, `print/transport/usb*.ts`, `server.ts`); Foundation v1.20 §5.8 / §5.10; 00 HPA v1.20 (M58, M72, §6 setup); 09 v0.12 (release model).
- Method: read end to end; walked every state of §3.5 through a power cut and a broken build; checked each "the hub does X" against the code it relies on.

**Verdict: REQUEST CHANGES** — 1 Blocker / 3 Major / 10 Minor / 4 Nit.

---

## Blocker

**HA1-1 — The boot guard cannot catch the failure it exists for.** A17 puts the guard "at the start of `main`" of the **new** build. A build that dies before `main` runs (a native module built for the wrong Node, a bad bundle, a missing `koffi` binary, a crash at import) never increments `attempt` and never rolls back. With A6 ("restart … without a start limit"), the service restarts it every 2 s forever, **in service hours**, and the restaurant has no hub. The self-test (A14) lowers the odds but does not remove them: it runs in the old process's environment, not as the service's first start.
**Fix:** a small, version-independent **launcher** supervises every start. The service runs `app\stable\pos-hub.exe app\stable\launcher.mjs`; `stable` is a second junction that moves only at commit (the last known-good build). The launcher (no native modules, no DB) reads `update-state.json`, spawns `app\current\pos-hub.exe hub.mjs run`, forwards stop signals, and watches for a `ready` marker file the hub writes at boot step 8. A child that exits non-zero before `ready` twice in `booting_new` → the launcher does the rollback (A17's steps) and spawns `from`. Outside an update, the launcher just relays the child's exit code. Linux: same with `ExecStart=.../app/stable/bin/node .../app/stable/launcher.mjs`.

## Major

**HA1-2 — Self-test runs the real workers against a copy.** A14 says "runs migrations, snapshot load + replay …", and §6.3 makes `selftest` a `cli.ts` subcommand. `lib/boot.ts` starts the print worker, the billing workers (fiscal included, `:279–:284`), the owner-view push and the config poller as part of `boot()`. A self-test built on `boot()` would print tickets for the copy's open jobs, re-send fiscal invoices and push the copy's days to the cloud.
**Fix:** `selftest` is its own path: open the copy, migrate, load snapshot, replay, projection consistency check (§5.8 steps 1–4), load the native modules, exit. It never listens, starts no worker, opens no socket. A test asserts that `fetch` and `net.connect` are never called and no worker starter is called.

**HA1-3 — Automatic rollback can delete real orders.** A17 rolls back by restoring the pre-update backup if the new build is not `ready` after 2 starts. But the hub listens at step 7 (`boot.ts` `phase = 'ready'` at `:273`, workers after), so devices can submit orders, and tickets print, before a crash at step 8 or later. Restoring the backup then silently deletes orders the kitchen is cooking, and possibly events already pushed to the cloud.
**Fix:** auto-rollback only when the live DB has **no event with `seq` above the backup's `max_seq` other than boot events** (`HubStarted`, `ClockAlarm`, migration audit). Otherwise: no restore, state `failed_needs_human`, launcher keeps restarting `current`, alert in the cloud status (S-4) and RB-6 has the manual path.

**HA1-4 — "Restore on a new PC" cannot work as written.** D-3 restores `hub.sqlite` only. The branch identity (`provisioned.branch_api_key`, `backup_encryption_key`, `advertised_host`, `guest_network_cidrs`) lives in `config.json`, not the DB. A fresh install would need `/setup`, but `setup/provision.ts:73` sends `accepted_kinds: ['new_branch']` only; replace-hub belongs to spec 06 (M2, M72 "Requirement on 06"). So the pilot has **no** restore path to new hardware.
**Fix (pilot):** the nightly backup writes a second file, `pos-<branch>-<date>.config.enc` (the `provisioned` block + both keys + network fields, same AES-GCM key). `pos-hub restore <db.enc> <config.enc> --key …` restores both: "the same hub on new hardware". RB-7 then checks `advertised_host` against the new PC's address (DHCP reservation moved to the new MAC). A **stolen** hub (old key still valid) needs key revocation: out of scope (06); recorded in §12.3.

## Minor

**HA1-5 — Key card cannot print at setup.** §6.8 prints it "from the setup page's last step", but at that moment no printer is configured (printers are added later in admin, 03c). **Fix:** print from admin → Backup; admin shows a banner "Backup key card not printed" until one print succeeds (`config.key_card_printed_at`, written by the hub).

**HA1-6 — Race in the switch.** A15 is checked, then A16 stops listeners: an order can land in between. **Fix:** close listeners and stop ticks first, re-check A15 on the now-frozen state; if it fails, exit `3` without switching (listeners come back on restart, ~10 s).

**HA1-7 — Windows text output is localised.** `timeSynced` via `w32tm /query /status` and NIC kinds via adapter names depend on the Windows display language. **Fix:** clock check = skew against the cloud's HTTP `Date` header on each config poll (|skew| < 60 s; OS-independent, also on Linux); NIC kind from `Get-NetAdapter` `PhysicalMediaType` / `Virtual` (locale-independent), names only as a fallback.

**HA1-8 — Build number can repeat.** "Count of published releases + 1" repeats after a deleted draft. **Fix:** `build` = `github.run_number` of `hub-release.yml`; the hub refuses a target with the same `build` and a different `commit`.

**HA1-9 — Manifest not bound to the target.** A13 checks the signature but not that the signed manifest is the one the cloud named. **Fix:** require `manifest.os = host.os`, `manifest.version = target.version`, `manifest.build = target.build`, `manifest.commit = target.commit`.

**HA1-10 — Linux start limit.** `RestartSec=2` with systemd's default `StartLimitBurst=5` per 10 s stops the unit after a burst; A6 says "no start limit". **Fix:** `StartLimitIntervalSec=0` in `[Unit]`. WinSW: confirm in S2 that the last `onfailure` action repeats; if not, list 10 `restart` actions.

**HA1-11 — Events not declared.** `BackupCompleted`, `BackupFailed`, `HubUpdated`, `HubUpdateRolledBack` do not exist in `@pos/events`. **Fix:** §5 lists them (audit stream, v1 schemas, audit map entries); task 6 / 12 add them.

**HA1-12 — Installer upgrade during service.** Upgrade-in-place replaces `app\` while the service runs and does not look at the day. **Fix:** installer reads `/health` `update.window_open` (new field: the A15 predicate); if closed, warns "Restaurant is open: install anyway?" (default No); then stops the service, installs, starts.

**HA1-13 — Defender step on PCs with another antivirus.** `Add-MpPreference` fails when Defender is passive. **Fix:** every installer OS step is best-effort, logged to `logs\install.log`, shown in the summary page; only file copy, ACL, service registration and firewall rule may abort the install.

**HA1-14 — Missed backups.** A Windows Update reboot or a power cut at 04:00 skips that night. **Fix:** after boot step 8, if the last `BackupCompleted` (local) is older than 26 h, run the backup once the A15 idle part holds (no command for 5 min).

## Nit

**HA1-15** Pin WinSW `v2.12.0` (net461 build; .NET Framework 4.8 is in Windows 10/11) by SHA-256 in the repo.
**HA1-16** Download + self-test cost CPU on an N100 at peak: start them only after 5 idle minutes or inside `maintenance_hour`.
**HA1-17** §11 does not say what happens to the QA kit and `ship-client.sh` (they assume a checkout + `tsx`). Say: dev and QA kit keep `tsx`; `ship-client.sh` is retired for bundled installs (the client builds ship inside the bundle).
**HA1-18** Record the accepted risk that the service account can modify `app\` (it needs to, for updates): an RCE in the hub can persist; signature checks protect only the update path.
