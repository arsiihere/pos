# 05-DESK build shots — PHASE 2, on the real api with real bills (lane E re-shoot)

Every desk frame (U1 desk core, U2 flows, U3 My shift / Manager tools, U4 tablet / phone / customer display) drawn by
the running client of `lane-05/desk-p2e` (lane-05/desk-ui @ 5f1c92f6 + lane D's build-shots, then lane E's app fixes
for A-1 – A-23 below; `data/live.ts`, `data/flows-live.ts`, `data/manager-live.ts`, `data/devices-live.ts`; no fixture
in the app) on a **demo hub of its own per frame** (`apps/client/e2e/shots/demo-setup.ts` `startDemo({ desk })`). The
frame's bills are **seeded through the hub's real commands** over HTTP (`apps/client/e2e/desk-shots/desk-scene.ts`, each
person on a paired device of their own): OpenTable / MergeTables / SubmitOrder, the tablet Bill (RequestBill), PrintCheckBill,
takeaway and parking keys sent "pay later" and made ready at the Pass, SetSplits + AddPayment + CloseSplit, VoidItems /
ApplyDiscount / ReopenBill / ReturnFromInvoice / RecordPettyCash raised by a person whose role asks a manager and answered
by the manager Imran on **his own listed phone with his PIN** (AnswerRequest), CountShift, RecordCardSettlement,
CloseBusinessDay. The hub clock follows the frames' story (shift 12:51, asks 1:50 – 2:03, shot at 2:04 PM on Saturday
28 Nov 2026). Then the frame's person signs in on the frame's device at the frame's size and the frame's steps are typed
and clicked in the real UI.

Only three frames inject a fault at the browser instead of the hub: DeskOffline / ManagerOffline (hub sockets closed,
browser offline — `routeWebSocket`, `setOffline`), DeskError (the hub's answer to open-bills and to the payment replaced
by a 500). DeskTotalChanged and DeskPaidElsewhere hold the desk's AddPayment while another device changes or pays T7
through the hub, then let it go: the refusal is the hub's own.

Run (this report: every frame re-shot on the merged tree after the last app commit):

```bash
pnpm --filter @pos/client build
cd apps/client && TZ=Asia/Karachi POS_DESK_HANDOFF=<checkout of docs/design/handoff/05-desk> npx playwright test -c playwright.desk-shots.config.ts --trace off
```

(`POS_DESK_FRAMES=DeskHome,MixedPay …` shoots only those frames and merges them into the results files.)

`<Frame>.png` is compared with `design/screens/<Frame>.png` (Main ↔ DeskPayCash). **Diff** = pixels whose largest
colour channel differs by more than 24 of 255: whole frame / desk body under the shell bar aligned (build y 80 ↔ frame
y 76, 1000 px tall; kiosk frames only). Figures: `results-en.json`, `results-ur.json` (U1), `results-u2-*.json`,
`results-u3-*.json`, `results-u4-*.json`. **Verdict**: *Close* = the frame's state is drawn and every difference is
listed with its reason; *Different* = a piece of the frame's state is missing or drawn otherwise because of a hub /
contract issue (A-n, hub follow-up below), owner / demo data, or a missing row (U-n, G-n). Result: **79 frames shot —
63 Close, 16 Different, 0 failed**; DeskNoDay, RiderSettle and HostileReview are not shot (below).
Highest whole-frame diffs: CustomerDisplayQR 61.22, CustomerDisplayThanks 56.34, PhoneToVerify 40.11, PhoneVariance 29.71, PhoneApprove 28.63, PhoneApproveUrdu 26.73. Highest body diffs: ShiftHandover 20.09, SplitItems 18.73, DeskRushUrdu 17.37, DeskRush 15.93.

## QA round 2 fixes (lane `lane-05/desk-qa2-fix`, 05 v1.0.48 QB-1 – QB-19, 01d v1.3.16 DN-9)

