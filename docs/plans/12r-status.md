# 12r status

**State:** READY FOR QA (lead, 2026-12-30). All seven phases are written; from here the FIXER is the only writer of code on this lane. Nothing goes to `main` before QA (owner 2026-12-30). Pictures A, B, C approved.

| Phase | Written | Left |
|---|---|---|
| 1. Ground | 12 of 12 | QA |
| 2. App on a real phone | 9 of 10 | 2.9 on the owner's phone |
| 3. Door payments | 11 of 11 | QA |
| 4. Money back | 7 of 8 | 4.7: the run of 20,000 evenings (`node tools/local/door-evenings.mjs 20000 1`), on the QA server |
| 5. Clean-up, STOP 1 | 2 of 4 | 5.2 by hand, 5.3 real phones |
| 6. Where is he? | 7 of 7 | QA |
| 7. Online, STOP 2 | 6 of 7 | 7.6 with the owner's word |

Last checked together by the lead (2026-12-30): typecheck of every package; the kit from an empty machine with all 12 of its checks; one busy evening right to the rupee; the APK and its native tests on GitHub (before the last merges).

**Checked by the fixer on the QA server (2026-12-30, code of `ac0701e3b`):**
- The wide test set: 4,115 passed, 1 skipped.
- Every `12-`, `12r-`, `05-` and `02-golden-` browser file, kiosk and tablet-landscape: green, two exceptions, both green when run again alone. The files the lead could not judge (02-golden-service-a, -b, 05-desk-qa17, -qa5-desk, -qa5-hold) are green, g and h too.
- `05-desk-qa6-screens:274` (the holder's tab asleep) red once with two runs side by side, then 3 of 3: this machine's load.
- `05-desk-qa6-phone:106` (Urdu) red once in the long run, green alone: see Later.
- `door-evenings` 20,000 from seed 1, on the code of `49df6c633`: 299,705 calls, 0 wrong, 58 minutes (two side by side). Again on the final code before READY FOR MERGE.
- Machine: 4 cores, 16 GB; the line "Machine" below is the lead's.

**Later (old, small, no money):**
- "Close bill · already paid" on the desk shows "Enter", but with no method picked Enter goes to the search: only the tap closes. The same on `main`. Seen while mending R-30.
- Shift screen on a phone, Urdu: "{n} payments" is 13px, the guard wants 14. Only seen when the shift has payments, so the guard's own run does not meet it. `ShiftScreen.tsx` is the same on `main`.
- From QA R-26, all the same on `main` (the numbers are QA's): **01d lane** 4 (a void request on the phone and "Your requests waiting" show no order number), 9 (Counter 2 and the tablet say "No requests waiting" while one waits on the manager's phone); **02b lane** 8 (the title "Your table" for a delivery); **05 lane**, day close page 5 (date as 2026-12-30), 6 ("Paid deliveries on the road" has no age), 7 (a cancelled paid order stands in two warnings), 13 (wallet rows wrap); **12 lane** 11, 12 (Settle: amounts near the Change button, buttons near the line), 15 (Came back window: chips and the blacklist box).
- The delivery board on a window under about 1,500 wide: its columns are fixed (360, rest, 900), so "Ready to go" is very narrow. The counters are 1,920. **12 lane**, seen while mending R-21.

**For the owner:** on `main` today "Paid at the door" by a wallet fails with `BILL_TOTAL_CHANGED` when its tax rate differs from cash. Fixed in `93d508afb`; it goes to `main` with the rest, after QA (owner 2026-12-30).

**Open points for later tasks (lead):**
- 3.1: the money hole "too much is paid twice" is fixed in spec v0.10, the function, its tests and `door-money.mjs`.
- 4.2: `ZReportIssued.after_close[].amount_minor` is not negative today, but B-1 needs a minus. Settle it before 4.2 (05 v1.0.107 marks it).
- 4.0: the `rider_settled` audit map changes old rows on a rebuild: the migration of phase 3 deletes the `audit` checkpoint, or the map is applied only when the new field is there.
- 4.3: "found under another number" may point at an EARLIER trip's payment. Then the manager must be asked "Did Bilal take cash?" as the cashier is at the settle (`door-money.mjs 0 12682`; 1 of 20,000 loaded evenings).
- 3.4 builds `numberCountsAt`; its counter use stands in B-1 (phase 4): both reach `main` together.
- 3.5: `door_card_enabled` must not be switched on before Q2 and #8 know the card (rider-cash.ts passes no `card`; settle.ts refuses `card_mode`).
- STOP 1: the Urdu texts (approve page, owner switch, notifications) get a native read by the owner.
- CLAUDE.md's e2e list does not name `12r-` yet; `e2e-shard.mjs` does.
- Merge day: spec versions and migration numbers clash with 08e and 02q; whoever merges second renumbers.

- Foundation v1.24 DRAFT (relay token) needs the owner's yes before online is switched on.
- Release: cloud first, then hub (Z reports may carry a minus after close).

**Owner's to-do:** Google developer account (later; does not hold up STOP 1). Owner 2026-12-30: "I will use .apk for now no play store stuff". Google's check of apps from outside the Play Store goes worldwide during 2027 (first stores in January, then every install source): the free limited account or a registered one before it reaches these phones (spec §7).
**Machine:** 7 GB, 2 cores: one heavy command at a time (`flock /tmp/pos-gate.lock`), `turbo --concurrency=1`. Android cannot be built here: `rider.yml` on GitHub.
