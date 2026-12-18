# RB-7 — Restore a restaurant hub

Spec: `docs/specs/10_Hub_Appliance_Spec_v0.20.md` §3.6a (A24, A24-0, A24-S, A24b, A24c–A24f, A24-L, A24-P), §3.1a A3g,
§9, §6.4 I-3 step 0, §10.3 L11. Status board `docs/plans/10-status.md` AD-8, AD-10. Install a hub: RB-5.
Owner sync after a restore: `owner-sync.md`.

**For whom.** §1–§7 are for the person at the restaurant (not a developer). The restore has **no screen yet** (L-4):
it runs in one Windows Terminal window, where you paste one command and answer its questions. That is the only
terminal step for you. §8–§9 are for a **developer only**.

Texts in quotes are the exact words the hub prints. "(text to confirm)" marks words that are not in our code.

**The rules that are never broken**
1. **Always restore the newest backup pair** on the USB stick (A24f).
2. **Never copy, move, rename or delete `hub.sqlite` alone**: always with `hub.sqlite-wal` and `hub.sqlite-shm`
   (A3g). Do not delete any folder in `C:\ProgramData\PosHub`.
3. **The old hub PC is switched off** and stays off (unplug its network cable) before you restore. Two hubs of one
   branch must never sell at the same time.
4. After a restore the hub **sells nothing until a manager confirms the receipt numbers from paper** (§5). This is on
   purpose: it stops the same receipt number being printed twice.

## 1. First two questions (A24f)

**Question 1: is the old hub's disk readable?** (The PC broke, but its SSD works in another PC or in a USB case.)
If the disk was encrypted you need its **recovery key** from the key card envelope (RB-5 §3.3).
- **Yes** → §2 (copy the folder). Nothing is lost and no confirm is needed. Do not do a backup restore.
- **No / not sure** → question 2.

**Question 2: is there a newer data folder on the PC you restore on?** You find out during the restore (§4 step 7):
the restore prints a line "data…: branch …, <n> events the backup does not have, the last at <time>. These stay in
… and are not used; going back to them later is a support step."
- If that line appears → **stop: do not type the number.** Type `NO` instead (the restore then stops and changes
  nothing) and call support (§8). That folder holds newer sales than the backup.
- No such line → go on with the restore.

## 2. Old disk readable: copy the whole hub folder

1. Old disk in another PC (not running a hub). Open its `ProgramData` folder (hidden: in File Explorer → View → Show →
   Hidden items; text to confirm).
2. Copy the **whole** folder `PosHub` (all of it, with every subfolder) to an external disk. Never pick single files.
3. On the new hub PC, **before** the hub is installed: copy that `PosHub` folder to `C:\ProgramData\PosHub`.
   - The hub is already installed on the new PC and was never set up: Windows "Services" → "POS Hub" → Stop (text to
     confirm); rename `C:\ProgramData\PosHub` to `PosHub-unused-<date>` (never delete it); copy the old folder in.
   - The hub on the new PC was already set up and has sold: **stop, call support.**
4. Run the installer (RB-5 §4). The opening-hours page shows "Kept from the configuration already on this PC.".
   Every "must" step must be OK.
5. Router: move the hub's address reservation to the new PC (RB-5 §3.5), so the tablets find it. If the address is
   different, admin home shows "This PC's network address changed: tablets and screens cannot reach the hub. Choose
   the new address below." → **Change hub address**, choose the cable address, then print the tablets' QR codes again
   ("Hub address set to <address>. Give every tablet and screen the new address: print their QR codes again.").
6. Do RB-5 §7 (hub checks) and §7.5 (stay until the backups are done).

## 3. Before a backup restore

You need:
- The **newer** hub PC with the hub installed by RB-5 §1–§5 (the installer only). **Do not do RB-5 §6 (`/setup`)**:
  the backup brings the branch's registration.
  (Restoring on the same PC after its data was lost is the same; the hub is already installed.)
- The `POSBACKUP` stick from the old hub, plugged in.
- The **key card** (or the hand-written key) from the owner.
- The **paper receipts**: the newest printed receipt and the newest credit note of this branch (from the drawer, the
  bin, the day-close papers). You need them in §5.

**Find the newest pair.** File Explorer → the POSBACKUP stick → `pos-backups`. The files are named
`pos-<branch>-<YYYYMMDD>-<HHmm>.sqlite.enc` and `pos-<branch>-<YYYYMMDD>-<HHmm>.config.enc`. The newest pair is the
one with the highest date and time in the name; both files of the pair have the **same** name before `.sqlite.enc` /
`.config.enc`. Write the name down: `______________________`.

