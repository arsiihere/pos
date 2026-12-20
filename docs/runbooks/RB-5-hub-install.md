# RB-5 — Install a restaurant hub

Spec: `docs/specs/10_Hub_Appliance_Spec_v0.20.md` §6.4 (I-1, I-2, I-4), §7.7, §3.3 A9c, §3.6 A19–A23a, §3.8 A30–A31, §3.1a A3g, §10.3 (L1–L15).
Restore a hub: RB-7 (`RB-7-hub-restore.md`). Owner sync: `owner-sync.md`.

**For whom.** The person who installs a hub at a restaurant. You do not need to be a developer. No step here needs a
terminal. Texts in quotes are the exact words on the screen. "(text to confirm)" marks words that are not in our code
(Windows, BIOS, router screens): check them on the pilot PC and correct this file.

**The rules that are never broken**
1. **Never copy, move, rename or delete `hub.sqlite` alone.** It always goes together with `hub.sqlite-wal` and
   `hub.sqlite-shm` in the same folder. A `hub.sqlite` without its `-wal` file looks fine but has lost the last sales,
   and nothing warns you (A3g known limit). Better: do not touch anything in `C:\ProgramData\PosHub` at all.
2. **You do not leave the restaurant before the first backup is on this PC and on the USB stick** (step 7.5).
3. **The PC may be switched off at night, but only after the day close shows "Backup done: you may switch off".**
4. The key card and the USB stick are never kept together, and never next to the hub.

## 1. What you bring

- The mini PC (Windows 11, x64, SSD, at least 4 GB memory, at least 20 GB free disk).
- The installer `PosHubSetup-<version>.exe` (from the developer, on a USB stick or download).
- A **second USB stick** for backups, at least 16 GB (text to confirm: size), used for nothing else.
- A network cable for the hub. A UPS for the hub, the router and the printers.
- The **registration code** for this branch (12 letters and digits, works once, for 24 hours), from the owner or support.
- Pen, the paper key form (or a notebook page), an envelope.
- The pilot only: AnyDesk installed with unattended access, a strong password and 2FA (§7.2).

## 2. BIOS settings (before Windows)

Switch the PC on and press the BIOS key (often `Del` or `F2`; text to confirm for the pilot model).

