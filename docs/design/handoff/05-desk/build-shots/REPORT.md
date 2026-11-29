# 05-DESK build shots — PHASE 2, on the real api with real bills

Every desk frame (U1 desk core, U2 flows, U3 My shift / Manager tools, U4 tablet / phone / customer display) drawn by
the running client (`lane-05/desk-ui` in PHASE 2: `data/live.ts`, `data/flows-live.ts`; no `window.__POS_DESK_*`
fixture hook is set) on a **demo hub of its own per frame** (`apps/client/e2e/shots/demo-setup.ts` `startDemo({ desk })`,
started in the Playwright worker). The frame's bills are **seeded through the hub's real commands** over HTTP
(`apps/client/e2e/desk-shots/desk-scene.ts`, each person on a paired device of their own): OpenTable / MergeTables /
SubmitOrder, the tablet Bill (RequestBill → `asked_at`, 02a v1.1.12 BR-1), PrintCheckBill, takeaway and parking keys
sent "pay later" and made ready at the Pass (asked = all ready, DB-13), SetSplits + AddPayment + CloseSplit (part paid),
VoidItems / ApplyDiscount / ReopenBill / ReturnFromInvoice / RecordPettyCash raised by a person whose role asks a manager
and answered by the manager Imran on **his own listed phone with his PIN** (AnswerRequest), CountShift,
RecordCardSettlement, CloseBusinessDay. The hub clock is moved along the frames' story (shift 12:51, asks 1:50 – 2:03,
shot at 2:04 PM on Saturday 28 Nov 2026). Then the frame's person signs in on the frame's device at the frame's size and
the frame's steps are typed and clicked in the real UI.

Only three frames inject a fault at the browser instead of the hub: DeskOffline / ManagerOffline (the hub sockets are
closed and the browser goes offline — `routeWebSocket`, `setOffline`), DeskError (the hub's answer to open-bills and to
the payment replaced by a 500). DeskTotalChanged and DeskPaidElsewhere hold the desk's AddPayment while another device
changes or pays T7 through the hub, then let it go: the refusal is the hub's own.

Run:

```bash
pnpm --filter @pos/client build
cd apps/client && TZ=Asia/Karachi POS_DESK_HANDOFF=<checkout of docs/design/handoff/05-desk> npx playwright test -c playwright.desk-shots.config.ts --trace off
```

(`POS_DESK_FRAMES=DeskHome,MixedPay …` shoots only those frames and merges them into the results files.)

`<Frame>.png` is compared with `design/screens/<Frame>.png` (Main ↔ DeskPayCash). **Diff** = pixels whose largest
colour channel differs by more than 24 of 255: whole frame / desk body under the shell bar aligned (build y 80 ↔ frame
y 76, 1000 px tall; kiosk frames only). Figures: `results-en.json`, `results-ur.json` (U1), `results-u2-*.json`,
`results-u3-*.json`, `results-u4-*.json`. **Verdict**: *Close* = the frame's state is drawn and every difference is
listed with its reason; *Different* = a piece of the frame's state is missing or drawn otherwise because of an app / hub
issue (A-n) or a missing row (U-n, G-n, FIXTURE); *Not shot*. Result: **79 frames shot — 54 Close, 25 Different, 0
failed**; DeskNoDay, RiderSettle and HostileReview are not shot (below).

## Demo hub (desk mode of `demo-setup.ts`, additive: the 02b-TK shots keep their config)

- Day **28 Nov 2026**, opened 12:50 PKT; `day_min_gap_hours` 1 (the frames close the day at 2:04).
- Tables **T1 – T15** and **Family 2** (floor "Ground").
- Payment modes with their tax rates (05 v1.0.41 DB-1 / DB-2): Cash 16 %, Card 5 %, **Easypaisa** (static QR, wallet
  easypaisa, the frame's QR uploaded as its PNG image), **JazzCash** (static QR, no image); tax profile `tc-food`
  cash 16 % / digital 5 %, rounding to Rs 1; two card machines (DB-5); 5 % dine-in service charge (DB-6).
- The frames' T7 items at the frames' prices: Chicken Karahi · Full 2,200, Seekh Kabab ×6 900, Naan 60, Paye 1,450,
  Soft drink 140 (with the menu's Raita 120 the T7 bill is the frame's Rs 5,710 → Rs 6,624 / 5,996).
- The frames' people: Sana, Zain, Bilal (role "Cashier": every permission, but void / discount / return / reopen ask a
  manager; no skip-blind-count) and the manager **Imran** (PIN 1234).