## 4. Run the restore (Windows)

1. Right-click the Start button → **Terminal (Admin)** → Yes (Windows text to confirm). A window opens.
2. In File Explorer hold **Shift**, right-click the newest `….sqlite.enc` → **Copy as path** (Windows text to confirm).
3. In the Terminal type `pos-hub restore ` (with a space at the end), then right-click to paste the path, then a space.
4. Do the same for the `….config.enc` file of the **same pair**. The line now looks like:
   `pos-hub restore "E:\pos-backups\pos-…-20270210-0215.sqlite.enc" "E:\pos-backups\pos-…-20270210-0215.config.enc"`
5. Press Enter.
6. "The backup key from the key card": type the 14 groups from the card (spaces or dashes do not matter), Enter.
7. The restore checks the backup and this PC. It may ask (answer **exactly**, capital letters as shown):
   - "This PC has no hub config." or "The hub config on this PC cannot be read." then "Type DAMAGED to go on" →
     type `DAMAGED`.
   - "The data in <folder> cannot be read." then "Type DAMAGED to go on" → type `DAMAGED` (the hub will ask for the
     paper numbers in §5).
   - "<folder>: branch …, <n> events the backup does not have, …" then "Type the number of events (<n>) to go on"
     → **see §1 question 2: type `NO`, call support.** Only when support told you this folder is from another branch
     or is known to be not needed: type the number.
   - "Make sure the old hub PC is switched off, then type OLD HUB IS OFF" → check that it is off, type
     `OLD HUB IS OFF`.
8. "Waiting for the PC's clock and the hub to start…" → wait (up to a few minutes).
9. The restore prints a **sign-in link**. Hold Ctrl and click it (or copy it into Edge on this PC). It works once.
   The last line contains `"msg":"restored"`: the restore is done.
10. Close the Terminal. Go to §5.

**Reading the last line.** The restore always ends with one line like
`{"level":50,"time":…,"msg":"RESTORE_HUB_RUNNING","reason":"the hub service could not be stopped"}`. The word after
`"msg":` says what happened; find it in §6. `"msg":"restored"` = success.

## 5. The hold and Confirm (A24d, A24e)

After a restore the hub is **held**:
- Tablets and cashier: "This hub was restored. Ask the manager to confirm before billing." Orders can be taken;
  nothing can be billed, returned or reopened.
- Admin home: "This hub was restored from a backup. Billing is stopped until a manager confirms the receipt numbers."
- Also "The old numbers could not be read: check the paper receipts." when a damaged folder was found: then the paper
  numbers are the only source; look carefully.

A manager who may close the business day signs in (the link from §4 step 9), and on **Admin home** finds the section
**"Confirm the restore"**:

1. "Backup from <date>, <time> · <n> h old" (or "<n> days old"). Everything sold after that time is not in this hub.
2. If "Is today <date>? The PC's date could not be checked on the internet." appears:
   - date right → **Yes, the date is right**;
   - date wrong → **No** → "Set the PC's date and time first, then open this page again." (Settings → Time & language →
     Date & time; text to confirm). Then reload admin home.
3. "Find the newest paper receipt and the newest credit note of this branch and type their numbers. Leave a box empty
   if you found none."
   - "Highest receipt number on paper": the number on the newest receipt you found.
   - "Highest credit note number on paper": the number on the newest credit note.
4. Both numbers found → **Confirm numbers**.
   Only one found → type it, leave the other box empty, press **None found (empty boxes)**.
   Nothing found at all → both empty, **None found (empty boxes)**.
   - **Never "None found" for the receipts after a second restore of the same branch** (HA17-6): read the paper
     receipts and type the highest number. (If the branch never printed a credit note, the credit box may stay empty;
     text to confirm with the owner.)
5. Second confirmations:
   - "The backup is <n> days old. Receipts printed after it are not on this hub. Confirm that you found no paper receipt
     or credit note." → only if that is really true: **Yes, none found**. Otherwise search again and type the number.
   - "The date could not be checked. Confirm that you found no paper receipt or credit note." → same.
   - "This number is much higher than the hub's numbers. Check it on the receipt." → check the receipt; right →
     **Yes, the number is right**; a typo → correct the box.
   - "Type a whole number in each box, or leave it empty and press None found." → only digits.
6. "Confirmed. Billing continues; the next receipt number is <n>." → done. The next receipts jump to a much higher
   number on purpose (at least 10 000 above every number found). That is correct; tell the cashier.
   "This hub is not waiting for a restore Confirm." → it was already confirmed.

