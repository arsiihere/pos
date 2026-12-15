# Q07 Owner View — QA round 5 (short re-test before merge)

**Build and spec**
- Build: `build/07-qa1-fix` @ 2eb59785 (checked: the clone's HEAD is `2eb597852b03…`).
- Spec: 07 v0.9.8, §22.

**When:** 2026-12-14 23:39 to 2026-12-15 00:05 PKT.

**Setup**
- Chrome side panel at 1568 CSS px.
- Apps used:
  - Owner app :4700, signed in as `owner`.
  - A Counter :3701, Sana.
  - A Manager desk :3702, Nadia.
  - Hub A admin and Food cost :3702, Imran.
- I pressed every control panel button myself.
- Other screen sizes were checked from /shots/ only.

**Shots:** /shots/INDEX.html lists **136** images, not 216. All 136 are byte-identical to `docs/design/handoff/07-owner-view/build-shots` at 2eb59785. I compared sha256 of every file, served against the repo copy, and the combined check matched. I reviewed them from the repo copy at full resolution.

**Push field:** `utc_offset_ms` is used in place of `hub_tz`, as agreed in the brief.

## 1. Verdict and counts

**PASS against the merge bar: 0 BLOCKER, 0 MAJOR.**

All three round-4 MAJORs are fixed on live data:
- **Q07-74:** an over is "Extra cash Rs 2,000", a short is "Cash short Rs 1,999". There are no signs, in English or Urdu.
- **Q07-75:** the Cash per shift rows stack at 390 and 800 px.
- **Q07-76:** a deal removed after the check print is ONE row, "Family deal × 1 · 3,800", counted once.

One leftover remains. On the **pre-fix 13 Dec data**, one deal part ("Soft drink × 2 · 0") is still a separate void row (Q07-76 residual, MINOR, see §4).

These do not block the merge:

| | new this round (Q07-91 … 97) | round 4 / earlier still open |
|---|---|---|
| BLOCKER | 0 | 0 |
| MAJOR | 0 | 0 |
| MINOR | 3 (Q07-91, 92, 93) | 2 (Q07-76 residual, Q07-84 PARTLY: Urdu "تک" spacing) |
| NIT | 4 (Q07-94 … 97) | 0 |

**Re-test summary (23 items):**
- 19 FIXED.
- 2 PARTLY: Q07-76 and Q07-84.
- 2 not re-run live (their tests and shots pass):
  - **Q07-89:** A could not be closed in this window.
  - **Q07-71:** needs a restore drill. I checked it in the shots.
- No REGRESSION.

**Money:** every figure I compared matched the desk, for today live and for the closed 13 Dec (§5).

## 2. Re-test of round 4 and older items

| id | was | now | evidence (exact steps, then a second way) |
|---|---|---|---|
| Q07-74 | MAJOR | **FIXED** | **Steps:** A Counter, Sana. Shift 1 counted Rs 12,486 against Rs 10,486 expected (+2,000, reason "I may have miscounted", 23:48). Shift 2 opened with Rs 5,000 and counted Rs 3,001 (−1,999, "Wrong change given", 23:49). Then tick A.<br>**Owner → A → Home → Needs your eye:**<br>• "Extra cash Rs 2,000 · Urgent · Sana shift · **2,000**"<br>• "Cash short Rs 1,999 · Check · Sana shift · **1,999**"<br>No minus sign anywhere.<br>**Urdu (pos-lang=ur):**<br>• "کیش Rs 2,000 زیادہ · فوری · Sana کی شفٹ · 2,000"<br>• "کیش Rs 1,999 کم · دیکھیں · 1,999"<br>**Second way:** Leakage → Cash per shift shows "Short Rs 1,999" and "Extra Rs 2,000" in en, "کم / زیادہ" in ur. Leakage "Cash short 1 time 1,999" (the extra is not counted as leakage). X variance +2,000 / −1,999. |
| Q07-75 | MAJOR | **FIXED** | **Shots:** owner-normal-leakage-en-phone-390, -ur-phone-390, -en-tablet-800, -ur-tablet-800. Each row is now three stacked lines: name + chip, then the detail lines. Nothing overlaps. Urdu time ranges read in order ("9:00 AM–1:05 PM").<br>**Second way:** live desktop, en + ur, the Cash per shift card after the two shift closes. |
| Q07-76 | MAJOR | **PARTLY** (live FIXED; MINOR residual on old data) | **Steps:** A Counter → T2 → Daal Mash + Family deal → Send → Print check bill (23:42) → Remove → Family deal (the desk still calls it free, Q-13).<br>**Owner → Leakage (Today) → Void value:** "1 time · 1 after bill printed · 3,800". Evidence: **one** row, "11:42 PM · Family deal × 1 · 3,800 · after bill printed". No part rows.<br>**Second way:** Home → "Void after the bill printed · Check · 1 time · 3,800". The hub doc says void Rs 3,800 (1), after_print 1.<br>**Residual:** Yesterday (13 Dec, the round-4 T5 deal) → Void value shows "6 times · 6 after bill printed · 6,950":<br>• "10:11 AM Family deal × 1 · 3,800" (name now right)<br>• **"10:11 AM Soft drink × 2 · 0"** (one deal part still a row of its own)<br>The Naan and Chicken Karahi parts did fold. The count should be 5. See Q-22. |
| Q07-77 | MINOR | **FIXED** | **Probes** (owner token):<br>• `/branches?business_date=2026-02-30`, `2026-12-32`, `2026-13-40` → 400 VALIDATION_FAILED each.<br>**Second way:**<br>• `/sales?from=2026-02-30&to=2026-03-01` → 400.<br>• `/leaks?from=2026-12-32` → 400, `2026-02-29` → 400, `2026-04-31` → 400.<br>No 500 anywhere. |
| Q07-78 | MINOR | **FIXED** (late-day case only) | **Live:** A's 14 Dec strip at 23:43 reads "Rs 1,044 so far · 97% below a usual Monday · 1 thing to look at". The hero reads "↓ 97% below vs a usual Monday by 11:30 PM · Rs 38,849 · Usual = 16, 23, 30 Nov, 7 Dec". There is no "first Monday here". Strip and hero agree.<br>**Not reachable live:** the early-hour usual of Rs 0 (A opened 10:27 AM). The unit test `[Q07-78 …]` exists (OwnerView.test.tsx:1763). |
| Q07-79 | MINOR | **FIXED** | **Live:** Owner → Branch C → Sales, then Leakage. Each shows "No data from this branch yet · Figures show here once the branch's hub sends its first day". The strip reads "No days yet · hub connected, last heard 11:56 PM".<br>**Second way:** shots owner-no-data-sales/-leakage en + ur. |
| Q07-80 | MINOR | **FIXED** | **Live:** A Live shows "10 AM … 12 AM / Now", with "Now" at the dot. During the forced not-accepted window (23:55–23:58), the same chart reads "10 AM … 12 AM" with **no "Now"**, under the "as of 11:49 PM" chip.<br>**Second way:** the not-live, needs-reset, earlier-hub and day-2 (closed) shots have no "Now". The live busy/normal shots have it at the dot. |
| Q07-81 | MINOR | **FIXED** | **Live:** B, 14 Dec, closed empty:<br>• Home: "Average bill — no bills".<br>• Sales: "Average bill · — no bills", "Sales by hour · No sales yet".<br>• No empty split cards.<br>**Second way:** owner-rs-0-home/-sales en + ur. See NIT Q07-96 for "yet" on a closed day. |
| Q07-82 | MINOR | **FIXED** | **Live:** Leakage → Cash per shift reads "… · I may have miscounted · Sign-off waiting" (en) and "شاید گنتی میں غلطی ہوئی" (ur).<br>**Second way:** the manager desk request text says "Extra Rs 2,000 · I may have miscounted". |
| Q07-83 | MINOR | **FIXED** | **Shots:** owner-*-home-en/ur-phone-390.<br>• The branch is "Main Boulevard" on one line.<br>• Chips read "Today · 11 Dec" and "Sat 5 Dec · DR-0337" (DR not split); Urdu reads "DR-0337 · Sat 5 Dec".<br>• Pills read "Day closed · 2:31 PM" and "as of 2:22 PM" on one line. |
| Q07-84 | MINOR | **PARTLY** | **Fixed:**<br>(a) The Urdu hour axis is not clipped (sales-ur-phone, hub-ur-phone).<br>(b) The hub footer "مالک ایپ پر یہی اعداد دیکھتا ہے۔" is now inside the screen.<br>(c) Time ranges are in order.<br>(d) "Rs 6,150" stays on one line.<br>(e) "waiting" now reads "منظوری باقی" (live and shots).<br>**Still failing:** **"2:31 PMتک" has no visible space**:<br>• In every Urdu Home and hub footer (all 17 ur phone shots, e.g. owner-day-2-home-ur-phone-390 y≈1910, hub-normal-home-ur-phone-390 bottom).<br>• In the not-live / needs-reset strip "2:22 PMتک: Rs 207,640" (owner-not-live-home-ur-phone-390 y≈300).<br>The ur strings do contain the space (`ur.ts:3558` `'{b} · {d} · {t} تک'`, `3594` `'{t} تک: …'`), and the live DOM text has it ("⁨11:50 PM⁩ تک"). It is lost in rendering next to the isolate. The hero chip "2:22 PM تک" does show its space. |
| Q07-85 | MINOR | **FIXED** | **Earlier-hub fixture:** no E2 / E7 / Open now, "no comparison for an unclosed day".<br>**Day-2 fixture:** "No usual for one session of a two-session date", no "Now", no Open now.<br>**Not-live fixture:** "offline since 2:22 PM" = "as of 2:22 PM".<br>**New states present:**<br>• all-branches-dates-cards (cards with different dates)<br>• no-data home/sales/leakage<br>• rs-0 home/sales/leakage |
| Q07-86 | NIT | **FIXED** | Live A Sales Items: "Daal Mash / Mains · Sold 3". Shot normal-sales-en/ur: item, then its category on the next line. |
| Q07-87 | NIT | **FIXED** | Live All branches card: "Total leakage Rs 6,321", "Live · 12:00 AM". KPI "Total leakage Rs 6,321". |
| Q07-88 | NIT | **FIXED** | Live: "Usual Monday (16, 23, 30 Nov, 7 Dec)". Shot busy-home-en-phone: "52 more" has padding. |
| Q07-89 | NIT | **NOT RE-RUN LIVE** | A was open the whole window (closing it needs Token 2 settled, the second shift signed off and a card settlement). `AllBranches.tsx:127` applies "All days closed" on Today only, and the test `[Q07-89 …]` passes on the build. Yesterday (all closed) reads "3 branches · Rs 88k · 7 things to look at", which is by design. |
| Q07-90 | NIT | **FIXED** | pos-lang=ur, signed-out owner app in a fresh tab: `<html dir=rtl lang=ur>`, while the sign-in block is `div[dir=ltr]` with computed direction ltr and English strings. No mirrored punctuation. |
| Q07-19 | MINOR | **FIXED** (live) | **Live:** All branches Today and **Yesterday**, the C card reads "No days yet · hub connected, last heard 11:56 PM", with no date. C Home / Sales / Leakage have the same empty state.<br>**Second way:** `/branches?previous=true` → 200. See Q07-93 for the never-synced fixture card. |
| Q07-58 | MINOR | **FIXED** | **Live:** Home / Sales / Leakage scrolled to max (1266 / 577 / 479 px). Header top 0 and freshness strip top 73 stay on screen, and the last card bottom is inside the viewport.<br>**Second way:** the row jump from "#2 · open 807 min · Open too long" lands the highlighted Open-now row mid-view (y≈459 of 711), with the header and strip still visible. |
| Q07-71 | MINOR | **FIXED** (shots; live drill not run) | owner-needs-reset-home-en/ur and owner-earlier-hub-home: the hero, the KPI and the strip all read "no comparison for an unclosed day". See Q-24. |
| Q-17 | Q | **FIXED** | **Steps:**<br>1. Force a not-accepted doc on A.<br>2. Nadia signs off the +2,000 shift (doc change).<br>3. Tick A at 23:52:16. Result: set_aside 1, DOC_BRANCH_MISMATCH, cloud open_as_of held at 23:49:46.<br>4. **No further activity on A.**<br>**Owner:** "Live · 11:49 PM" until 23:55. Then the strip reads "Not live · as of 11:49 PM", the Home banner reads "Not live · data delayed since 11:55 PM", and Needs your eye shows "Not live · Urgent · Data delayed".<br>**Recovery:** at **23:58:10** the hub retried on its own: set_aside 0, pushed 39/39, open_as_of 23:58:10. Owner shows "Live · 11:58 PM", and the sign-off arrived. That is 5 min 54 s after the set-aside (the first tick ≥ 5 min), with no sale. |
| Q-18 | Q | **FIXED** | `/branches?business_date=2026-12-14&previous=true` → 400 VALIDATION_FAILED. `/branches?previous=true` → 200. |
| Q-19 | Q | **FIXED** | After the T2 deal removal:<br>• Food cost 14 Dec (hub admin) lists only "Daal Mash · 3 · Rs 900", with Sales (by order day) Rs 900.<br>• Owner Sales → Item sales shows "Daal Mash · Mains · Sold 3 · 900".<br>No Chicken Karahi, Naan or Soft drink from the deal. The two pages agree.<br>**Second way:** 13 Dec Food cost = owner Items = Rs 72,781 (8 rows). `food-cost.ts:496` never makes a row from a `deal_part`. |
| Q-21 | Q | **FIXED** | **Today, Token 2 reopened (Nadia approved) and left unpaid:** X "bills 2, reopens 1 (522), credits 1 (522)". Owner Bills paid 2. API `order_type` dine_in 1 + takeaway 1 = 2 = `bills`; hours Σ bills 2.<br>**Second way:**<br>• 13 Dec: 3 + 35 + 3 = 41 = bills 41 (round 4 was 38 against 37).<br>• 7 days 7–13 Dec: 51 + 65 + 10 = 126 = bills 126 = Σ by_date. |

## 3. Shots review (136 images: 17 screen-states × en/ur × 4 sizes)

Reviewed at full resolution:
- **Phone 390, all 34:** every ur footer tiled and checked. Full page read for busy, normal-home (ur), normal-sales, normal-leakage, day-2, not-live, earlier-hub, needs-reset, rs-0, no-data and all-branches-dates.
- **Tablet 800:** normal-leakage en + ur, all-branches-dates ur.
- **Desktop 1280:** normal-sales ur, all-branches-cards and -dates en + ur.
- **Desktop 1920:** all-branches-cards en + ur.

Checked against the rules:
- **≥ 14 px:** every text rule in `pulse-07-owner.css` is ≥ 14 px.
- **One banner per state:** holds.
- **No "Now" on stale charts:** holds.

The defects found:

| file(s) | defect | finding |
|---|---|---|
| owner-normal-sales-ur-phone-390, owner-normal-sales-ur-desk-1280 (+ other ur sizes), owner-normal-leakage-ur-phone-390 / -tablet-800 | Rows with a Latin label sit next to their amount on the **left**, not at the start (right) of the row: Payments by staff ("Rs 58,810  Bilal A."), Tax by class ("Rs 18,930  Standard · 16% · 16 % · cash"), Waste by stock item ("1,120  Chicken"). | Q07-91 |
| owner-all-branches-cards-en-desk-1280, -dates-cards-en-desk-1280; owner-all-branches-cards-ur-desk-1280, -dates-cards-ur-desk-1280 | The card title "DHA Phase 6 — the long name branch" runs past the card's right edge (en) and left edge (ur). 1920, 800 and 390 are fine. | Q07-92 |
| owner-all-branches-dates-cards-en/ur (all sizes) | The "Not synced yet" branch card prints a date ("Fri 11 Dec"). | Q07-93 |
| all 17 *-ur-phone-390 footers; owner-not-live/needs-reset-home-ur strip | "2:31 PMتک" / "2:22 PMتک:" with no space. | Q07-84 (PARTLY) |
| owner-all-branches-cards-ur / -dates-cards-ur (phone, tablet, desk) | "Rs 1.45 million" (English word in Urdu). On phone the strip's "9" sits at the end of line 1 next to the amount, with "چیزیں دیکھنی ہیں" on line 2. | Q07-94 |
| owner-earlier-hub-home-en/ur-phone-390 | The note's label column wraps to 5 lines and repeats itself: "From an earlier hub · Not closed (earlier hub)". | Q07-97 |

## 4. Findings (new)

| id | sev | area | device + lang | exact steps | expected (spec) | actual | evidence |
|---|---|---|---|---|---|---|---|
| Q07-91 | MINOR | Urdu row alignment | ur, all sizes (shots) | /shots/ owner-normal-sales-ur-* → Payments taken by staff, Tax by class; owner-normal-leakage-ur-* → Waste by stock item. | RTL: label at the start, amount at the end (§8, rules "RTL with LTR numbers", each card readable). | Label and amount are both pushed to the left. **Cause:** the label is `<bdi dir="ltr" class="ov-ltr">` as the grid item in the `1fr` column of `.ov-row` (`Sales.tsx:115, 129`; css:175). Its own `dir=ltr` left-aligns it inside that column. Something like `.ov-row > .ov-ltr { justify-self: start }`, or wrapping the bdi, would keep the column's RTL start. | crops of sales-ur-phone y 1500–2465, sales-ur-desk-1280, leakage-ur-tablet-800 |
| Q07-92 | MINOR | All branches card title | 1280, en + ur (shots) | /shots/ owner-all-branches-cards-en-desk-1280 (and -dates-, -ur-). | No cut text or overflow. | "DHA Phase 6 — the long name branch" overflows the third card at 1280. `.ov-bcard__h` has no wrap (compare `.ov-head__branch b`, which has `overflow-wrap:anywhere`). | crop x 900–1280, y 400–560 |
| Q07-93 | MINOR | never-synced card date (fixture) | all sizes, en + ur (shots) | /shots/ owner-all-branches-dates-cards-*. | §22 Q07-19: a branch with no day never gets an invented date. | The "Not synced yet" card shows "Fri 11 Dec". The live synced-without-day C card is correct, but I couldn't produce a never-synced branch live. | shots phone 390 en/ur |
| Q07-94 | NIT | Urdu compact money | ur (shots) | All branches Urdu at Rs 1,453,840. | No English left in Urdu (§22 Q07-83…89). | "Rs 1.45 million" in the strip and hero. | all-branches-*-ur |
| Q07-95 | NIT | data-delayed wording / time | desktop, en, live 23:55–23:58 | Forced not-accepted doc (Q-17). | R5 same meaning everywhere; §8 every sentence true. | The Home banner says "data delayed since 11:55 PM" while the A card says "Not live · since **11:56 PM** · Data delayed". The body says "They update by themselves when the branch's hub is back online", but the hub was online and pushing every minute. | page text 23:56 (Home and All branches) |
| Q07-96 | NIT | closed-day empty chart text | desktop, en, live | Branch B (14 Dec, closed, Rs 0) → Sales. | §8 plain, true sentences. | "Sales by hour · No sales yet" on a closed day. Should be something like "No sales on this day". | page text 00:01 |
| Q07-97 | NIT | earlier-hub note | phone, en + ur (shots) | owner-earlier-hub-home-*-phone-390. | Readable card. | The note label wraps to 5 lines: "From an / earlier hub / · Not / closed / (earlier / hub)". | shot y 290–430 |

## 5. Regression sweep

**Money ledger (owner vs desk):**

| figure × day | owner | desk | match |
|---|---|---|---|
| A 14 Dec at start (23:40) | Rs 1,044 / 2, Cash 100% | X 1,044 / 2, Cash in 1,044 | yes |
| A 14 Dec after T2 (cash 574) | 1,618 → after the Token 2 reopen: Sales **1,096**, bills 2, avg 548, tax 223, svc 45, Cash 1,618, Sana 1,618, Dine in 574 + Takeaway 522 = 1,096 | X net after credits 1,096, bills 2, tax 223.2, svc 45, Cash in 1,618, reopens 1 (522), credits 1 (522) | yes |
| A 14 Dec leakage | 6,321 = void 3,800 + reopen 522 + cash short 1,999 | doc: reopen 522 (1), void 3,800 (1), after_print 1; X shifts +2,000 / −1,999 | yes (the extra is not leakage) |
| Hub doc vs cloud doc A 14 Dec | hash 560d905c3c40 both | "hub doc = cloud doc (every field equal)" | yes |
| A 13 Dec (DR-0038, closed) | 83,652 / 41, avg 2,091, Card 8,059 · Cash 71,938 · Easypaisa 3,655, tax 9,994 / 530 / 28, svc 389, Sana 83,652 | Z DR-0038: net after credits 83,652 / 41, Card 8,059, Cash in 72,459 − out 521, Easypaisa 3,655, same 3 tax lines, svc 389 | yes |
| A 13 Dec leakage | discounts 1,000 (2), reopen 521, free items 3,900, cash short 2,498 | Z discounts 999 + 1, reopens 1 (521); shifts −499 / −1,999 | yes |
| A 13 Dec Items | 72,781 (8) | Food cost 13 Dec 72,781 (8) | yes |
| All branches Yesterday | 88,434 = A 83,652 + B 4,782 | Z DR-0038 + B 13 Dec | yes |

**Privacy:**
- Panel grep:
  - **A:** last push, last push with days, 39 cloud docs (347 KB), hub docs (319 KB) → CLEAN.
  - **B:** last push, last push with days, 24 cloud docs (139 KB), hub docs (127 KB) → CLEAN.
- Owner API: 26 reads (branches, previous, and home / days / sales / leaks × 3 branches × 3 ranges, 152 KB).
- Owner DOM + title + URL: 0 hits.
- Patterns: Kamran, Akhtar, 03001234567, LEA 4471, Zainab, QA4C21, QA4TXN, 03009998877, "QA4 E1", PRIV, a CNIC shape, and the field names phone / plate / note / customer_*.

**All branches with branches on different dates:**
- Live: **not reachable**. A and B are both on 14 Dec, and putting B on the next day moves hub B's clock one way. The kit says to ask first, so I didn't.
- Covered by shots instead: owner-all-branches-dates-cards (8 shots). Each card has its own date, and the page reads "Each branch on its own business date" (ur "ہر برانچ اپنی کاروباری تاریخ پر").
- Live Yesterday: A 13 Dec + B 13 Dec, C with no date.

**Scroll every tab to the bottom:**
- Live, A Home / Sales / Leakage: scrollTop = max, the last card is fully visible, and the header and strip stay. Same evidence as Q07-58.
- C tabs (short pages): the empty state is visible.

**Midnight crossing (unplanned):** at 00:00 the page date stayed "Mon 14 Dec · today" (business date, ends 04:00), with "as of 12:00 AM". OK.

## 6. QUESTIONS (not filed as bugs)

- **Q-22 (Q07-76 residual):** on 13 Dec the "Soft drink × 2 · Rs 0" part of the round-4 T5 deal still makes its own void row, so the count is 6 for 5 removals. The Naan and Chicken Karahi parts folded.
  - The fold (`fold.ts:295-302`) attaches a part only to an **earlier** header row with the **same action**.
  - My guess, not verified (I couldn't see the raw audit rows): this part's row has an earlier seq than the header, or a different action (`item_voided` vs `item_removed`).
  - Is a day built from pre-fix events in scope? If the same order can happen on new data (for example a part served or voided before the header is removed), this is the old MAJOR again.
- **Q-23:** E7 counts a reopened bill's age from its original open. Token 2 was reopened at 23:45 and immediately showed "#2 · open 793 min · Open too long" (the X says the same, "793 min FLAGGED"). Intended?
- **Q-24:** in the needs-reset fixture, the hero says "no comparison for an unclosed day", but Needs your eye still says "Discounts 1.6× a usual Friday" (E4). Is E4's own usual exempt from Q07-71?
- **Q-25:** on a live chart the axis runs to the end of the business day ("9 AM … 12 AM") with "Now" at the dot, mid-axis in the 2:31 PM fixtures. §22 Q07-80 says "with the axis running to now". Which one is meant?
- **Q-26 (kit):** the kit page header still says "round 4 · c67ad94", and /shots/ has 136 images, not 216.
- **Q-27 (desk lane, seen while testing):**
  - After the deal removal, T2's Cash / Card buttons still showed Rs 5,423 / 4,909 (the pre-removal total) until the cash desk opened the bill at Rs 574.
  - Removing the deal after the check print is still offered as "Free, no approval" (Q-13).

## 7. Not tested, and why

- **Live 390 / 800 / 1280 windows:** the side-panel window can't be resized, so these sizes come from the shots only.
- **Shots not opened one by one:** about 95 of the 136, mostly 1280 / 1920 pages of states whose phone and tablet shots I did read.
- **Frame-by-frame comparison with the /design/ C frames:** not run, for time.
- **Q07-89 live (Today, all closed):** A could not be closed in the window.
- **Q07-71 live (restore drill):** not run. Checked from the shots and the tests only.
- **Different business dates live:** this needs hub B's clock moved forward, which can't be undone, so I didn't ask for it here.
- **Q07-78 early-hour Rs 0 usual:** A's day had opened at 10:27 AM.
- **Urdu text review:** out of the kit's scope. Untranslated words and bidi problems are still logged.

## 8. Leftover test data

- **Hub A, generation 1, 14 Dec open:**
  - **T2:** Daal Mash + Family deal → check print → deal removed → paid cash Rs 574.
  - **Token 2:** reopened (Nadia approved), left **open and unpaid**, flagged open too long.
  - **Sana shift 1:** closed +2,000 ("I may have miscounted"), **signed off by Nadia**.
  - **Sana shift 2:** opened Rs 5,000, closed −1,999 ("Wrong change given"), **sign-off still pending**.
  - **No shift open.**
  - One forced not-accepted doc. It recovered by itself (set_aside 0).
- **Hub B / C:** unchanged.
- **Sessions left signed in:**
  - Sana on A Counter (your original tab).
  - Nadia on the A Manager desk.
  - Imran on hub A admin (:3702).
- The owner session lived in tabs I opened, and I closed them. pos-lang is back to **en**.