Every frame re-shot on the QA2 build (all 79 passed; the diff column above is this run). Most frames moved by under
0.1 point, from two text changes (checked against the previous DeskBill): the footer now reads the hub's own PRA status
(QB-9 / R2-11, R2-21; the demo hub has no PRA adapter, so "PRA invoice: Not needed" replaces the old hard-coded "PRA
connected · invoice number prints on the receipt"), and the header names the drawer ("Shift since 12:51 PM · Counter 1
drawer", was "· drawer", R2-28). Three moved more, all intended:

- **DeskTotalChanged** (13.61 → 15.17): the QB-14 / R2-27 banner "The total changed after the check bill was printed"
  with **Print the new check bill** over the lines.
- **DeskServiceCharge** (15.42 → 16.96): the same QB-14 banner (the service charge changed the total after the check
  bill) and the service-charge line's **Remove** chip (QB-10 / R2-13: add and remove each write a money-trail row).
- **DeskCashConfirm** (9.97 → 10.78): R2-10 "Is that right?" now also shows inline on the pay panel as soon as the
  change passes the biggest note, not only after **Paid**.

No hub or kitchen golden was regenerated: the PAID - PACK bar (QB-13), the "Reference" label and the ticket word wrap
(QB-19) are new tests in `apps/hub/test/print/kitchen-wrap.test.ts` and `packages/domain/src/billing/docs.test.ts`;
the DUPLICATE number (QB-17) is pinned in `print-docs.int.test.ts` (the first reprint is now #1).

## Round 2 (lane `lane-05/desk-ui-2`, 05 v1.0.45 DU-35 – DU-40, on module-02b-tk @ def856d3 with 05 v1.0.44)

The 16 Different frames were re-shot on the round-2 build (`POS_DESK_FRAMES=…`); the other 63 are unchanged. Fixed
in them: A-5 (DeskRush: "T4 + T5" its own row, DB-40), A-10 (DeskPaidElsewhere: "Ali paid this at … on Counter 2",
DB-39 — the frame's text has no device, intended), A-11 (DeskPayQR, CustomerDisplayQR: the QR image draws, DB-38),
A-16 (ReturnGiveBack: the returned line at its invoiced price with "1 returned", DB-42), U-6 (ReturnGiveBack: why and
who approved, from this desk's own ask and the 01d answer, DU-39 — the shot now asks the return at the desk), G-4
trail (MoneyTrail: rows, DU-40). Still **Different**, with the reason on each row: the phone shell (A-22) and the alert
row's missing fields (DU-38 list), the customer display layout (G-18, the owner decides), ShiftHandover (owner data).
Round-2 shot changes: `desk-shots.spec.ts` DeskRush opens "T4 + T5"; `desk-shots-u2.spec.ts` ReturnGiveBack asks the
return at the desk (`returnByDesk`); `desk-shots-u3.spec.ts` MoneyTrail approves the lunch's waiting discount and void
and signs Imran in on a Counter 1 kiosk listed for him (`listedKioskOf`, `desk-run.ts`) — `view-audit-log` is
listed-only (05a §3.3a). Result: **79 frames shot — 63 Close, 16 Different, 0 failed.**

## QA round 1 fixes (lane `lane-05/desk-qa1-fix`, 05 v1.0.47, 01d v1.3.15)

Every frame re-shot on the QA1 build (all 79; the diff column above is this run). What changed on screen: every
method's total is whole rupees (R-Q1: e.g. T7 card / wallet Rs 5,996, never paisa); the Paid tab reads "Paid · my
shift" (F14); the rail also lists the cashier's own waiting requests with Take back (F23) — the Paid-today shots now
open T7 by its id; the dine-in panel keeps a waiting void on the total (F21); the money trail labels its reasons and
names the bill and device (F16 – F18); the phone's result toasts name the answerer (F32); "Cash difference" and
"Starting cash" replace "variance" / "float" (F45). Result: **79 frames shot — 63 Close, 16 Different, 0 failed**
(the verdicts and reasons below are unchanged; the figures moved with the rounding and the wording).

## Fix 3 (lane `lane-05/desk-fix3`, 05 v1.0.46 DB-43 – DB-46, DU-41 – DU-44; 01d v1.3.14 DN-7)

Re-shot: ReturnGiveBack, ReturnGiveBackUrdu, MoneyTrail, PhoneApprove, PhoneApprovePin, PhoneApproveUrdu, PhoneVariance
(the rest unchanged). R2-1 – R2-4 below are **fixed** (rows above). The phone's discount card draws before → after,
the % and the requester's discounts today; the cash-difference card counted / should be / the reason / the note (the
shot's Zain explains with ExplainDifference, as My shift sends it). Still **Different** for the phone shell (A-22), the
customer display layout (G-18) and owner data. Result: **79 frames shot — 63 Close, 16 Different, 0 failed.**

Round-2 follow-ups (fixed in fix 3): **R2-1** the Money trail's Reason column shows the hub's reason code
("regular_customer") — it needs the settings / 01d reason label; **R2-2** a discount trail row has no bill ("—": the
audit entry of ApplyDiscount names no identifier); **R2-3** the "1 returned" chip on a struck line is struck too
(cosmetic); **R2-4** the approver's device on the give-back (UI gap U-5: my-requests has no answer device).

## Demo hub (desk mode of `demo-setup.ts`, additive: the 02b-TK shots keep their config)

- Day **28 Nov 2026**, opened 12:50 PKT; `day_min_gap_hours` 1 (the frames close the day at 2:04).
- Tables **T1 – T15** and **Family 2** (floor "Ground").
- Payment modes with their tax rates (05 v1.0.41 DB-1 / DB-2): Cash 16 %, Card 5 %, **Easypaisa** (static QR, the
  frame's QR uploaded as its PNG image), **JazzCash** (static QR, no image); tax profile `tc-food` cash 16 % / digital
  5 %, rounding to Rs 1; two card machines (DB-5); 5 % dine-in service charge (DB-6).
- The frames' T7 items at the frames' prices (Chicken Karahi · Full 2,200, Seekh Kabab ×6 900, Naan 60, Paye 1,450, Soft
  drink 140, Raita 120: Rs 5,710 → Rs 6,624 / 5,996).
- The frames' people: Sana, Zain, Bilal (role "Cashier": every permission, but void / discount / return / reopen ask a
  manager; no skip-blind-count) and the manager **Imran** (PIN 1234; his demo role has no `view-audit-log`).

## Differences shared by every frame (intended)

| # | Difference | Reason |
|---|---|---|
| S-1 | Top bar 80 px with the 02b-TK tab pills, glyphs, "Customer screen"; frames 76 px with grouped tabs | "Shell = 02b-TK as built" (CHANGES §1). The 4 px moves everything under it; the body figure removes it. |
| S-2 | No requests shield with a count | Sana is not an approver (her role asks a manager); the shield is for approvers (01d). |
| S-3 | Strip "Card · my shift / Bills · my shift / Still to pay" are the real shift (e.g. Rs 0 · 0 · Rs 28,652); frames Rs 48,200 · 132 · Rs 41,950 | Sample figures in the frames. Bills · my shift counts payments (U-4). |
| S-4 | Row and bill amounts other than T7 / T4 + T5 / T11 / LEA 4471 differ by a few rupees (T9 Rs 2,877 vs 2,880, token Rs 1,253 vs 1,190, T2 Rs 4,292 vs 4,280 …); token numbers 1, 2 for 50, 61 | The menu's prices; the hub numbers the day's tokens from 1. |
| S-5 | T4 + T5's "part paid" is the first of two item splits paid and closed | The way the hub has a part-paid bill; the row now reads its `paid_minor` (A-1). |
| S-6 | Idle method buttons "—" | No bill picked → no amount (D-4). |
| S-7 | Urdu frames: names and items stay English | Owner data (CHANGES §7). |
| S-8 | Inbox count (5 – 6) | The hub's real alerts for the person (kitchen-ready notices, request answers). |
| S-9 | "by Bilal", "Table 7 · Bilal" names | UI gap U-1 (no 05 row gives the waiter / customer name). |
| S-10 | DeskTotalChanged text | `pay.total_changed` carries the frame's example reason "(a void was approved)"; the desk says the hub's figure in the neutral `errors.BILL_DUE_CHANGED` (en + ur) instead (DU-32). String issue for the hand-off table: a neutral `pay.total_changed` without a reason. |
| S-11 | DiscountApproved toast "Imran approved …" | `disc.approved` has the frame's example approver in the string; the answerer's name (my-requests `answerer_name`) has no slot. String issue: a `{by}` slot. |

UI gaps (05 v1.0.43 DU rows / `docs/plans/05-desk-ui-spec-draft.md`): U-1 waiter / customer name · U-2 seating name ·
U-3 "all ready" · U-4 bills of a shift · U-5 answering device · U-6 reopen / return approver facts · U-7 payment time ·
U-8 reference text.

## App / hub issues (A-n) — what lane E did

Spec rows added first (05 v1.0.43, "owner 2026-11-29 DESK-UI"): **DU-32** the desk on the hub's shapes (part paid, plate,
part lines, check printed, total changed, receipt print state), **DU-33** alert cards over the kiosk desk, **DU-34** a
split bill pays the open split's due per mode.

| # | Finding | Status |
|---|---|---|
| A-1 | "Already paid Rs 0" on a part-paid row (`open_paid_minor`) | **Fixed** — the row prints `paid_minor` (Rail.tsx). |
| A-2 | No Part paid chip when an unsplit open bill has payments | **Fixed** — `partPaid` = `partly_paid` or `paid_minor` > 0 (row); head chip when the open split has payments (DU-32). |
| A-3 | Bill lines one row per unit (STAB-5 parts); Split by items per unit | **Fixed** — bill column, Split by items and the Return sheet group by `part_of` (billing/parts.ts `groupBillLines`); plans / asks name the parts, one unit each. |
| A-4 | Parking key drawn "PARKING LEA 4471 SEDAN" | **Fixed** — the plate from the hub's label (`shownId` / `plateOf`) on the rail, bill head, toasts, card-busy text, Paid today, Today so far, Close the day, To verify, phone To verify. |
| A-5 | A merged seating is "T4" / "Table 4" | **Hub follow-up** (below). |
| A-6 | "Check bill printed" on every asked table | **Fixed** — only with a check-bill job in `prints[]` that is not failed / cancelled (DU-32). On this hub the tablet Bill prints a real check bill (02a `BillRequested` fold) when the seating has a bill row, so T11 rightly says printed. |
| A-7 | T2 row amount counts the line whose void waits; its bill does not | **Hub follow-up**. |
| A-8 | Danger banners blue | **Fixed** — `.tk-banner.tk-banner--danger` in staff-05-desk.css outranks the 02b-TK `.tk-banner`; a test pins the weight. |
| A-9 | "(a void was approved)" said for every total change | **Fixed** — the neutral `errors.BILL_DUE_CHANGED` with the hub's figure (DU-32); the frame string is a string issue (S-10). |
| A-10 | Paid elsewhere never shows (no `closed_by_name` / `closed_at` in `BILL_NOT_OPEN`) | **Hub follow-up**. |
| A-11 | Uploaded QR never draws (`blob:` blocked by the hub CSP) | **Hub follow-up**. |
| A-12 | "printer out of paper" when the route has no printer | **Fixed** — no printer → "No bill printer is set up — show the screen to the customer"; a failed receipt job → "didn't print" with the hub's reason (DU-32). |
| A-13 | Offline context slot "No shift open" | **Fixed** — `shell-ctx.ts`: "No shift open" only on SHIFT_NOT_FOUND, else the last known line. |
| A-14 | Approved discount: no chip / move / toast | **Fixed** — the desk follows its own discount requests' 01d answers (my-requests) on live frames and every 5 s. |
| A-15 | Reopened bill paid above its new total: no banner / Give back | **Fixed** — the give-back follows the bill (`reopen_count` > 0, open) from To pay too. |
| A-16 | Returned / voided line struck with "Rs 0" (frame: its price) | **Hub follow-up** (DB-25 base 0; voided lines not listed). |
| A-17 | No context slot on `#/shift` and Manager tools | **Fixed** — the shell draws the slot on the desk lane's routes (`screens.ts` `fillsContext`). |
| A-18 | Manager home: no Requests card at a shared kiosk, no Activity log tile | **Hub / 05a follow-up + demo data** (below); not desk code. |
| A-19 | My shift / Manager / phone To verify read FIXTURE defaults | **Verified fixed** on this tree (manager-live / devices-live): ShiftClose "1 to verify", ToVerify, PhoneToVerify and the day check are real. |
| A-20 | Phone search does not list today's paid key | **Not reproducible** on this tree: DeskScreen already asks bills-today `q` (DB-11) and the shot lists it. |
| A-21 | Requester's own urgent card over the pay column | **Fixed** — on the kiosk desk the side stack stands over the rail's foot (DU-33). |
| A-22 | Approver's phone inside the 02b-TK phone shell; which card is expanded | **Not desk code** — the phone shell is 02b-TK's; the list is the hub's order (oldest first); today the discount is the expanded card as in the frame. Listed, not changed. |
| A-23 | *(new)* A split bill asked the whole open part at each method (Rs 6,624 for person 1), the hub refused, SplitPay never got past person 1 | **Fixed** — the open split's `dues_by_mode` while more than one split is open (DU-34). |

### Hub / contract follow-ups for the lead (not changed here)

| # | File | Reason |
|---|---|---|
| A-5 | `apps/hub/src/billing/queries/open-bills.ts` `deskIdentifier` (also used by bills-today.ts, bill-by-code.ts) | A merged seating is labelled by `primary_table_id` alone ("T4"); the frames say "T4+T5" / "Table 4 + 5". Needs the seating's tables (a 05 row: identifier of a merged seating). |
| A-7 | `apps/hub/src/billing/queries/open-bills.ts` (row `due_minor` / `open_total_minor`) vs `queries/bill.ts` | The rail row counts the line whose void waits (Rs 4,292); the bill view prices it Rs 0 (Rs 3,248). One rule for both (05 §6.2 vs §6.1). |
| A-10 | `apps/hub/src/billing/commands/payments.ts:93` and `commands/close-split.ts:150` (`BILL_NOT_OPEN` details) | Details are `{ bill_id, state }`; DU-12 / G-16 "Already paid by … at …" needs `closed_by_name`, `closed_at` (a 05 §9 details change). |
| A-11 | `apps/hub/src/lib/client-dist.ts:21` `CSP` | `default-src 'self'` blocks the `blob:` URL QrImage / the customer display make from the fetched QR asset; add `img-src 'self' blob:`. |
| A-16 | `apps/hub/src/billing/queries/bill.ts:767` (DB-25 `unreturned`), and the bill view's line list | A returned unit's base is 0 and a voided line is not listed, so the desk cannot strike the price the frames strike (Rs 1,450). Needs the struck lines' sold base (e.g. `returned_base_minor`, voided lines with a tag). |
| A-18 | 01d / 05a §3.9 rule 3 (requests-to-answer on an `everyone` device) and `apps/client/e2e/shots/demo-setup.ts` (lane D) | The hub drops money requests on a shared kiosk, so Manager home cannot list them with "Approve on your own phone"; Imran's demo role lacks `view-audit-log` (no Activity log tile, empty Money trail). |
| ClosedDays | the closed-days Z row (05 §6) | No closer / print state on the row ("—", "…"). |

## Per frame

### U1 — desk core (DU-1 – DU-14, DU-32), kiosk 1920 × 1080

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-11, with their reason |
|---|---|---|---|
| Main | 13.29 / 8.42 | Close | T7 cash, gave Rs 10,000, change Rs 3,376 (the frame's figures). Lines grouped ("6× Naan", A-3 fixed); T4 "Already paid Rs 1,462" (A-1 fixed); LEA 4471 badge / title (A-4 fixed). A-5 (T4 + T5 is "Table 4"); U-1 ("by Bilal" and row names). |
| DeskHome | 9.56 / 5.65 | Close | All eight frame rows from real bills, frame order and ages; Family 2 below the fold as in the frame. A-5; tokens 1 / 2 (hub numbers) for 50 / 61; T9 and token amounts the closest the menu allows; U-1, U-3 (no Ready chip on T11). |
| DeskEmpty | 6.63 / 2.81 | Close | S-3 / S-6 only. |
| DeskBill | 11.06 / 7.42 | Close | Totals as the frame (Rs 5,710 → cash Rs 6,624 / card · QR Rs 5,996, tax 16 % / 5 %); six grouped lines, 15 items (A-3 fixed). U-1. |
| DeskPayCash | 13.29 / 8.42 | Close | As Main. |
| DeskPayCashShort | 12.43 / 7.96 | Close | As Main. |
| DeskPaid | 10.92 / 7.25 | Close | Paid · Rs 6,624 · Cash, change Rs 3,376. Bill no. S000002 (no invoice prefix: owner data; frame AC1-S000419); PRA "sending…" (no PRA adapter, GAPS G-15); "Receipt printing on Counter 1". |
| DeskPrintFailed | 11.21 / 9.09 | Close | No receipt printer on the bill route: now "No bill printer is set up — show the screen to the customer" + Print on… (A-12 fixed, DU-32). The frame's "printer out of paper" is drawn only when the hub reports a failed receipt job with `paper_out` (unit-tested; this scene has no printer, so no Check bill printed either). |
| DeskPayCard | 15.24 / 11.91 | Close | Card Rs 5,996, code 48K291. Lane timer is the real elapsed time (0:00; frame 0:42). |
| DeskCardBadCode | 13.47 / 10 | Close | As DeskPayCard with the 5-character refusal. |
| DeskCardBusy | 11.51 / 7.56 | Close | T9 on the machine, then T11: "Card machine is with T9 · 0:00". T11 shows "Check bill printed 1:58 PM": the tablet Bill printed a real check bill (02a BillRequested fold → a check job in `prints[]`), so A-6's rule (DU-32) keeps it. |
| DeskBlocked | 15 / 11.1 | Close | T2 with a real void waiting: "Can't close yet: 1 void is waiting for a manager", Paid off. A-7 (row Rs 4,292 vs bill Rs 3,248). |
| DeskTotalChanged | 13.61 / 11.21 | Close | Real BILL_DUE_CHANGED (a Lassi added while the payment is on its way); red banner (A-8 fixed) "Bill changed — now Rs 6,914. Nothing was taken; check the amount and take it again" (A-9 fixed, DU-32; frame string "(a void was approved)" not used: string issue S-10). The build shows the re-read totals under the banner (frame: the old ones). |
| DeskRush | 20.58 / 17.76 | Different | 25 real rows → dense rail. A-5 fixed (round 2, DB-40 / DU-36): the merged seating is the hub's "T4 + T5", its own row with its two persons; rush rows asked 1 – 2 min before 2:04 (frame 10 – 22 min); no shell Rush chip (the kitchen rush is not on). |
| DeskSearch | 10.05 / 6.56 | Close | "7" typed with T7 open; the frame's third hit (token 57) has no counterpart (tokens 1 – 2). |
| DeskSearchPhone | 8.04 / 3.57 | Close | 8812 finds the open takeaway (•••• 8812) **and** the key paid at 1:30 under "Paid today" (A-20: already listed on this tree — not reproducible). The paid row says "open 34 min" (a paid row has no asked time; no 05 row for its age line). |
| DeskOffline | 9.89 / 9.51 | Close | Real link drop: red banner (A-8 fixed), "as of 2:04 PM", money actions off; the bar keeps "Cash desk · Shift since 12:51 PM · drawer" (A-13 fixed). |
| DeskError | 10.67 / 7.9 | Close | T7 open, Rs 10,000 typed; the hub answers 500 to open-bills and the payment (browser-injected): red banner (A-8 fixed) "Bills didn't load · as of 2:04 PM" + "Not paid — nothing was taken". |
| DeskPayQR | 13.6 / 8.91 | Different | Easypaisa picked, TID typed, the customer-screen panel as the frame. A-11 fixed (round 2, DB-38): the uploaded QR image draws; the rest of the difference is the real rail and amounts. |
| DeskServiceCharge | 15.42 / 12.72 | Close | Real SetServiceCharge (5 %, Rs 286; Rs 6,955 / 6,295). |
| DeskScanOpened | 11.06 / 7.51 | Close | A real T7 scan code (`POSB:S` + last 8 of the seating id, DB-14) opens it. |
| DeskCashDrop | 9.58 / 8.08 | Close | The real DB-9 prompt (drop limit Rs 1 for this frame). |
| DeskCashConfirm | 9.97 / 7.56 | Close | Rs 66,240 typed: the hub's TENDER_CONFIRM_REQUIRED dialog. |
| DeskDrawerOther | 9.62 / 8.35 | Close | Zain's drawer shift holds Counter 1: "This drawer is in Zain's shift", cash off (frame names Ali). |
| DeskPaidElsewhere | 13.31 / 10.92 | Different | The waiter's tablet takes T7 by card while Sana's payment is on its way; the hub refuses BILL_NOT_OPEN; red banner. A-10 fixed (round 2, DB-39 / DU-35): it reads "Ali paid this at 2:03 PM on Counter 2" — **intended text difference**: the frame says "Already paid by Ali at 2:05 — nothing was taken here" (no device); DB-39's text names the device, as the lead asked. |
| CardDeclinedCheck | 12.14 / 10.27 | Close | As DeskPayCard with the "declined?" check. |
| DeskNoShift | 9.27 / 8.84 | Close | Sana has no shift: the real banner and the open-shift pad. S-3. |
| DeskUrdu | 13.49 / 11.3 | Close | As Main; S-7. |
| DeskRushUrdu | 19.63 / 17.71 | Different | As DeskRush (A-5 fixed); S-7. |
| DeskCardUrdu | 15.11 / 12.51 | Close | As DeskPayCard; S-7. |
| DeskPayQRUrdu | 15.11 / 13.2 | Different | As DeskPayQR (A-11 fixed); S-7. |

### U2 — desk flows (DU-4, DU-15 – DU-19, DU-33, DU-34), kiosk 1920 × 1080

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-11, with their reason |
|---|---|---|---|
| SplitSheet | 8.31 / 5.1 | Close | Equal split by 3 on the real T7. |
| SplitItems | 20.46 / 19.56 | Close | By items on whole lines now (A-3 fixed): "Naan ×2" three times, "Soft drink ×2" twice — the frame's rows; the plan names the hub's part ids, one unit each. The frame's picks differ (the steps tap 1 / 2 / 3 in turn). |
| SplitPay | 14.89 / 10.4 | Close | Person 1 paid in cash for real (Rs 2,208: the open split's due, A-23 fixed — before, the desk asked the whole open part Rs 6,624 and the hub refused), person 2 by card Rs 1,998 with a code typed. The row's chips (Part paid, On card machine) crowd the "Already paid" line (cosmetic, row height). |
| DiscountSheet | 8 / 5.69 | Close | 10 % Regular customer on T7: Rs 571 off, new total Rs 5,961 — the frame's figures. |
| DiscountWaiting | 19.45 / 17.44 | Close | Real ApplyDiscount → 01d request; the desk opens the next bill (T4, A-5) with its toast. The shell's own urgent card "T7 Discount from Sana" now stands over the rail's foot, the pay column free (A-21 fixed, DU-33; frame: no card). |
| DiscountApproved | 12.49 / 7.87 | Close | Imran approves on his phone with his PIN (real AnswerRequest): T7 back on top with "Approved", Rs 5,961, head chip Approved (A-14 fixed: the desk reads its request's 01d answer). The toast has left by the shot (the step waits 6 s for the earlier toast); its text names "Imran" from the string, not the answerer (S-11). |
| PaidToday | 11.34 / 8.96 | Close | Seven real paid bills (Sana, 1:46 – 2:04 PM; T7 on top). Invoice numbers S00000n (no prefix), "Paid today 7" (frame 132); LEB 118 badge is the plate (A-4 fixed). |
| PaidTodaySearch | 8.26 / 6.02 | Close | T7's real invoice digits (008) → 1 found. |
| ReopenSheet | 8.14 / 8.1 | Close | Reopen sheet on the paid T7, reason and note, sent (waits for a manager). |
| ReopenGiveBack | 14.15 / 11.37 | Close | T7 really reopened (Sana asked, Imran approved), its Paye voided: opened from To pay (the hub lists it open), now "Reopened", "New total Rs 4,942 · already paid Rs 6,624", Give back Rs 1,682 in notes, Gave back · print (A-15 fixed). Differences: the voided Paye is not on the bill (the hub lists live lines only; frame strikes it), no credit note / approver facts (U-6), the row says Part paid with −Rs 1,682 under To pay (frame: Paid today with Reopened). |
| ReturnItemSheet | 7.29 / 8.83 | Close | Return sheet on the paid T7, lines grouped as the frame (A-3 fixed in the sheet too), Paye picked, reason, asked. |
| ReturnGiveBack | 12.48 / 9.03 | Different | Fix 3 (05 v1.0.46 DU-41, DU-42): the return asked at the desk and approved by Imran; the Paye struck at Rs 1,450 with its "1 returned" chip **not** struck (R2-3 fixed); "Approved by Imran · Imran phone · 2:04 PM" — the device from the hub (R2-4 fixed) — and "Why? Cold / not fresh · 1 × Paye", read from the bill view, so another desk or a reload shows the same. Left: the 01d "Request approved" toast over the rail (the frame has none). |
| MixedPay | 14.16 / 8.69 | Close | Rs 3,000 card (48K291) and Rs 1,000 own cash a moment before: "Undo · 1:58 left", due Rs 2,310 / 2,091 — the frame's figures; the row and head now say Part paid · Already paid Rs 4,000 (A-2 fixed). U-7, U-8. |
| FixCardCode | 10.3 / 9.16 | Close | As MixedPay, Fix code open and a code typed. |
| PettySheet | 8.26 / 5.73 | Close | Rs 400 to "Ice factory boy". |
| PettyWaiting | 8.55 / 5.61 | Close | Rs 6,500 over the Rs 5,000 limit: waits for a manager. |
| PettyAdvance | 9.19 / 7.48 | Close | The receivers are the hub's people (owner data). |
| AdvanceSettle | 7.16 / 6.19 | Close | A real Rs 2,000 advance to Bilal (approved by Imran) settled with Rs 300 returned. |
| DrawerOpen | 8.34 / 7.03 | Close | Open drawer dialog with a reason. |
| CashDropSheet | 6.81 / 7.55 | Close | Real drop prompt → Cash drop sheet with the bag number. |
| SplitUrdu | 15.43 / 13.67 | Close | As SplitPay (A-23 fixed); S-7. |
| DiscountUrdu | 8.41 / 7.86 | Close | As DiscountSheet; S-7. |
| ReturnGiveBackUrdu | 11.77 / 9.55 | Different | As ReturnGiveBack (fix 3); S-7. |

### U3 — My shift and Manager tools (DU-20 – DU-24), kiosk 1920 × 1080

| Frame | Diff % (whole / body) | Verdict | Differences beyond S-1 – S-11, with their reason |
|---|---|---|---|
| ShiftClose | 7.96 / 1.2 | Close | Sana's real drawer shift counted with the frame's notes (Rs 54,500); card Rs 4,809, petty Rs 400, advance Rs 1,000; "1 to verify · Rs 2,205" is the real Easypaisa payment (A-19 fixed on this tree). Bar "My shift · Shift since 12:51 PM · drawer" (A-17 fixed). |
| ShiftCloseConfirm | 5.78 / 2.37 | Close | As ShiftClose, the confirm dialog. |
| ShiftCloseResult | 9.06 / 3.31 | Close | Real CountShift: the hub's expected cash and difference (not the frame's figures). |
| ShiftHandover | 23.02 / 20.09 | Different | The receivers are the hub's 8 people (frame 3), which pushes the count down (owner data). |
| ManagerHome | 7.21 / 3.05 | Close | Imran at Counter 1; KPIs of the real day; bar "Manager tools · Day 28 Nov · open" (A-17 fixed). A-18: no Requests card at the shared kiosk (requests-to-answer drops money requests there) and no Activity log tile (Imran's demo role has no `view-audit-log`). |
| ManagerOffline | 7.95 / 6.01 | Close | Real link drop: red banner (A-8 fixed), the bar keeps its line. |
| TodaySoFar | 8.24 / 3.01 | Close | The real day so far; Open now draws the plate "LEA 4471" (A-4 fixed) and the hub's token "#2". |
| ClosedDays | 4.96 / 1.57 | Close | A real closed day (lunch paid, shifts counted, machines settled, Imran closes 28 Nov, the next day opens): one Z row (frame: a list). Closed by "—" and print state "…" (the Z row the hub gives has no closer / print state). |
| MoneyTrail | 7.52 / 3.14 | Different | Fix 3 (DU-43, DB-46): the reasons are labels — "Regular customer", "Customer changed mind" (R2-1 fixed); the discount row names its bill, "Family 2" (R2-2 fixed). Imran on a Counter 1 kiosk listed for him (view-audit-log is listed-only, 05a §3.3a). Left: real rows of this lunch (three) vs the frame's other rows. |
| ToVerify | 6.6 / 3.05 | Close | The real Easypaisa payment of T11 waits: one row with Matched / Not received (A-19 fixed on this tree; frame: several rows). |
| DayCloseChecklist | 15.01 / 11.25 | Close | The real day check (A-19 fixed): voids none, shifts counted, open orders listed (6), card settlement red with both machines to type, wallets to verify 1, PRA sent. Figures and rows are the scene's, not the frame's. |
| DayCloseReady | 8.97 / 7.92 | Close | All paid, shifts counted, both machines settled for real; CLOSE typed. "No shift open" banner (Imran has no shift here). |
| DayCloseDone | 5.2 / 2.08 | Close | The real CloseBusinessDay: "Day 28 Nov closed", Z-0001; the shell then shows "Day not started" + "No shift open" (frame: none). |
| ShiftCloseUrdu | 5.77 / 4.4 | Close | As ShiftClose; S-7. |
| ManagerHomeUrdu | 6.7 / 4.08 | Close | As ManagerHome; S-7. |
| DayCloseUrdu | 10.66 / 7.12 | Close | As DayCloseChecklist; S-7. |

### U4 — other devices (DU-25, DU-26; 05a CD-2, CD-3): tablet 1280 × 800, phone 390 × 844, display 1920 × 1080 (whole frame only)

| Frame | Diff % (whole) | Verdict | Differences beyond S-1 – S-11, with their reason |
|---|---|---|---|
| TabletDesk | 15.21 | Close | Counter tablet 1280 × 800: rail + bill + pay bar; grouped lines, plate (A-3, A-4 fixed). A-5; the tablet shell bar (02b-TK as built). |
| TabletPayAtTable | 15.7 | Close | Pay at the table, cash, Rs 10,000 typed. |
| PhoneApprove | 32.75 | Different | Fix 3 (DU-44): Sana's 10 % on T7 reads "Bill Rs 6,624 → Rs 6,053" (after = before − the discount, lead ruling), "Regular customer · 10%", and "Sana's discounts today: Rs 0" (DB-43, her first today); Zain's cash difference under it. A-22 (the 02b-TK phone shell). The diff rose with the drawn lines the frame places otherwise. |
| PhoneApprovePin | 24.82 | Different | As PhoneApprove with the PIN pad, 2 digits. |
| PhoneVariance | 31.46 | Different | Fix 3 (DU-44, DB-44): Zain's Rs 550 short — Counted Rs 192, Should be Rs 742, Reason "Wrong change given" and his note, sent by ExplainDifference and read by alert id (no free text on the alert row). A-22. |
| PhoneToVerify | 40.11 | Different | Unchanged in round 2: three real wallet payments by Sana listed with Matched / Not received; A-22 (phone shell). |
| PhoneApproveUrdu | 31.39 | Different | As PhoneApprove (fix 3); S-7. |
| CustomerDisplayQR | 61.22 | Different | The real channel: Sana picks QR / wallet on T7 at Counter 1, the display shows Easypaisa Rs 5,996. A-11 fixed (round 2, DB-38): the QR image draws. Bill lines are not sent to the display (G-18, the owner decides), so the 02b-TK display layout stays — the higher diff is the image now drawn where the frame's layout differs. |
| CustomerDisplayThanks | 56.34 | Different | Unchanged in round 2: the thank-you screen after the real QR payment (layout as CustomerDisplayQR, G-18). |

## Not shot

| Frame | Reason |
|---|---|
| DeskNoDay | Needs a day not yet started at the desk; DayCloseDone shows the shell's real "Day not started" banner after a close, and the desk-side frame (pay off) is covered by `desk-screen.test.tsx`. |
| RiderSettle | Not in the pilot (DU-30, R2-13 LATER). |
| HostileReview | A review sheet, not a screen (DU-30). |
