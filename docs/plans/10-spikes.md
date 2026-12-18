# 10 Hub Appliance — spikes S2 / S3 (spec 10 v0.20 §11 "Spike list", plan task 1)

**Where these ran:** a GitHub Actions `windows-latest` runner, not the pilot mini PC (owner 2026-12-18: no Windows
machine on a good connection, the mini PC not here yet). Runner: Windows Server 2025 Datacenter 10.0.26100, NTFS,
4 vCPU, the runner user is an elevated Administrator, Defender real-time protection off. Node v22.24.0, pwsh 7.6,
Windows PowerShell 5.1 for the hub's own queries.

**How:** `.github/workflows/windows-spike.yml` (push to `spike/windows-*`, one job) packages the hub with
`package-hub.mjs win32 --build 1` and runs `tools/spike/windows-s2.ps1` (+ the Node scripts in `tools/spike/`). Each
check prints `SPIKE <id> PASS|FAIL|SKIP <detail>`; the job summary and the `spike-results` artifact hold the table and
the JSON per check.

**Runs:** 1–3 stopped at the client build (row W-1), 4 reached the checks (harness gaps in the service rows), **5 is
the result below**: https://github.com/arsiihere/pos/actions/runs/50364411058. Run 4 (same checks, harness bugs in the
service rows): https://github.com/arsiihere/pos/actions/runs/50362097428 — its lock / Inno / natives / fsync /
backup numbers agree with run 5. **Run 6** (same checks + a volume probe and the WinSW log, on the doc commit):
https://github.com/arsiihere/pos/actions/runs/50365511805 — every row as in run 5; its extra facts are folded in below.

## Results (run 5)