## Differences shared by every frame (intended)

| # | Difference | Reason |
|---|---|---|
| S-1 | Top bar 80 px with the 02b-TK tab pills, glyphs, "Customer screen"; frames 76 px with grouped tabs | "Shell = 02b-TK as built" (CHANGES §1). The 4 px moves everything under it; the body figure removes it. |
| S-2 | No requests shield with a count | Sana is not an approver (her role asks a manager); the shield is for approvers (01d). |
| S-3 | Strip "Card · my shift / Bills · my shift / Still to pay" are the real shift (e.g. Rs 0 · 0 · Rs 28,652); frames Rs 48,200 · 132 · Rs 41,950 | Sample figures in the frames. Bills · my shift counts payments (U-4). |
| S-4 | Row and bill amounts other than T7 / T4 + T5 / T11 / LEA 4471 differ by a few rupees (T9 Rs 2,877 vs 2,880, token Rs 1,253 vs 1,190, T2 Rs 4,292 vs 4,280 …); token numbers 1, 2, 3 for 50, 61, 57 | The menu's prices; the hub numbers the day's tokens from 1. |
| S-5 | T4 + T5's "part paid" is the first of two item splits paid and closed | The way the hub has a part-paid bill with the Part paid chip (DB-13 `partly_paid`); see A-1, A-2. |
| S-6 | Idle method buttons "—" | No bill picked → no amount (D-4). |
| S-7 | Urdu frames: names and items stay English | Owner data (CHANGES §7). |
| S-8 | Inbox count (5 – 6) | The hub's real alerts for the person (kitchen-ready notices, request answers). |
| S-9 | "by Bilal", "Table 7 · Bilal" names | UI gap U-1 (no 05 row gives the waiter / customer name). |

UI gaps (05 v1.0.43 DU rows / `docs/plans/05-desk-ui-spec-draft.md`): U-1 waiter / customer name · U-2 seating name ·
U-3 "all ready" · U-4 bills of a shift · U-5 answering device · U-6 reopen / return approver facts · U-7 payment time ·
U-8 reference text.

## App / hub issues found on the real api (A-n)