**After Confirm**
1. The hub makes a new backup by itself (RB-5 §7.5: wait until "Last backup" shows `local` and `usb` with today's time).
2. **Owner sync reset**: the hub does it by itself when the internet is there. Check admin home: the "Owner sync"
   line goes back to "Up to date"; the hub check "Owner sync after a restore" shows "reset done after the restore".
   If it says "Reset required" or "Owner sync may need Reset (was this hub restored?)" → press **Reset owner sync…**
   as in `owner-sync.md`, section "After restoring a hub database: press "Reset owner sync"".
3. Hub address changed (new PC)? → §2 step 5.
4. Admin home shows "Backup key card not printed" after a restore (the backup does not carry that mark). The key is
   the same as on your card. Do RB-5 §8 steps 1–4 once (print, type the last 4, **Confirm**) and put the new card into
   the envelope with the old one.

## 6. What each message means

| `msg` / text | Plain words | What to do |
|---|---|---|
| `restored` | Done. | §5. |
| `not_operator` "refusing to run: not the hub operator" | The Terminal is not "Admin". | §4 step 1 again. |
| `'pos-hub' is not recognized…` (Windows text to confirm) | The hub is not installed, or the Terminal was opened before the install. | Install (RB-5 §4), open a new Terminal (Admin). |
| `usage` | The command line is wrong. | Two file paths, each in quotes, nothing else. |
| `OPERATOR_BUSY` "… is running: close that window, then run again" | Another window (a restore or the installer) is working on the hub. | Close / finish that window, run again. |
| `restore_key_invalid` "the key does not match its check group: type it again from the key card" | A typo in the key. | Run again, type carefully. |
| `restore_key_invalid` "this is not the key of the restored backup" | Another key than the first try. | Use the key card of this branch. |
| `restore_backup_unreadable` "the backup files cannot be decrypted with this key, or are damaged" | Wrong key card (another branch), or the file is damaged. | Check the key card's branch name. Right card → try the same pair from the old PC's `backups` folder if you have it; else the **next newest** pair, and tell the manager the backup is older. |
| `restore_backup_unreadable` "the backup pair does not belong together (branch)" | The two files are not one pair. | Both names must be equal before `.sqlite.enc` / `.config.enc`. |
| `restore_backup_unreadable` "the backup database is damaged or empty" / "cannot be read" | The file is damaged. | As above: the next newest pair. |
| `RESTORE_BUILD_TOO_OLD` "this build is older than the backup: install a newer build first" | The installer on this PC is older than the hub that made the backup. | Get the newest installer from the developer, install it (RB-5 §4), run the restore again. |
| `restore_disk_space` "not enough disk space" | The PC is too full. | Free space (not in `C:\ProgramData\PosHub`), run again. |
| `restore_refused` ""OLD HUB IS OFF" was not typed" (or "DAMAGED", or the number) | You typed something else. Nothing was changed; the hub runs as before. | Run again when ready (or call support, §1 question 2). |
| `restore_no_answer` | No answer was given. Nothing changed. | Run again. |
| `RESTORE_HUB_RUNNING` "the hub service could not be stopped" / "the hub is still starting" | The hub did not stop in 60 s. | Wait 2 minutes, run again. Again → restart the PC, run again. |
| `RESTORE_UNFINISHED` "the restore has switched: run the same restore again to finish it" / "another restore is unfinished: run it again with the same files, or `--abort`" | A restore was cut (power, window closed). | Run **the same command with the same two files** again. |
| `RESTORE_UNFINISHED` "run `pos-hub restore --abort`" | An abort was cut. | Type `pos-hub restore --abort`, Enter. Then start again. |
| `RESTORE_SWITCHED` "the restore has already switched to the backup; run the same restore again to finish it" | You typed `--abort` after the restore had already switched. Nothing changed. | Run the same restore again (it only goes forward). |
| `restore_not_ready` "The hub did not become ready in time. Run the same restore again (it continues), or install a fixed build first." | The hub did not start on the restored data. | Run the same command again. Again → call support. |
| `RESTORE_GO_BACK_OPEN` "an upgrade is being undone: run the installer again first" | An upgrade on this PC was half undone. | §7. |
| "Nothing is unfinished." | `--abort` with nothing to abort. | Nothing. |
| Restore ended but admin home does not open (the hub refuses to start: in the log `restored_db_short` or `restored_json_unreadable`) | The restored data was cut by a power loss. | Run the same restore command again; it repairs it. Again → call support. |
| Desk: "This hub was restored. Ask the manager to confirm before billing." | The hold. | §5. |

`RESTORE_NEWER_DATA` comes only from the installer's go-back (the installer asks "Data written since … will not be in
the restored hub … Go back anyway?" instead): answer **No** and call support.

**Power cut during a restore:** the data that was live before is never touched. Run the same command again; it
continues or starts over by itself. **To stop a restore before it switches**: `pos-hub restore --abort` puts back
everything as before. After it switched, `--abort` is refused (`RESTORE_SWITCHED`): only forward.

## 7. A go-back is open (`RESTORE_GO_BACK_OPEN`)

An upgrade failed and the installer started going back to the old version, but it was cut.
1. Run the **same installer** again (the one of the failed upgrade). It finds the open go-back and finishes it.
   Answer its questions (RB-5 §12).
2. When the installer says "Went back to <version>" (or the hub runs again), run the restore again (§4) if it is
   still needed.
3. "The go-back failed again after it switched: call support" or any "call support" → call support. The developer
   clears the go-back (§8 step 9) and then a pair restore works.

## 8. Developer only: support step for an older or newer data folder (A24f, until L-14)

Use when §1 question 2 found a folder with data the backup lacks, and the owner decided to work on that folder
instead of the backup (or after a restore, to go back to the earlier folder). Never by restaurant staff. Always
`hold: true`: the hub sells nothing until Confirm with the paper numbers.

**Before you start**
- AnyDesk into the hub PC; PowerShell **as Administrator**.
- Bring a `sqlite3.exe` (from sqlite.org, version ≥ 3.37) into `C:\support\` — read only copies with it, never the
  live files.
- No other hub command may run: `C:\ProgramData\PosHub\run\operator.json` must not exist (close every other
  Terminal and the installer). The spec asks for the operator lock (A6i) here; no command takes it for a hand step
  today (see the note at the end), so this check is the stand-in.

**Steps**
1. Stop the hub and wait for STOPPED:
   ```powershell
   sc.exe stop PosHub; do { Start-Sleep 2; $s = (sc.exe query PosHub | Select-String STATE) } until ("$s" -match 'STOPPED'); $s
   ```
2. List the data folders and the live one:
   ```powershell
   $home_ = 'C:\ProgramData\PosHub'
   Get-ChildItem $home_ -Directory | Where-Object { $_.Name -match '^data(-.*)?$' } | Select Name, LastWriteTime
   (Get-Content "$home_\config.json" -Raw | ConvertFrom-Json).data_dir
   Get-ChildItem "$home_\run" -Filter restore-in-progress; Get-Content "$home_\run\upgrade.json" -ErrorAction SilentlyContinue
   ```
3. For **every** data folder (one at a time): copy its DB set (all three files) to a scratch folder and read it there.
   ```powershell
   $f = 'data'   # then each data-<id>
   $c = "C:\support\check-$f"; New-Item -ItemType Directory -Force $c | Out-Null
   Copy-Item "$home_\$f\hub.sqlite*" $c        # hub.sqlite, hub.sqlite-wal, hub.sqlite-shm together
   C:\support\sqlite3.exe "$c\hub.sqlite" "PRAGMA integrity_check; SELECT DISTINCT branch_id FROM events; SELECT MAX(seq), (SELECT recorded_at FROM events ORDER BY seq DESC LIMIT 1) FROM events; SELECT series, MAX(number) FROM invoices GROUP BY series; SELECT series, MAX(floor) FROM invoice_number_floors GROUP BY series; SELECT payload FROM events WHERE stream_type='hub' AND event_type='HubRestored' ORDER BY seq DESC LIMIT 1;"
   Get-Content "$home_\$f\restored.json" -ErrorAction SilentlyContinue
   ```
   Write down per folder: branch, `MAX(seq)`, newest `recorded_at`, highest `sale` / `credit` number, highest `sale` /
   `credit` floor, the `prior` of its newest `HubRestored` and of any `restored.json`. A folder whose
   `integrity_check` is not `ok` or that cannot be opened goes into `unread` (its folder name). Only folders of **this
   branch** count for the numbers. Delete `C:\support\check-*` afterwards (they hold sales data).
   The backup pair cannot be read directly (no decrypt command). Its numbers are in the folder a restore of it made
   (`data-<id>` of that restore); if it was never restored on this PC, put nothing for it and rely on the paper numbers
   at Confirm.
4. `prior` = per series (`sale`, `credit`) the highest `max` and the highest `floor` over every folder and every
   `prior` found in step 3 (`null` when none).
5. Into the **chosen folder** write `restored.json` (UTF-8, no BOM; `restore_id` new and never used before;
   `backup_max_seq` = that folder's own `MAX(seq)` (≥ 1); `backup_at` = its newest `recorded_at` in Unix ms):
   ```powershell
   $chosen = "$home_\data"   # the folder the owner chose
   $rj = '{"restore_id":"support-20270210-1","mode":"pair","hold":true,"backup_max_seq":4711,"backup_at":1770000000000,"prior":{"sale":{"max":1200,"floor":null},"credit":{"max":14,"floor":null},"unread":[]}}'
   [IO.File]::WriteAllText("$chosen\restored.json.tmp", $rj); Move-Item -Force "$chosen\restored.json.tmp" "$chosen\restored.json"
   ```
6. Keep `config.json` and change **only** `data_dir` to the chosen folder. The spec says with `launcher config`
   (A9a), but the built `launcher config --set` refuses `data_dir` (AD-7: `maintenance_hour`, `opening_hours` only),
   so by hand, temp + rename:
   ```powershell
   Copy-Item "$home_\config.json" "$home_\config.json.before-support-$(Get-Date -f yyyyMMddHHmm)"
   $cfg = Get-Content "$home_\config.json" -Raw | ConvertFrom-Json
   $cfg.data_dir = $chosen
   [IO.File]::WriteAllText("$home_\config.json.new", ($cfg | ConvertTo-Json -Depth 20 -Compress)); Move-Item -Force "$home_\config.json.new" "$home_\config.json"
   (Get-Content "$home_\config.json" -Raw | ConvertFrom-Json).data_dir
   ```
   The `config.json.before-support-*` copy holds the branch key and the backup key: delete it once the hub runs.
7. Last, in this order: if `run\upgrade.json` says `"phase":"going_back"` remove it; then remove
   `run\restore-in-progress` if it exists.
   ```powershell
   if ((Get-Content "$home_\run\upgrade.json" -Raw -ErrorAction SilentlyContinue) -match '"going_back"') { Remove-Item "$home_\run\upgrade.json" }
   Remove-Item "$home_\run\restore-in-progress" -ErrorAction SilentlyContinue
   ```
8. `sc.exe start PosHub`. Admin home shows the restore banner and "Confirm the restore"; the manager does §5 with the
   paper numbers. `restored.json` disappears from the folder once the hub has booted (it became `HubRestored`).
9. Only to clear an open go-back for a pair restore (§7 step 3): with the service stopped, remove `run\upgrade.json`
   (step 7's first line), start the service, then the pair restore (§4).

Linux (after the pilot): the same with `sudo systemctl stop pos-hub`, folders under `/var/lib/pos-hub/`, the config
`/etc/pos-hub/config.json`, every file written **as `poshub`** (`sudo -u poshub …`), backup files copied into
`/var/lib/pos-hub/restore-in/` before `sudo pos-hub restore <db.enc> <config.enc>` (A24-L).

## 9. Developer only: old data folders (A24-P, L-15)

The pilot hub never deletes data folders. Every restore leaves the previous folder as history. (A24-P says the hub
check "Backup USB drive" shows their total size; the built check shows only the drive: text to confirm. Meanwhile:
`Get-ChildItem C:\ProgramData\PosHub -Directory -Filter data* | % { "{0} {1:N0} MB" -f $_.Name, ((Get-ChildItem $_.FullName -Recurse -File | Measure-Object Length -Sum).Sum / 1MB) }`.)
Clean up by hand, only:
1. after the hold is confirmed (admin home shows no restore banner; `/health` has `"restore_held":false`), and
2. never the folder `config.json`'s `data_dir` names, never a folder named by `run\restore-in-progress` or
   `run\upgrade.json` (both should be absent), and
3. never a folder holding events the live DB lacks (L-14): check on copies first —
   ```powershell
   C:\support\sqlite3.exe "C:\support\check-old\hub.sqlite" "ATTACH 'C:\support\check-live\hub.sqlite' AS live; SELECT COUNT(*) FROM main.events WHERE event_id NOT IN (SELECT event_id FROM live.events);"
   ```
   (both copied with all three files, as §8 step 3). `0` → the folder may go.
4. Move the whole folder (all files together) to an external disk first; delete it from the PC only after the owner
   agrees. Write the date and folder here:

| Date | Folder | Moved to | By |
|---|---|---|---|
| | | | |