| Id | Spec | Result | What was measured |
|---|---|---|---|
| W-1 case paths | A3c, B-4 | **FAIL (repo)** | `apps/client/src/features/staff/orders/order-screen/Cart.tsx` and `cart.ts` differ only in case. On case-insensitive NTFS the import `./Cart` resolves to `cart.ts` first (`.ts` before `.tsx`) and `vite build --mode staff` fails with `MISSING_EXPORT Cart / CartList / SendBar`. The workflow works around it (folder emptied, `fsutil file setCaseSensitiveInfo … enable`, files moved back; on a non-empty folder fsutil refuses, `0x91`). B-4's `windows-2022` matrix leg of `hub-release.yml` will hit the same failure. Fix belongs to the client owner (rename one file). |
| S3-package | A7, A7a, B-1…B-3 | **PASS** | `package-hub.mjs win32 --build 1` on Windows: the clean-tree check, the nodejs.org `win-x64/node.exe` download checked against `SHASUMS256.txt`, both natives, `manifest.json`, 5 s. `pos-hub.exe` sha256 `f691be79…ca825` (Node v22.24.0). Run 4 needed the result folder moved out of the checkout (an untracked `spike-results/` made the tree dirty: the clean-tree rule works). No `--test` fallback used. Packaged on Windows, not Linux as the spike list says; the package step only copies files, so the same folder is expected from Linux (not compared here). |
| S2-lock | A6i, HA17-1 | **PASS** | The hub's own `createWin32Host().lock()` (helper `LOCK_HELPER`: `powershell -NoProfile`, `[IO.File]::Open(…, OpenOrCreate, ReadWrite, None)`, `Wait-Process` on the parent PID). Take: 2.2–2.8 s (PowerShell start). A second process is refused: `host.lock()` → `null`, the read-only try-lock → `null`, a raw .NET open → sharing violation 32. `operator.json` readable from Node and PowerShell meanwhile. Holder killed (TerminateProcess): the helper exits with it, the lock is free in ~200 ms. Helper killed (holder alive): free in ~200 ms. `release()`: free in ~200 ms. **The mechanism works as A6i writes it.** Note: ~2.5 s per take is the PowerShell start, so a try-lock costs that too. |
| S2-ask | I-3, HA17-2, HA18-1 | **PASS** | Inno Setup 6 is preinstalled on the runner. A test setup (`tools/spike/ask.iss`) run with `/VERYSILENT /SUPPRESSMSGBOXES`: `[Code]` starts the child with `Exec(…, ewNoWait, …)`, polls for `question-<n>.json` (`FileExists` + `LoadStringFromFile`), writes `answer-<n>.json` (`SaveStringToFile` to `.tmp` + `RenameFile`) and `alive`, and waits for `result.json`. The child (a stand-in for `launcher upgrade --ask-dir`) asked a `choice` and a `text` question; both answers came back with the right `id`; Setup saw `result.json` and exited 0; 1.6 s in all. **Inno's file exchange works unattended as I-3 writes it.** Not driven: the real `launcher upgrade` (task 6), the 60 s `alive` timeout, a `secret` answer's delete. |
| S2-service-install | I-1, U3 | **PASS** | WinSW 2.12.0 `WinSW-x64.exe`, sha256 `05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da` (the repo has no `deploy/windows/winsw.sha256` yet: use this value). `install` exit 0; `sc.exe config PosHub obj= "NT SERVICE\PosHub"` exit 0; `sc qc` shows `SERVICE_START_NAME NT SERVICE\PosHub`; WinSW then runs under it (next rows). **No LocalSystem fallback needed.** `sc qsidtype` says `NONE` and the virtual account still works. |
| S2-service-acl | I-2 step 3, A8, HA6-13 | **PASS** | `sc showsid PosHub` prints the SID before the service exists, but `icacls /grant *<that SID>` then fails with 1332 (no mapping), as does the grant by name. After `install` + `sc config`: by SID and by name both exit 0. **Only the spec's order works: service and account first, then the ACL by SID.** |
| S2-service-restart | A6 | **FAIL (finding)** | Child exits 3, 4, 0 → 3 starts, ~3.2 s apart (2 s `onfailure` delay + start), as `nt service\poshub`; **no start after 0** in 15 s. But after the exit 0 **the service stays `Running`** (WinSW 2.12.0 keeps the wrapper alive with no child) — it is not `Stopped`. So "never after 0" holds, yet `host.service.state()` would say `running` with no launcher. **Cause (run 6, WinSW log):** on the exit 0 WinSW calls `SignalStopped()`, which opens the service control manager and fails as `NT SERVICE\PosHub`: `WinSW.CommandException: Failed to open the service control manager database. Access is denied.` So this is the virtual account, not WinSW in general (LocalSystem would be allowed). Run 6: same, starts 2.99 s apart. |
| S2-service-ctrlc | A5, I-1 | **PASS** | `Stop-Service` → the child sees **`SIGINT`** (WinSW's Ctrl+C), exits; the stop took 256 ms. |
| S2-service-account | §11 S2 | **PASS** | As `nt service\poshub`: write + fsync + rename in `ProgramData\PosHub` (10 ms), bind `0.0.0.0:18093`, HTTPS out (HTTP 200). |
| S3-natives-service | A7, S3 | **PASS** | A mini launcher run by WinSW as `nt service\poshub` loads both natives from the package copy in Program Files with its `pos-hub.exe` (better-sqlite3 3.53.4 WAL + FULL write, argon2 hash + verify), forks `pos-hub.exe hub.mjs run` with IPC; `/health` 200 after 1.5 s (setup phase). |
| S2-service-ipcstop | A5, A6a | **PASS** | `Stop-Service` → the launcher sees `SIGINT`, sends IPC `{ type: 'stop' }`, the hub exits 0 in 31 ms (setup phase). WinSW's Ctrl+C reaches the whole console group, so the hub child gets it too; with A5's "first request wins" that is harmless. |
| S2-hostchecks-service | A30 | **FAIL (finding)** | `/health` `host_checks` as `nt service\poshub`: 13 rows, but **two queries fail as the service account**: `backup_volume` (`Get-Volume -FileSystemLabel POSBACKUP` → command failed) and `disk_encryption` (`Win32_EncryptableVolume` → `Access denied`). As the runner Administrator both answer. `backup_volume` is the A22 USB destination finder, so on a real hub the USB backup would never be found. Run 6 as the account: `Get-Volume` itself works (lists C: `Windows`, D: `Temp`), and `[IO.DriveInfo]::GetDrives()` works too (label, NTFS, type); the `BACKUP_VOLUME` command exits **1 with empty stderr** when no `POSBACKUP` volume exists (`Get-Volume -FileSystemLabel` with no match writes a non-terminating error; `-ErrorAction SilentlyContinue` hides it, but `powershell -Command` still exits 1), and `runPs` turns that into "check failed". So `backup_volume` is a **no-stick-present bug on any account** (the runner Administrator's row was amber too; its detail was not captured), not a permission problem; `disk_encryption` is a permission problem. Others: `firewall_rule` red (no rule on the runner), `third_party_av` green, the rest amber as expected on a runner. |
| S3-hub-user / -provisioned-user | A6a, A5 | **PASS** | The packaged hub as the runner user, forked with IPC: setup phase `/health` 200 in 0.8 s, IPC stop → exit 0 in 21 ms; provisioned (fake branch, no cloud) `status ready` in 1.1 s, IPC stop → exit 0 in 28 ms. Every host check answers as Administrator. |
| S2-fsync | A9a | **PASS (+ finding)** | NTFS, `ProgramData`: 20 × write + fsync + rename (onto the existing file), max 9 ms. Opening a folder and `fsync` on it → **`EPERM`** (win32 `fsyncDir()` is a no-op: confirmed it has to be). A rename onto a file another handle holds open → `EPERM` (A24 step 2 makes this moot, recorded). |
| S2-volcache | A6f step 6 | **PASS** | `Write-VolumeCache -DriveLetter C` as Administrator: 650–690 ms; the hub's `FLUSH_VOLUME` constant through `powershell.exe` with `POS_HUB_DRIVE` exits 0. Not run as the service account (A6f runs it from the elevated installer / launcher install). |
| S2-backup-stall | A19a, A22a | **PASS (slower than run 10)** | 1 032 MB DB (WAL, `synchronous=FULL`), `db.backup()` through the writer connection while that connection writes one small transaction after another: backup 16–18 s; write gaps during it p50 4 ms, p99 18 ms, **max 508–552 ms**, 14 gaps > 100 ms of 2 650. Writes alone: p50 3, p99 13, max 1 329 ms (one fsync outlier). **Run 6, same runner type: backup 57.9 s, during it p99 441 ms, max 1 407 ms, 122 gaps > 100 ms** (writes alone p99 12, max 1 602) — runner disks vary 3×; these numbers say nothing firm about the mini PC. The runner's disk is a network-backed VM disk; run 10 measured 3.3 s / 64 ms on a laptop SSD. The mini PC number decides A22a's "at once while the restaurant works" (> 48 h) case. |
| S2-defender | A6f | **SKIP** | Defender real-time protection is off on the runner (`RealTimeProtectionEnabled=False`). The `app\*.partial` hold and the 10 s retry need the mini PC. |

## Spec questions these results raise (owner / spec writer; nothing changed in code)

1. **A30 / A22 `backup_volume` and `disk_encryption`.** (a) `BACKUP_VOLUME` (win32-ps.ts) exits 1 when no
   `POSBACKUP` volume is present, so the row reads "check failed" instead of "no stick" on every account: a code fix
   (end the command with something that succeeds, e.g. `@(Get-Volume … ) | …`, or `[IO.DriveInfo]::GetDrives()`, which
   works as the account) — whether a stick, when present, is found as the account is still a mini PC check.
   (b) `Win32_EncryptableVolume` is Access denied to `NT SERVICE\PosHub`: read the BitLocker state elsewhere (the
   installer records it) or let `disk_encryption` stay amber "not read" by design.
2. **A6 exit 0 under WinSW 2.12.0 as `NT SERVICE\PosHub`.** After the launcher exits 0 on its own the service stays
   `Running` with no child, because WinSW cannot open the SCM to report the stop (Access denied). After a service stop
   this does not matter (the SCM is already stopping it). If any launcher path exits 0 on its own, the spec should say
   what then happens (give the account the right to its own service with `sc sdset`, exit non-zero, or accept it).
3. **A6i cost.** Each `host.lock()` / try-lock starts PowerShell (~2.5 s on the runner). Not wrong, but `OPERATOR_BUSY`
   answers and every passed-on child's try-lock pay it.
4. **W-1** is a client file-name bug, not a spec issue, but B-4 (Windows release leg) depends on it.

Confirmed as written: A6i mechanism, I-3 file exchange through Inno Setup, U3 account by `sc config` (no fallback),
HA6-13 order (service first, then ACL by SID), A5 Ctrl+C reaching the child, IPC stop, A7 natives under the service
account, A9a's Windows `fsyncDir` no-op.

## Still for the pilot mini PC (Windows 11)

- Power loss: pulling the plug in A24 S6 (staging) and S7 (config switch), then run again and `--abort`
  (`config.json`'s rename must survive); 03a task 28 style crash checks.
- Restart and Windows Update restart with `WaitToKillServiceTimeout` = 30 000, **after one reboot** (HA6-12): how long
  the stop really gets.
- `POSBACKUP` USB sticks, exFAT and NTFS: write + fsync + rename, `Write-VolumeCache`, and the `backup_volume`
  finder as the service account (after question 1).
- Defender on: the hold on `app\*.partial` and A6f's 10 s retry; third-party AV row.
- The 1 GB backup stall on the mini PC's own disk (A22a).
- DHCP lease time after service start, Windows Time step delay, BIOS keeping local time after a battery change.
- Windows 11 specifics: the network profile (Private) and firewall rule rows green after the installer, Inno Setup's
  real installer (I-2) with UAC, `launcher upgrade --ask-dir` itself (task 6), and every A30 row green as the account.
