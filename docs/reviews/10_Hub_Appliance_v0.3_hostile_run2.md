# 10 Hub Appliance v0.3 — hostile review, run 2

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.3.md`.
- Against: run 1 (`10_Hub_Appliance_v0.1_hostile_run1.md`), the v0.3 self-review table (§12.5), code at `main` `0cd8c36` (`lib/net.ts` host matcher, `engine-host/snapshots.ts` `onSigterm`, `main.ts`, `setup/provision.ts`, `lib/boot.ts`).
- Method: end to end once; then each process boundary (wrapper → launcher → hub → usb child), each file the launcher reads, and each restore path walked with a power cut and with a second machine.
- Checked and **not** a finding: the installer's and setup's `http://localhost:3000/...` calls pass the Host guard (`createHostMatcher` always allows `localhost:<port>` and `127.0.0.1:<port>`, `lib/net.ts:56`).

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 1 Major / 5 Minor / 3 Nit. All fixed in v0.4.

---

## Major

**HA2-1 — Clean stop on Windows rests on an unproven console detail.** A5 / A6a step 3 assume WinSW's console Ctrl+C reaches the **grandchild** (wrapper → launcher → hub). Whether a child spawned by Node shares the console and process group depends on spawn flags (`detached`, `windowsHide`) and on how WinSW raises the event. If it does not arrive, every service stop and every Windows shutdown becomes "launcher waits 25 s, kills the hub": no snapshot, long replay, suspect reprints. Nothing in S2 asks this question.
**Fix:** do not depend on it. The launcher spawns the hub with an IPC channel (`stdio: ['inherit','inherit','inherit','ipc']`) and, on its own stop signal, sends `{ type: 'stop' }` once. The hub treats an IPC `stop` exactly like a signal (`host.onStop` also listens on `process.on('message')`). Whichever arrives first starts the stop; the second is ignored (A5). S2 still records whether the console Ctrl+C arrives, as information, not as a dependency. Test T7 covers the IPC path.

## Minor

**HA2-2 — A wrong `last-stop` makes every boot wait.** A6c trusts `run/last-stop`. If the clock was **ahead** when the hub stopped (wrong RTC, wrong time zone fixed later), every later boot waits the full 120 s until real time passes that value, possibly for days. **Fix:** write `last-stop` only when the latest `clock_skew` check passed within the last 24 h; otherwise delete it. The `built_at` floor stays.

**HA2-3 — Restore can create two hubs with one identity.** The config pair makes "same hub, new hardware" possible, but nothing stops it while the old PC still works (moved, repaired, or simply switched back on). Two hubs then poll and push with the same `branch_api_key`, and the cloud's day data mixes. **Fix:** `pos-hub restore` asks the operator to type `OLD HUB IS OFF` before writing; RB-7 step 1 is "unplug the old hub's network cable and power"; §12.4 records cloud-side detection (two hubs, one key) for 06.

**HA2-4 — Bootstrap link timing in A24 is contradictory.** A24 says the hub writes `HubRestored` "on the next start" and also that "the CLI prints an admin bootstrap link", but the CLI has already exited before that start. **Fix:** the CLI, after replacing the DB, calls `issueAdminBootstrap(tx, 'restore')` itself (M72: works with the hub stopped) and prints the link and its 30 min expiry; `HubRestored` stays with the hub's next boot (§5.10).

**HA2-5 — Who builds the Windows package is unstated.** §6.3 says "Windows natives built on a Windows machine" and Inno Setup needs `ISCC.exe`. Before P2's CI there is no named machine. **Fix:** `package-hub.mjs <os>` fetches prebuilt native binaries for the **target** OS (`prebuild-install --platform --arch --target` for `better-sqlite3`; `npm install --os=win32 --cpu=x64` for `@node-rs/argon2`'s `win32-x64-msvc` package), so a Linux laptop can produce the Windows app folder; spike S3 proves the result loads on the mini PC. The installer is compiled on the pilot mini PC itself (Inno Setup installed there) until P2's `windows-2022` runner does it.

**HA2-6 — `printers_reachable` and printers without status.** 03c allows LAN printers whose status is unknown. A26a says every active LAN printer "answered its last status read", so those would be permanently red. **Fix:** three states: answered → green; unknown (no DLE EOT support) → amber "no status: lost tickets cannot be detected"; failed → red. The pilot rule in §7.7 still requires status (Q7).

## Nit

**HA2-7** L7's wording ("RTC battery-equivalent test") is unclear. Say: "offline, set the clock back 2 days, restart the service".
**HA2-8** The launcher's own Node binary is updated only by the installer. Record it in §7.2: a Node security fix for the launcher ships with the next installer.
**HA2-9** Spike S2's list is spread over three places. Put it in one list (§11 task 1).