| # | What the build does | Frames | Where |
|---|---|---|---|
| A-1 | "Already paid Rs 0" on a part-paid row: the rail prints `open_paid_minor` (the open splits' payments), which is 0 once the paid split is closed; frame Rs 1,462 (`paid_minor`) | DeskHome, DeskBill, every rail with T4 | `features/desk/Rail.tsx` (`bill.paid_part`) |
| A-2 | A payment on an unsplit open bill shows neither "Part paid" nor "Already paid" on the row / head: both read `partly_paid` (= bill state `partly_paid`, set only once a split closed) | MixedPay, FixCardCode | Rail.tsx, BillCol head |
| A-3 | Bill lines one row per unit ("1× Naan" six times; frame "6× Naan"): the hub splits a piece line of n into n parts at Send (02b v1.0.20 STAB-5, every station is slot / batch); the desk does not group parts by `part_of`. Split by items lists units too | DeskBill and every bill; SplitItems | BillCol / Split |
| A-4 | Parking key drawn "PARKING LEA 4471 SEDAN" in the badge and "Car PARKING…" in the title (overflows the row); frame "LEA 4471", "Car LEA 4471 · Corolla" | every rail with LEA 4471, PaidToday (LEB 118) | hub `deskIdentifier` (open-bills.ts) gives the label; the desk draws it raw |
| A-5 | A merged seating is "T4" / "Table 4" (frame "T4+T5", "Table 4 + 5") | every rail with T4 + T5, DeskRush, DiscountWaiting | hub `deskIdentifier`: the primary table only |
| A-6 | "Check bill printed {t}" on every table asked by the tablet Bill (T11, T2 …): open-bills maps the seating's `bill_requested_at` to `check_printed_at` for a projected bill | DeskCardBusy, DeskBlocked | hub open-bills.ts (projected row) |
| A-7 | T2's row amount Rs 4,292 counts the line whose void waits; its bill total Rs 3,248 does not (line Rs 0) | DeskBlocked | hub open-bills vs bill view |
| A-8 | Danger banners draw blue (info): in the bundle a later `.tk-banner{background:var(--info-tint)}` rule wins over `.tk-banner--danger` | DeskOffline, DeskError, DeskTotalChanged, DeskPaidElsewhere, ManagerOffline | CSS order of the 02b-TK and desk layers |
| A-9 | `pay.total_changed` always says "(a void was approved)", also when an item was added | DeskTotalChanged | strings (example value inside the string) |
| A-10 | Paid elsewhere never shows: the hub's `BILL_NOT_OPEN` details are `{ bill_id, state }`, the desk wants `closed_by_name` / `closed_at` → generic "Not paid — nothing was taken" | DeskPaidElsewhere | DeskScreen `errText` / hub error details (no 05 row) |
| A-11 | The uploaded QR never draws (broken image): QrImage and the customer display show it from a `blob:` URL, but the hub's CSP `default-src 'self'` has no `img-src blob:` | DeskPayQR, DeskPayQRUrdu, CustomerDisplayQR | `apps/hub/src/lib/client-dist.ts` CSP ↔ `devices/QrImage.tsx`, CustomerDisplay `useQrImage` |
| A-12 | "Receipt didn't print — printer out of paper" when the real cause is no receipt printer on the route | DeskPrintFailed | the string has a fixed reason |
| A-13 | Offline, the context slot reads "No shift open" (the shift re-read fails and falls back) | DeskOffline | DeskRoute SH-3 |
| A-14 | A discount approved on the manager's phone draws no "Approved" chip, no move to the top and no "Imran approved…" toast: `live.ts` sets `approved: false` ("set by the desk from the 01d answer frame" is not wired) | DiscountApproved | data/live.ts / DeskScreen D-2 |
| A-15 | A reopened bill paid above its new total: row "−Rs 1,682", methods Rs 0, payments list — no "New total · already paid" banner nor Give back (the desk draws give back for returns only; the reopen facts, U-6, are never filled) | ReopenGiveBack | DeskScreen / flows-live |
| A-16 | A returned line is struck with "Rs 0" (frame: its price struck, Rs 1,450) | ReturnGiveBack(Urdu) | BillCol returned line |
| A-17 | `#/shift` and Manager tools set no shell context slot: the bar shows the device ("Main · Cashier kiosk"); frames "My shift · Shift since…", "Manager tools · Day 28 Nov · open" | every U3 frame | ShiftRoute / ManagerRoute |
| A-18 | Manager tools home draws no Requests card at a shared kiosk (requests-to-answer drops money requests on an `everyone` device, 05a §3.9 rule 3; the frame lists them with "Approve on your own phone") and no Activity log tile | ManagerHome(Urdu) | ManagerHome / 05a |
| A-19 | My shift / Manager tools / phone To verify still read `data/manager-hybrid.ts` FIXTURE defaults on this branch: unverified 0, To verify `[]`, money trail `[]`, day check all green, card settlement none, Z closer none. The real hub disagrees (e.g. CloseBusinessDay refused DAY_CLOSE_BLOCKED `card_settlement_missing` while the checklist was green) | ShiftClose…, MoneyTrail, ToVerify, DayClose*, PhoneToVerify, ClosedDays | the manager / devices lanes are removing these (not touched here) |
| A-20 | A phone search does not list today's paid key with the same phone (DU-3 "and today's paid bills") | DeskSearchPhone | DeskScreen search (bills-today not asked) |
| A-21 | The requester's own 01d request card ("T7 Discount from Sana", urgent) pops over the desk's pay column on the kiosk | DiscountWaiting | shell alert cards on the cashier kiosk |
| A-22 | The approver's phone pages sit inside the 02b-TK phone shell (Inbox header, Live, bottom tabs); the oldest request is the expanded card | PhoneApprove, PhoneApprovePin, PhoneVariance, PhoneToVerify | 02b-TK phone shell as built / PhoneApprovals order |

## Per frame

### U1 — desk core (DU-1 – DU-14), kiosk 1920 × 1080

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-9, with their reason |
|---|---|---|---|
| Main | 13.28 / 7.86 | Close | Same state as the frame (T7 cash, gave Rs 10,000, change Rs 3,376 — the figures match). A-1, A-3, A-4, A-5; U-1 ("by Bilal", names on the rows). |
| DeskHome | 9.22 / 4.79 | Close | All eight frame rows drawn from real bills in the frame order and ages; Family 2 (discount waiting) below the fold as in the frame. A-1, A-4, A-5; tokens 1 / 2 (the hub numbers) for 50 / 61; T9 and the token amounts are the closest the menu allows; U-1, U-3 (no Ready chip on T11). |
| DeskEmpty | 6.23 / 2.32 | Close | S-3 / S-6 only. |
| DeskBill | 11.17 / 7 | Close | Totals match the frame (Rs 5,710 → cash Rs 6,624 / card · QR Rs 5,996, tax 16 % / 5 %). A-3, U-1. |
| DeskPayCash | 13.28 / 7.86 | Close | As Main. |
| DeskPayCashShort | 12.38 / 7.46 | Close | As Main. |
| DeskPaid | 11.19 / 7.21 | Close | Paid · Rs 6,624 · Cash, change Rs 3,376 as the frame. Bill no. S000002 (no invoice prefix configured: owner data; frame AC1-S000419); PRA invoice "sending…" (no PRA adapter on the hub, GAPS G-15); "Receipt printing on Counter 1". |
| DeskPrintFailed | 11.34 / 8.2 | Close | No receipt printer on the bill route: the real "didn't print" state. A-12. As DeskPaid otherwise. |
| DeskPayCard | 12.77 / 7.88 | Close | Card Rs 5,996, code 48K291 as the frame. The lane timer is the real elapsed time (0:00; frame 0:42). |
| DeskCardBadCode | 12.86 / 7.89 | Close | As DeskPayCard with the 5-character refusal. |
| DeskCardBusy | 11.23 / 6.74 | Close | T9 sent to the machine, then T11: "Card machine is with T9". T11 lines are real (A-3); timer 0:00. |
| DeskBlocked | 14.05 / 10.58 | Close | T2 with a real void waiting (Seekh Kabab ×6, as the frame): "Can't close yet: 1 void is waiting for a manager", Paid off. A-7. |
| DeskTotalChanged | 14.81 / 12.18 | Different | Real BILL_DUE_CHANGED: a waiter adds a Lassi to T7 while the payment is on its way; the desk re-reads (Rs 6,914). A-8, A-9. The frame keeps the old totals under the banner; the build shows the re-read ones. |
| DeskRush | 19.9 / 16.17 | Different | 25 real rows waiting → the dense rail; T4 + T5 is "T4" (A-5) and part paid by an item split, so the pay column shows its two persons (S-5). The rush rows were asked 1 – 2 min before 2:04 (frame 10 – 22 min); no shell Rush chip (the kitchen rush is not on). |
| DeskSearch | 10.1 / 6.45 | Close | "7" typed with T7 open; the frame's third hit (token 57) has no counterpart (tokens 1 – 2). |
| DeskSearchPhone | 7.62 / 2.74 | Close | 8812 finds the real takeaway with phone 0300 123 8812 (•••• 8812). A-20 (the paid key with the same phone is not listed). |
| DeskOffline | 15.74 / 15.24 | Different | The hub link really dropped (sockets closed, browser offline): "Hub offline — no money can be taken. Bills show as of 2:04 PM", money actions off. A-8, A-13. |
| DeskError | 12.06 / 9.56 | Close | T7 open, Rs 10,000 typed; then the hub answers 500 to open-bills and to the payment (injected at the browser): "Bills didn't load · as of 2:04 PM" + "Not paid — nothing was taken". A-8. |
| DeskPayQR | 13.51 / 8.35 | Different | Easypaisa picked, TID typed, the customer-screen panel as the frame. A-11 (the uploaded QR image does not draw). |
| DeskServiceCharge | 13.07 / 9.53 | Close | Real SetServiceCharge (5 %, Rs 286; totals Rs 6,955 / 6,295). Toast as built. |
| DeskScanOpened | 11.17 / 7.08 | Close | A real scan code of T7 (`POSB:S` + the seating id's last 8, DB-14) opens it. |
| DeskCashDrop | 8.92 / 9.39 | Close | The real DB-9 prompt (drop limit Rs 1 for this frame). |
| DeskCashConfirm | 9.75 / 7.1 | Close | Rs 66,240 typed: the hub's TENDER_CONFIRM_REQUIRED dialog. |
| DeskDrawerOther | 8.96 / 9.65 | Close | Zain's open drawer shift holds Counter 1, Sana's shift has no drawer: "This drawer is in Zain's shift", cash off (frame names Ali). |
| DeskPaidElsewhere | 14.34 / 10.9 | Different | The waiter's tablet takes T7 by card while Sana's payment is on its way; the hub refuses (BILL_NOT_OPEN). A-10, A-8. |
| CardDeclinedCheck | 9.42 / 6.28 | Close | As DeskPayCard with the "declined?" check. |
| DeskNoShift | 8.77 / 10.23 | Close | Sana has no shift: the real banner and the open-shift pad. S-3. |
| DeskUrdu | 13.84 / 12.07 | Close | As Main; S-7. |
| DeskRushUrdu | 19.21 / 17.39 | Different | As DeskRush; S-7. |
| DeskCardUrdu | 12.62 / 10.24 | Close | As DeskPayCard; S-7. |
| DeskPayQRUrdu | 15.41 / 13.89 | Different | As DeskPayQR; S-7. |

### U2 — desk flows (DU-4, DU-15 – DU-19), kiosk 1920 × 1080

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-9, with their reason |
|---|---|---|---|
| SplitSheet | 6.45 / 6.09 | Close | Equal split by 3 on the real T7. |
| SplitItems | 20.76 / 19.5 | Different | One row per unit (A-3: 6 Naan, 2 Raita, 4 Soft drink rows), so the frame's per-line picks become per-unit picks. |
| SplitPay | 16.71 / 13.22 | Close | Person 1 paid in cash for real (AddPayment + CloseSplit), person 2 by card with a code typed; the hub's thirds. |
| DiscountSheet | 6.67 / 6.13 | Close | 10 % Regular customer on T7: Rs 571 off, new total Rs 5,961 — the frame's figures. |
| DiscountWaiting | 14.95 / 12.59 | Different | Real ApplyDiscount → 01d request. The desk opens the next bill (T4, A-5) with its toast; the shell's own 01d request card on the kiosk ("T7 Discount from Sana") lies over the pay column (A-21). |
| DiscountApproved | 14.01 / 10.87 | Different | Imran approves on his phone with his PIN (real AnswerRequest): T7 Rs 5,961 with the discount line. A-14. |
| PaidToday | 10.74 / 7.62 | Close | Seven real paid bills (Sana, 1:46 – 2:04 PM; T7 on top). Invoice numbers S00000n (no prefix), "Paid today 7" (frame 132), A-4 on LEB 118. |
| PaidTodaySearch | 8.44 / 6.08 | Close | T7's real invoice digits (008) → 1 found. |
| ReopenSheet | 7.22 / 6.78 | Close | Reopen sheet on the paid T7, reason and note, sent (waits for a manager). |
| ReopenGiveBack | 21.24 / 19.59 | Different | T7 really reopened (Sana asked, Imran approved) and its Paye taken off: total Rs 4,942, paid Rs 6,624; it is under To pay (no longer paid). A-15. |
| ReturnItemSheet | 13.75 / 12.94 | Close | Return sheet on the paid T7, Paye picked, reason, asked. |
| ReturnGiveBack | 12.64 / 9.52 | Close | Real ReturnFromInvoice of the Paye approved by Imran: "Give back Rs 1,682" (the frame's figure), credit note C000001. A-16, U-6. |
| MixedPay | 14.71 / 9.92 | Close | Sana took Rs 3,000 by card (48K291) and Rs 1,000 cash a moment before: "Undo · 1:58 left", due Rs 2,310 / Rs 2,091 — the frame's figures. U-7, U-8, A-2. |
| FixCardCode | 10.17 / 8.83 | Close | As MixedPay, Fix code open and a code typed. |
| PettySheet | 6.8 / 6.4 | Close | Rs 400 to "Ice factory boy". |
| PettyWaiting | 6.73 / 6.46 | Close | Rs 6,500 over the Rs 5,000 limit: really waits for a manager. |
| PettyAdvance | 8.34 / 7.53 | Close | The receivers are the hub's people (owner data). |
| AdvanceSettle | 6.73 / 5.56 | Close | A real Rs 2,000 advance to Bilal (approved by Imran) settled with Rs 300 returned. |
| DrawerOpen | 8.05 / 6.51 | Close | Open drawer dialog with a reason. |
| CashDropSheet | 7.45 / 7.96 | Close | Real drop prompt → Cash drop sheet with the bag number. |
| SplitUrdu | 16.78 / 15.4 | Different | As SplitPay; S-7. |
| DiscountUrdu | 8.71 / 8.46 | Close | As DiscountSheet; S-7. |
| ReturnGiveBackUrdu | 12.23 / 10 | Close | As ReturnGiveBack; S-7. |

### U3 — My shift and Manager tools (DU-20 – DU-24), kiosk 1920 × 1080

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-9, with their reason |
|---|---|---|---|
| ShiftClose | 8.15 / 1.21 | Close | Sana's real drawer shift counted with the frame's notes (Rs 54,500); card Rs 4,809, petty Rs 400, advance Rs 1,000 real. A-17, A-19 ("0 to verify"). |
| ShiftCloseConfirm | 5.62 / 2.34 | Close | As ShiftClose, the confirm dialog. |
| ShiftCloseResult | 9.22 / 3.28 | Close | Real CountShift: the hub's expected cash and difference (not the frame's figures). |
| ShiftHandover | 23.21 / 20.11 | Different | The receivers are the hub's 8 people (frame 3), which pushes the count down. A-17, A-19. |
| ManagerHome | 6.69 / 3.06 | Close | Imran (manager) at Counter 1; KPIs of the real day, "Day 28 Nov". A-17, A-18; "No shift open" is gone (Imran's shift open). |
| ManagerOffline | 12.34 / 11.1 | Different | Real link drop (as DeskOffline). A-8, A-17. |
| TodaySoFar | 7.75 / 3.06 | Close | The real day so far. |
| ClosedDays | 5.13 / 1.57 | Close | A real closed day (the lunch paid, shifts counted, card machines settled, Imran closes 28 Nov, the next day opens): one Z row (frame: a list). Closed by "—" (hybrid FIXTURE), print state "…". |
| MoneyTrail | 6.7 / 2.78 | Different | Empty: the hybrid money trail is a FIXTURE `[]` (A-19, G-4). |
| ToVerify | 6.59 / 3.15 | Different | Empty: the hybrid to-verify is a FIXTURE `[]` although the Easypaisa payment waits (A-19). |
| DayCloseChecklist | 18.7 / 16.56 | Different | Every row green: the hybrid day check is FIXTURE (A-19) while the real hub still has open bills, shifts and unsettled machines. |
| DayCloseReady | 8.66 / 7.91 | Close | All paid, shifts counted, both machines settled for real; CLOSE typed. "No shift open" banner (Imran has no shift here). A-17. |
| DayCloseDone | 4.9 / 2.08 | Close | The real CloseBusinessDay: "Day 28 Nov closed", Z-0001; the shell then shows "Day not started" + "No shift open" (frame: none). |
| ShiftCloseUrdu | 5.97 / 4.44 | Close | As ShiftClose; S-7. |
| ManagerHomeUrdu | 6.41 / 4.06 | Close | As ManagerHome; S-7. |
| DayCloseUrdu | 18.87 / 17.73 | Different | As DayCloseChecklist (A-19); S-7. |

### U4 — other devices (DU-25, DU-26; 05a CD-2, CD-3): tablet 1280 × 800, phone 390 × 844, display 1920 × 1080 (whole frame only)

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-9, with their reason |
|---|---|---|---|
| TabletDesk | 14.8 | Close | Counter tablet 1280 × 800: rail + bill + pay bar. A-3, A-4, A-5; the tablet shell bar (02b-TK as built). |
| TabletPayAtTable | 15.69 | Close | Pay at the table, cash, Rs 10,000 typed. |
| PhoneApprove | 29.2 | Different | Imran's own listed phone, real requests: Sana's 10 % on T7, then Zain's shift Rs 550 short. A-22 (phone shell around the cards); the first card expanded is the cash difference (frame: the discount); no before → after / % / "discounts today" (DB-7 / G-4 not on the row). |
| PhoneApprovePin | 24.85 | Different | As PhoneApprove with the PIN pad, 2 digits. |
| PhoneVariance | 29.71 | Different | The discount approved with Imran's PIN for real; the cash difference left. No counted / should be / reason (G-4). A-22. |
| PhoneToVerify | 28.32 | Different | Three real wallet payments by Sana wait, but the phone reads the hybrid FIXTURE `[]` (A-19). A-22. |
| PhoneApproveUrdu | 28.76 | Different | As PhoneApprove; S-7. |
| CustomerDisplayQR | 58.91 | Different | The real channel: Sana picks QR / wallet on T7 at Counter 1 and the display beside it shows Easypaisa Rs 5,996. A-11 (image broken); the bill lines are not sent to the display (G-18, open question 10), so the 02b-TK display layout stays. |
| CustomerDisplayThanks | 56.27 | Different | After Sana takes the QR payment for real: the thank-you screen (layout as CustomerDisplayQR). |

## Not shot

| Frame | Reason |
|---|---|
| DeskNoDay | Needs a day not yet started at the desk; DayCloseDone shows the shell's real "Day not started" banner after a close, but the desk-side frame (pay off) is covered by `desk-screen.test.tsx`. |
| RiderSettle | Not in the pilot (DU-30, R2-13 LATER). |
| HostileReview | A review sheet, not a screen (DU-30). |
