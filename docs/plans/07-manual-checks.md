# 07 manual checks (07 plan tasks 7.2–7.4; spec 07 v0.9.3 §7.6, §10.2 row 7, §12.1)

Hand checks for 07 Owner View. Spec: `docs/specs/07_Owner_View_Spec_v0.9.3.md`. The owner runs them **on the pilot
hardware and the QA kit**: the hub mini PC, its internet line, the owner's own phone on mobile data, a laptop on the
LAN. They never run in a cloud session or in CI (CLAUDE.md "Cloud sessions and CI"). Nothing here is run or ticked by
the build.

They check what the gate cannot: real figures from a real day, a real phone over a real mobile network, a real internet
cut at the router, a real restore of the hub database, and the P1 / P2 timings on the real disk. The logic behind each
check is already covered by the §10.1 tests (`docs/plans/07-status.md`, "Definition of Done → T-row → test file").

**How to fill it in:** tick `[x]` when a step behaves as written. When it does not, leave `[ ]` and write what you saw
in **Notes** (a screenshot is the best note). Fill in the **Done by / date** line under each check.

**How to report it:** `tools/local/checks-report.sh <PR> docs/plans/07-manual-checks.md` posts the filled-in list as a
comment on PR `<PR>` (the `build/07-owner-view` PR).

**Sign-off rule (§12.1):** checks 1–5 pass and P1 / P2 are recorded (check 6) before README row 07 moves to Implemented.

---

## 0. Before you start

### 0.1 What can run today

| Waits for | What it is | Checks that wait |
|---|---|---|
| **O9 Urdu** | The Urdu drafts in `docs/design/handoff/07-owner-view/urdu-todo.md` (designer table + 51 build helpers + 2 hub keys) need a native review | 7 |

### 0.2 Build and deploy

As `05-manual-checks.md` §0.2, at the release commit of `build/07-owner-view`:

1. **Cloud first** (runbook `docs/runbooks/owner-sync.md` "Deploy order"): deploy the cloud release (it runs migration
   `0030_owner_view.sql`).
2. Then the hub: `sudo systemctl stop hub`, check out the same commit in `/opt/pos-hub`, ship the client
   (`apps/hub/deploy/ship-client.sh <ssh-target>`), then `sudo systemctl start hub` (hub migration 0044 runs at boot).
3. `http://<hub>/health` answers; `http://<hub>/admin` loads.

### 0.3 Devices and people

| Name here | What | Opens |
|---|---|---|
| **PHONE** | the owner's own phone on **mobile data** (Wi-Fi off) | the owner app (cloud) |
| **LAPTOP** | a laptop on the restaurant LAN | `http://<hub>/admin` and `http://<hub>/admin/owner/` |
| **ROUTER** | the hub's internet line (the router or its WAN cable) | — |
| **OWN** | the owner (owner app login) | |
| **MGR** | a manager with **View reports** and **Close business day** | the hub admin |

Data: the pilot's **real** trade, at least one closed business day and the open one (§12.1 "with real pilot data").

---

## Check 1. Hub admin: the owner tile and the hub page (§7.4, §8 hub wiring)

| ☐ | Step | Expected | Notes |
|---|---|---|---|
| [ ] | 1. On LAPTOP, **MGR** signs in at `http://<hub>/admin`. | The **Owner view** tile shows an Owner sync line: "Up to date · N min ago" (N ≤ 2 while the hub is online). Never "Starting" more than ~2 minutes after a hub start. | |
| [ ] | 2. Open **Owner view**. | `/admin/owner/` opens on **Home** for the open day, with no error; the back link returns to `/admin`. | |
| [ ] | 3. Sign in as a staff member **without** View reports. | The tile is not there; `/admin/owner/` says "You can't see the owner view". | |

Done by / date: ______

## Check 2. The owner's phone walkthrough over mobile data (§8, §12.1; hub and cloud)

| ☐ | Step | Expected | Notes |
|---|---|---|---|
| [ ] | 1. On PHONE (mobile data), **OWN** opens the owner app and picks the pilot branch. | **Home** shows today's open day: Sales, Bills, Avg bill, Total leakage; "Live · <time>"; the sales-so-far line against the usual. | |
| [ ] | 2. Compare with LAPTOP's `/admin/owner/` Home for the same day. | The same figures on both (R5), the "as of" time aside. | |
| [ ] | 3. Compare Sales with the hub's X report for the open day (Reports → X). | Sales = the X's net sales (T1). | |
| [ ] | 4. Open the day list; pick yesterday's closed day. | Each row names its date and day report number (DR-…) and its sales; yesterday's Home shows "Closed · <date> · DR-…"; Sales = that day's Z (T1). | |
| [ ] | 5. **Sales** tab: Today, then a custom range of 7 dates. | By hour, order type, payment method, items and categories; the range totals add up the days. A range over 31 dates is refused with a message. | |
| [ ] | 6. **Leakage** tab for yesterday. | Each kind with its value and who asked / who approved; each row opens its evidence. The values match the day's Z (discounts, comps, voids, returns) (T3). | |
| [ ] | 7. Lock the phone for 5 minutes, open it again. | Home reads again by itself; no stale "Live" time. | |

