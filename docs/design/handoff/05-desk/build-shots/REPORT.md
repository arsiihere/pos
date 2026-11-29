# 05-DESK build shots — U1 desk core (PHASE 1)

The running client (`#/bills`, 05 v1.0.42 DU-1 – DU-14) on the 02b-TK demo hub (`apps/client/e2e/shots/demo-setup.ts`,
Sana at Counter 1, hub clock moved to 2:04 PM). The desk's data come from the **PHASE 1 fixture** scenario of each frame
(`apps/client/src/features/desk/data/fixture.ts`, the frames' own data from `gen/core.py`); the shell (top bar, tabs,
banners) is the real one. Rebuild with:

```bash
pnpm --filter @pos/client build
```

```bash
cd apps/client && TZ=Asia/Karachi POS_DESK_HANDOFF=<checkout of docs/design/handoff/05-desk> npx playwright test -c playwright.desk-shots.config.ts --trace off
```

`<Frame>.png` is the build at 1920 × 1080, compared with `design/screens/<Frame>.png` of `origin/lane-05-desk/design` @
`682b8b74`. **Diff** = pixels whose largest colour channel differs by more than 24 (of 255), whole frame / desk body
(under the bar, aligned: build y 80 ↔ frame y 76, 1000 px tall). Figures: `results-en.json`, `results-ur.json`.

## Differences shared by every frame (intended)

| # | Difference | Reason |
|---|---|---|
| S-1 | Top bar 80 px with the 02b-TK tab pills, their glyphs and the "Customer screen" button; frames draw a 76 px bar with grouped tabs | The frames say "Shell = 02b-TK as built" (CHANGES §1). The 4 px also shifts everything under it, which is most of the whole-frame figure; the body figure removes it. |
| S-2 | No requests shield with "1" | Sana is not an approver on the demo hub; the shield shows for approvers only (01d). |
| S-3 | "Still to pay" = Σ the rows shown (Rs 33,680); frames print Rs 41,950 | The frames' strip is a sample figure; the build adds the rail's dues (DU-5). |
| S-4 | No "On card machine 0:42" chip on T9 | The machine lane is client-local (GAPS G-8): it shows once this desk sends T9 to the machine (DeskCardBusy does). |
| S-5 | "Still eating" count 1 (one row); frames "5" over one row | The frames' count is a sample; the build counts the rows it has. |
| S-6 | Idle method buttons show "—", frames show T7's amounts | No bill picked → no amount to say (D-4); the frames reuse T7's figures. |
| S-7 | Urdu frames: person and item names stay English | Owner data (CHANGES §7, as 02b-TK); the frames transliterate them. |
| S-8 | The 4 px shorter body moves the bottom-anchored parts (Paid button, strip, dock) 4 px | S-1. |

## Per frame

| Frame | Diff (whole / body) | Verdict | Differences beyond S-1 – S-8 |
|---|---|---|---|
| Main (= DeskPayCash) | 12.14 / 5.55 | Close | — |
| DeskHome | 8.67 / 4.57 | Close | S-6 |
| DeskEmpty | 5.93 / 2.50 | Close | — |
| DeskBill | 9.89 / 4.56 | Close | — |
| DeskPayCash | 12.14 / 5.55 | Close | — |
| DeskPayCashShort | 11.25 / 5.16 | Close | — |
| DeskPaid | 10.63 / 6.15 | Close | PRA invoice number reads "sending…": CloseSplit answers `fiscal_state: 'pending'` and the desk does not re-read the bill for the number (no PRA adapter on today's hub either, GAPS G-15) |
| DeskPrintFailed | 10.83 / 7.33 | Close | as DeskPaid |
| DeskPayCard | 11.41 / 5.30 | Close | lane timer shows the real elapsed time (0:00 at the shot), frame 0:42 |
| DeskCardBadCode | 11.49 / 5.32 | Close | as DeskPayCard |
| DeskCardBusy | 10.21 / 4.77 | Close | T11's lines are the fixture's (3 lines summing to the row amount), frame lists 4 lines |
| DeskBlocked | 13.68 / 9.40 | Close | T2's lines are the fixture's: the void-waiting line is "Chicken Karahi · Half", frame "Seekh Kabab ×6" (fixture data) |
| DeskTotalChanged | 12.38 / 7.50 | Close | the new total in the banner is the fixture's (Rs 6,910) |
| DeskRush | 13.33 / 7.45 | Close | T4+T5's lines are the fixture's; the 25 rows are the fixture's rush set |
| DeskSearch | 8.01 / 2.92 | Close | — |
| DeskSearchPhone | 7.19 / 2.84 | Close | the paid-today row (#48) under the phone group comes with DB-11 `bills-today` (PHASE 2) |
| DeskOffline | 9.85 / 4.10 | Close | — |
| DeskError | 9.98 / 5.36 | Close | — |
| DeskPayQR | 15.56 / 10.61 | Close | no QR picture: the owner's uploaded image is served by DB-1's asset route (desk-build); the fixture has none |
| DeskPayQRUrdu | 16.49 / 15.63 | Close | as DeskPayQR, S-7 |
| DeskServiceCharge | 11.79 / 7.06 | Close | the toast sits over the pay column bottom-end (fixed to the page), frame 120 px from the frame's bottom |
| DeskScanOpened | 9.89 / 4.64 | Close | — |
| DeskCashDrop | 10.29 / 4.27 | Close | — |
| DeskCashConfirm | 8.95 / 5.83 | Close | — |
| DeskDrawerOther | 10.30 / 4.49 | Close | — |
| DeskPaidElsewhere | 12.02 / 7.42 | Close | "at 2:03 PM" (the fixture's close time), frame 2:05 PM |
| CardDeclinedCheck | 8.48 / 4.91 | Close | — |
| DeskNoShift | 6.52 / 9.37 | Close | the strip shows "—" for card / bills (no shift → no takings), frames print sample figures; "Paid today 0" |
| DeskUrdu | 13.09 / 12.00 | Close | S-7 |
| DeskRushUrdu | 13.83 / 12.35 | Close | S-7, DeskRush |
| DeskCardUrdu | 11.63 / 10.16 | Close | S-7 |
| DeskNoDay | — | Not shot | needs a closed business day on the demo hub (the shell banner reads the catch-up day state); the desk side (pay off) is tested in `desk-screen.test.tsx` |

Not in this report yet: U2 / U3 / U4 frames (their lanes add `desk-shots-u2.spec.ts`, `-u3`, `-u4`), and every PHASE 2
re-shot on the real api.