1. **Power on after power loss**: set to "Power On" (BIOS names: "Restore on AC Power Loss", "AC Back", "After
   Power Failure"; text to confirm). The PC must start by itself when the power comes back.
2. **Clock = local time.** Set the BIOS date and time to the restaurant's local time now (Windows expects this).
3. Check that the disk is the SSD and that the clock battery (RTC) keeps the time: note the BIOS time, unplug the PC
   for 1 minute, plug it in, check the time again. Wrong → have the battery replaced before you go on.
4. Save and exit.

## 3. Windows settings (before the installer)

1. Windows 11 is genuine and activated: Settings → System → Activation → "Active" (text to confirm).
2. Windows Update: install every update now and restart until none is left (so no big update comes in the first
   week of service).
3. **Device encryption** (HA16-12). Settings → Privacy & security → Device encryption (text to confirm). Do **one** of:
   - switch it **Off** (preferred for the pilot); or
   - keep it on and print / write down the **recovery key** (Settings → Privacy & security → Device encryption →
     BitLocker drive encryption → Back up your recovery key; text to confirm). That key goes into the envelope with
     the key card (step 8). Without it nobody can read this disk if the PC breaks (RB-7 question 1).
   While the drive is encrypted, the hub check **Disk encryption** stays "Check" with the text "system drive encrypted:
   keep its recovery key with the key card (RB-5)". That is expected; it does not stop the hub.
4. Connect the hub to the router **by cable** (not Wi-Fi).
5. Router: give the hub PC a fixed address (DHCP reservation) and every network printer a fixed address
   (router menu names: text to confirm for the pilot router). Write the hub address here: `__________`.
6. Plug in the backup USB stick. Format it: File Explorer → right-click the stick → Format… → File system **exFAT**,
   Volume label **POSBACKUP** (capital letters exactly) → Start (Windows texts, text to confirm). Leave it plugged in.

## 4. Run the installer

Double-click `PosHubSetup-<version>.exe` and answer "Yes" to "Do you want to allow this app to make changes" (Windows
text to confirm).

**First checks** (the installer stops or asks when a check fails):

| Message | What to do |
|---|---|
| "This PC runs Windows 10. The POS hub is meant for Windows 11. Install anyway?" | Pilot: press **No** and use a Windows 11 PC. |
| "This PC has less than 4 GB of memory (… MB). The POS hub needs at least 4 GB." | Stop. Use another PC or add memory. |
| "The POS hub needs at least 20 GB of free disk space (… GB free)." | Stop. Free space or use another PC. |
| "The system disk is a hard disk, not an SSD. The hub will be slower and less robust. Install anyway?" | Press **No**. The hub needs an SSD (§7.7). |
| "The POS Hub service did not stop within 60 s. Nothing was changed. Try again after closing time." | Only when a hub is already installed: restart the PC, run the installer again. |

**Page "Opening hours"** — "When is the restaurant open? Times are rounded outwards to whole hours." (A9c, U11)

1. "Opens at (HH:MM):" type the opening time, for example `12:00`.
2. "Closes at (HH:MM; a time before the opening time = after midnight):" type the closing time. **Past midnight is
   normal:** a restaurant open from noon to 3 at night is `12:00` and `03:00`.
3. Read the lines under the boxes before you press Next:
   - "Open 12:00 to 03:00 (next day), in whole hours." — check that this is right (a closing at 02:30 shows 03:00:
     times are rounded outwards).
   - "Open 24 hours." — only when both times are the same.
   - "Windows will not restart for updates between …:00 and …:00." — this is the open period.
   - "Nightly maintenance and backup hour: …:00."
   - "The restaurant has no closed hour: the backup will run while it may be open." — tell the manager; the backup
     after each day close still runs.
   - "Kept from the configuration already on this PC." — the hub was installed before; the boxes cannot be changed
     here (changing the hours later is a developer task for now, text to confirm).
4. "Type the opening and closing times as HH:MM, for example 12:00 and 03:00." means a time was typed wrongly.

**Page "Time and network"** — "The hub keeps the restaurant's time; the tablets reach it over this network."
1. "Time zone:" choose the restaurant's time zone (Pakistan: `Pakistan Standard Time`).
2. Leave "Set this PC's network to Private (recommended on the restaurant network)" ticked.

Press Install.

## 5. The installer's last page: "Result"

"What was done on this PC. Every "must" step has to be green."

Each line starts with **OK** (green), **CHECK** (amber), **FAILED** (red) or **NOT DONE** (grey).

The **must** steps (all must be OK):
"Package", "Service wrapper (WinSW 2.12.0)", "Launcher", "Service and account", "Folder permissions (A8)",
"Seed config and hub build (launcher install)", "Shutdown time", "Firewall rule "POS Hub"", "Start the hub".

The **best-effort** steps (CHECK is allowed, but fix it if you can): "Network profile Private", "Power settings",
"Windows Update active hours", "Defender exclusions", "Time zone", "Windows Time".

| You see | Meaning and what to do |
|---|---|
| Top line "Every "must" step is green. Restart the PC once (the shutdown time takes effect only after a restart)." | Good. Go to step 6. |
| Top line "The installation is NOT complete. Fix the red step, then run this installer again." | One must step is FAILED; every later step shows "not done: an earlier "must" step failed". Take a photo of the page, restart the PC, run the same installer again (it is safe to run again). Still FAILED → call support with the photo and the file `C:\ProgramData\PosHub\logs\install.log`. |
| CHECK on "Network profile Private" | Settings → Network & internet → Ethernet → Network profile type → Private (text to confirm). |
| CHECK on "Power settings" | Settings → System → Power: Screen and sleep → "Never" for sleep; and ask support (text to confirm). |
| CHECK on "Windows Time" | Settings → Time & language → Date & time → "Set time automatically" On, then "Sync now" (text to confirm). |
| CHECK on "Defender exclusions" or another antivirus installed | Remove any other antivirus, or ask support to add the hub folders (`C:\ProgramData\PosHub\data*`, `C:\ProgramData\PosHub\backups`) to its exclusions. |

Press Finish. The browser opens "Set up this hub" (`http://localhost:3000/setup`). **Restart the PC now** (Start →
Power → Restart) before you continue; after the restart open `http://localhost:3000/setup` in Edge or Chrome on the
hub PC.

## 6. Set up the hub (`/setup`)

1. "Registration code": type the 12-character code.
2. "Hub address on this network": choose the **Cable** address (the one you reserved in step 3.5).
3. Press **Set up hub**. "Setting up…", then "Hub is set up" and "Hub restarting…". Wait for "Hub is ready".
4. Press **Open sign-in here** (the link "Works once, for 30 minutes") and create the first manager as shown.
   "This link has expired" → ask support for a new first-admin link.
5. "Check the code: 12 letters and digits" / "This code is wrong, used or older than 24 hours." → ask the owner for a
   new code.

The hub now makes its first backup by itself (it has none yet; it runs at the start, A22a). Keep the USB stick in.

## 7. Before service: printers, devices, the hub checks

1. Add every network printer (Admin → Printers) and press its test print. Each printer must show its status (a
   printer that does not answer status is "Check" in the hub checks).
2. Pair the tablets, the cashier PC and the kitchen screens as usual.
3. Open **Admin home** (`http://localhost:3000/admin`) and read the panel **"Hub checks"**. Each row is "OK", "Check"
   or "Fix now":

| Row | Must be | If not |
|---|---|---|
| Clock | OK | See §10 "Clock texts". |
| Firewall | OK | "firewall rule "POS Hub" missing" → run the installer again. "firewall rule not read …" → wait 10 minutes; still there: call support. |
| Network type | OK | "… is a Public network: set it to Private" → step 5 table. "network type not read …" → check by hand: Settings → Network → the network's properties shows **Private**; then go on. |
| Network cable | OK | "… (Wi-Fi): connect the hub by cable". "…: adapter type not read …" → check by hand that the hub's cable is plugged in. "no network address" → the PC has no network: connect it. |
| Backup USB drive | OK | "POSBACKUP USB drive not found" → the stick is missing or its name is not exactly `POSBACKUP`. "POSBACKUP USB drive not read …" → wait 10 minutes; still there: call support. |
| Last backup | **Two** rows, both OK: one "local: …", one "usb: …" (v0.22 BR-22) | See step 7.5. A red row also shows a red banner on admin home: "Last backup too old or missing: …". |
| PC restart | OK "restarted since the install" | "restart the PC once, in the next closed period (…)" → restart it. |
| Antivirus | OK "Microsoft Defender only" | "…: add the hub folders (data*, backups) to its exclusions". "antivirus not read …" → wait 10 minutes; still there: call support. |
| Hub address | OK | "… is not an address of this PC" → router reservation; or the button **Change hub address** (then print the tablets' QR codes again). |
| Backup key card | OK "printed <date>" | Step 8. |
| Printers | OK | Check the named printer. |
| Owner sync after a restore | OK "no restore" | Only after a restore: `owner-sync.md`. |
| Disk encryption | OK "system drive not encrypted", or Check "system drive encrypted: keep its recovery key with the key card (RB-5)" | Step 3.3. |

4. **7.5 — Stay until the first backups are done (HA15-3).** In "Hub checks", **Last backup** must show **two** rows
   with today's time: `local: <date> <time>` and `usb: <date> <time>`, both OK. Then open File Explorer → the
   POSBACKUP stick → folder `pos-backups`: there are two files with today's date, `….sqlite.enc` and `….config.enc`.
   - Only `local` is OK, `usb: never` or "failed: …": check the stick (name `POSBACKUP`, exFAT, not full, not
     read-only), plug it in again, then **restart the PC**: at the start the hub copies the backup to the stick at
     once. (Without a restart it tries again within the hour when the stick was not found, else after 6 hours.)
   - `local` not OK ("local: never" or "failed: …") after 10 minutes: call support. Do not leave.
   - Only one "Last backup" row: the hub build is older than spec 10 v0.22 (BR-22); call support. Do not leave.
   - Banner "Backup failed: do not switch off, call support": call support. Do not leave.

## 8. The backup key card (A23, A23a, HA16-13)

The key card is the only way to open a backup. Without it, a broken hub cannot be restored.

1. Admin home: the banner "Backup key card not printed" is shown. In the section **Backup** press **Print key card**.
2. "Choose a network printer": press the receipt printer. ("No network printer. Add one on the Printers page first."
   → step 7.1.)
3. The card prints: "BACKUP KEY CARD", the branch name, the date, 14 groups of 4 characters, a QR code, "Needed to
   restore a backup of this hub." and "Keep it away from the hub and the USB drive."
   "The key card was not printed on <printer>. Check the printer and try again." → paper, cable, power; try again.
4. "Type the last 4 characters of the card." Type the **last group** printed on the card, press **Confirm**.
   - "Key card confirmed. Keep it away from the hub and the USB drive." → done.
   - "These are not the last 4 characters of the card. Check the card and try again." → read the card again.
5. **Write the key by hand** on the key form (or a notebook page): all 14 groups, in order, clearly (`0` zero and `O`
   look alike; the hub reads O as 0 and I or L as 1, so either is fine). Read it back group by group against the card.
   A phone photo of the card is allowed as a second copy (A23a), kept by the owner, not on the hub PC.
6. Put the printed card (and, if the disk stays encrypted, the Windows recovery key from step 3.3) into the envelope.
   Give it to the owner to keep **away from the hub**, in another place than the USB stick. Keep the hand-written
   copy in a **third** place.
7. Thermal paper fades. After 180 days the hub check "Backup key card" turns "Check" with "print the key card again":
   repeat steps 1–4 and replace the card in the envelope (the key itself does not change).

## 9. Hand-over to the manager

Tell the manager, and show it once with a real day close:
1. At closing, close the business day as usual. The day close shows the backup line:
   - "Backup running — do not switch off the PC": wait.
   - **"Backup done: you may switch off"**: the PC may now be switched off (Start → Power → Shut down).
   - "Backup saved on this PC. USB failed: <reason>. You may switch off and tell the manager": the PC may be switched
     off; tomorrow check the stick (reasons: "no USB stick found", "the USB stick is full", "the USB stick cannot be
     written to", "the copy did not check out", "no backup on the USB stick yet").
   - "Backup failed: do not switch off, call support": leave the PC on and call support.
2. **Never switch the PC off before that line says you may.** Never pull the plug of a running hub (the UPS is for
   power cuts only).
3. The USB stick stays in the hub. It is not taken home.
4. If the PC is left on at night it backs up at the backup hour by itself.
5. Billing message "This hub was restored. Ask the manager to confirm before billing." appears only after a restore
   (RB-7 §5).

## 10. Clock texts (A31)

The hub keeps the restaurant's time. The "Clock" row in "Hub checks" can show:

| Text | What to do |
|---|---|
| OK | Nothing. |
| "cannot check the time without internet" (Check) | Nothing urgent. When the internet is back it checks again. |
| "the PC's time is wrong" / "the PC's time is probably wrong" (Fix now) | Settings → Time & language → Date & time: "Set time automatically" On, correct time zone, "Sync now" (text to confirm). Then restart the PC. |
| "restart needed: the hub clock is … behind" (or "ahead") | Nothing: the hub restarts by itself when the restaurant is quiet (at most once in 6 hours). |
| "The hub's clock is <n> ahead. To fix it: at closing stop the hub and start it again after <time> — the restaurant cannot work until then" | At closing, after the day close says "Backup done: you may switch off", **switch the PC off** and do not switch it on before <time>. (A PC that stays on: Windows "Services" → "POS Hub" → Stop, then Start after <time>; text to confirm.) First correct the Windows time as in the row above. |
| "Owner decision: keep working with times <n> ahead, close for the time it takes, or restore the backup from before <time>" | Call the owner and support. The owner chooses one of the three. Restoring is RB-7. |

## 11. Live checks on the pilot PC (§10.3) — the installer records each with its date

Do these on the pilot mini PC before the first day of service. Write the date, your name and the result. Each row
says which step of this runbook (or RB-7) it uses. Not done = the pilot does not start (12.1 Definition of Done).

| # | Check | RB step | Date | By | Result |
|---|---|---|---|---|---|
| L1 | Install on a PC with no `C:\ProgramData\PosHub`; every "must" step OK; `/setup` answers | §4–§6 | | | |
| L2 | Restart the PC, nobody signs in to Windows → admin home answers within 90 s | §5 restart | | | |
| L3 | Open orders, then pull the plug → after power-on the hub is back, nothing lost, reprints marked | §2.1 | | | |
| L4 | A Windows Update restart happens only in the closed period | §4 opening hours | | | |
| L5 | Windows "Services" → "POS Hub" → Stop: one snapshot line in the log, the service does not restart by itself | §10 | | | |
| L5a | With open orders, Start → Power → Restart: snapshot and exit 0 in the log before the PC goes off | §5 "Shutdown time" | | | |
| L5b | End the launcher in Task Manager (`pos-hub-launcher.exe`): the hub stops cleanly; after the restart only one hub runs | — (support) | | | |
| L6 | Each network printer shows status; take its paper out → the ticket becomes a suspect reprint | §7.1 | | | |
| L7 | Clock 2 days **behind** without internet → hub waits, starts, "Check"; connect the internet → one restart when quiet, new times right. Clock 5 h **ahead** → "Fix now", no restart loop, one restart once the restaurant is quiet after the stamped time. Then two weeks without a restart: note the drift here | §10 | | | |
| L11 | USB backup; restore on a second PC with the key card; the hold blocks a sale and a return; Confirm with a paper number; owner sync reset; tablets reconnect after the router reservation is moved | RB-7 | | | |
| L12 | Uninstall (Settings → Apps → POS Hub → Uninstall), leave "Delete restaurant data" unticked → the data is kept; install the same version again → it runs with the same data | §12 | | | |
| L13 | Upgrade while open → "The restaurant is working (…). Install anyway?"; at closing → the new build runs; a broken test build → "The new version did not start. Go back to …?" → the old build runs; pull the power during the upgrade, run the installer again → "An upgrade to … did not finish." with its choices | §12 | | | |
| L14 | Tablets, kitchen screens and printers reconnect after every restart above | all | | | |
| L15 | Restart the router → the tablets reach the hub within 2 minutes | §3.5 | | | |

L8–L10 are Part P2 (automatic updates). L16 is the Linux check, needed before the first Linux hub, not the pilot.

## 12. Installer again: repair, upgrade, uninstall

- **Same or newer installer on a PC that has a hub** = repair / upgrade. The opening-hours and time pages are skipped.
  The installer shows the hub's questions one by one:
  - "The restaurant is working (<reason>, last activity <n> min ago). Install anyway?" → **No** during service; run it
    after closing.
  - "The hub is not answering. Install anyway?" → Yes.
  - "The new version did not start. Go back to <version>?" → Yes.
  - "Data written since <time> (<n> events, last at <time>) will not be in the restored hub; it stays in the old data
    folder. Go back anyway?" → **No**, and call support.
  - "An upgrade to <version> did not finish." with "Finish the upgrade to …", "Go back to …", "Install …" → choose
    "Finish the upgrade"; when unsure call support.
  - "A restore is unfinished. Continue it (you need the two backup files and the key) or abort it?" → RB-7 §6.
  - "the launcher stopped answering for 60 s: run the installer again" → run it again.
  - Any text ending in "call support" → stop and call support with a photo of the page.
- **Uninstall** (Settings → Apps → POS Hub → Uninstall): "Delete restaurant data" stays **unticked**. The text "The
  program is removed. The restaurant data (sales, backups, settings in C:\ProgramData\PosHub) is kept, so a new
  install continues with it." confirms it. Never tick "Delete restaurant data" unless support tells you to.

## 13. Linux hubs (after the pilot)

Linux hubs come after the pilot (L-15); the first one needs live check L16 first. The install script
`deploy/linux/install.sh` (I-4) ships inside the linux package (spec 10 v0.21 BR-14). Differences from Windows:
- BIOS clock stays **UTC** (not local time).
- `sudo <package folder>/deploy/linux/install.sh <package folder> --opens <hour> --closes <hour>` installs user `poshub`, `/etc/pos-hub/config.json`, data in `/var/lib/pos-hub/`,
  the service `pos-hub` and the automount of the `POSBACKUP` stick at `/media/posbackup` (exFAT).
- There is no "Result" page: the script prints the result on its last lines; opening hours come from `--opens` / `--closes`.
- Every other step of this runbook (key card, USB stick, stay until both backups, switch off only after "Backup done",
  the hub checks, the clock texts) is the same.