Done by / date: ______

## Check 3. Internet cut (plan 7.2; §7.2 step 3, §7.4)

| ☐ | Step | Expected | Notes |
|---|---|---|---|
| [ ] | 1. Note Home's sales on PHONE. Unplug ROUTER's WAN (the LAN stays up). | Staff keep taking orders and payments as normal (the hub needs no internet for them). | |
| [ ] | 2. Take two sales on the hub. Wait 3 minutes. LAPTOP: `/admin`. | The tile says "Offline since <time of the cut>"; **Reset owner sync…** is disabled while offline. `/admin/owner/` still shows the new sales (the hub page reads the hub). | |
| [ ] | 3. PHONE: Home. | "Not live · hub offline since <time>"; the figures are as of the cut (the two sales are not there yet). | |
| [ ] | 4. Plug ROUTER back in. Wait 2 minutes. | The tile goes back to "Up to date"; PHONE's Home goes live and now includes the two sales. Nothing is lost. | |

Done by / date: ______

## Check 4. Restore drill (plan 7.2; §6.2, §5.4 visibility, runbook)

Do this on the **QA kit** hub, never on the pilot's live hub.

| ☐ | Step | Expected | Notes |
|---|---|---|---|
| [ ] | 1. Take a hub DB backup (06's backup, or `sudo systemctl stop hub` and copy `hub.sqlite*`). Note the date. | | |
| [ ] | 2. Close the business day, open the next one, take one sale. Wait for "Up to date". | PHONE's day list shows the new day. | |
| [ ] | 3. Stop the hub, restore the backup from step 1, start the hub. Wait 3 minutes. | The tile says **"Owner sync may need Reset (was this hub restored?)"** (its doc comes back stale) or **"Reset required"**. | |
| [ ] | 4. As **MGR**, press **Reset owner sync…** on `/admin` and confirm (runbook "After restoring a hub database"). | The tile goes back to "Up to date" after the next pushes. The hub's audit log has "Owner sync reset" by MGR. | |
| [ ] | 5. PHONE: the day list. | The restored hub's dates show its figures. The day only the old hub had (step 2) is still listed, with the chip **"From an earlier hub"**; opening it shows the chip on Home (and "Not closed (earlier hub)" if it never closed). | |

Done by / date: ______

## Check 5. A replacement hub (§7.2 step 0)

| ☐ | Step | Expected | Notes |
|---|---|---|---|
| [ ] | 1. On the QA kit, start a hub with an empty data directory, provisioned for the same branch. | Before its first push the tile says "Starting"; it resets by itself (no button) and then says "Up to date". | |
| [ ] | 2. PHONE: the day list. | The old hub's days stay visible, marked "From an earlier hub" where the new hub has no day on that date. | |

Done by / date: ______

## Check 6. P1 and P2 on the pilot mini PC (§7.6; plan 7.3)

On the pilot mini PC, real disk, a quiet machine, nothing else running (CLAUDE.md "Test environment"). Never with
`TMPDIR=/dev/shm`.

```bash
pnpm test:perf open-build range-read
```

| ☐ | Test | Budget | Measured (copy the `[07 P…]` lines) |
|---|---|---|---|
| [ ] | **P1** open build at 2 000 orders (`apps/hub/test/owner-view/open-build.perf.test.ts`) | total ≤ 500 ms; read 2′ and read 5 ≤ 150 ms each; command p99 rise ≤ 20 ms | |
| [ ] | **P2** 31-date hub read (`apps/hub/test/owner-view/range-read.perf.test.ts`) | ≤ 300 ms (owner-sales and owner-leaks) | |

A miss goes to the owner; changing the 60 s cadence needs an OQ-5 ruling (§7.6).

Done by / date: ______

## Check 7. Urdu (O9)

| ☐ | Step | Expected | Notes |
|---|---|---|---|
| [ ] | 1. A native reader goes through `docs/design/handoff/07-owner-view/urdu-todo.md`. | Each draft is right or corrected in the file; then the build copies the corrections into `ur.ts` / `strings.ts`. | |
| [ ] | 2. PHONE in Urdu: Home, Sales, Leakage. | Right to left; money, times, names and DR numbers stay left to right inside each line; nothing cut off. | |

Done by / date: ______
