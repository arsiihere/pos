**Verdict: FAIL: 0 BLOCKER / 4 MAJOR / 1 MINOR / 1 NIT. Item 6 (phone, large phone and tablet, live) could not be run.**

# Module 07 "Owner View": final gate

- **Build:** stated as badd232. The kit page header still says "round 4 · c67ad94", and no page in the kit shows a commit. See Q-1.
- **Tested:** live, 15 Dec 03:25–03:48 PKT, on the side-panel Chrome window (1917 CSS px wide).
- **Tools:** the owner app at :4700 (owner@qafoods.test), desks A :3702 (Imran) and B :3711 (Nadia), and /control (I used every hub and cloud action there).
- **Evidence:** the `07-final-evidence/` folder (file names are listed with each finding).

## 1. Results by test item

| # | Item | Result |
|---|---|---|
| 1 | Money parity A / B / All, plus close B | **PASS on the money lines**, with these exceptions: refunds (F1) and the tax sentence (F4) |
| 2 | Note privacy | **PASS** |
| 3 | Refund vs cancellation | **FAIL** (F1, F2) |
| 4a | Deal part = one row joined to its deal | **PASS** |
| 4b | Q07-84, Q07-91…97 | **PASS**, except Q07-95, which I did not re-run live |
| 4c | Weighed items keep their format | **FAIL** (F3) |
| 4d | No raw or unused string keys | **PASS** (one Urdu leftover, F5) |
| 5 | E1 wording, en + ur | **PASS** |
| 6 | Layout at 360 / large phone / tablet / desktop | **Desktop PASS. The rest was NOT RUN** (see §5) |
| 7 | Sync edge | **PASS** |

## 2. Findings

| id | sev | area | exact steps | expected | actual | evidence |
|---|---|---|---|---|---|---|
| Q07-98 | **MAJOR** | Full refund counted twice, never as a refund | Hub A, desk :3702 (Imran). New takeaway T3: Daal Mash + Chicken Karahi + Fried Fish 1.25 kg. Send. Remove Karahi, print the check, remove Daal Mash. Pay cash Rs 4,350. Then Bill → Reopen ("Customer returned an item"), remove Fried Fish (reason Other), and give back Rs 4,350. Tick A from /control. | **X:** full refunds **1**, cash out Rs 4,350, reopens 2 (Rs 4,872). **Owner:** one refund of Rs 4,350 under **Returns**, counted once. | **Owner:** Returns = "None today". The refund is counted under "Bills reopened" as #3 · Rs 4,350, **and again** under "Void value" as "Fried Fish (per kg) × 1 · 3,750 · after bill printed". The void card says this is "food voided before the bill was paid", but this bill was paid. Total leakage is Rs 14,871, of which Rs 3,750 is this one refund counted a second time. | F1-F2-leakage-returns-none.jpg, F1-reopen-evidence-refund-4350.jpg, F1-F3-void-evidence-refund-as-void-weighed-x1.jpg |
| Q07-99 | **MAJOR** | A cancellation is counted nowhere | Hub A :3702. New takeaway T4: Daal Mash. Send · pay later (kitchen slip printed). Remove / cancel → reason "Customer changed mind". The order disappears. Tick A. | It is counted once, in its own line (cancelled, or void value), and never as sold. | It is not sold (correct), but it **appears on no owner line**: void value lists 3 rows and none of them is T4. The same happens to T3's Chicken Karahi (Rs 1,800, sent to kitchen, removed before the check print). The void card says it counts "food voided before the bill was paid". In practice only removals after the check print are counted. The count or the card text is wrong. | F1-F2-leakage-returns-none.jpg, F1-F3-void-evidence-refund-as-void-weighed-x1.jpg |
| Q07-100 | **MAJOR** | Weighed item format (regression of the merge-pass item) | Same as Q07-98. Open Leakage → Void value → the Fried Fish row. | "Fried Fish (per kg) · 1.25 kg" | "Fried Fish (per kg) **× 1** · 3,750" | F1-F3-void-evidence-refund-as-void-weighed-x1.jpg |
| Q07-101 | **MAJOR** | The "Includes tax" sentence is false after a refund | After Q07-98, open A → Sales (and Home). | Sales after returns Rs 1,618 includes the tax on Rs 1,618 (about Rs 295). | "Rs 1,618 · **Includes tax Rs 895** and service charge Rs 45." 895.2 equals the X tax line, so the tax-by-class rows match the X. The X tax line does not net the Rs 600 tax on the refund's credit note. The sentence ties that gross figure to the net sales, so an owner reads 55 % tax. The same happens on 13 Dec (Rs 10,552 tax on Rs 83,652 after a Rs 521 credit). Fix it either by netting credit notes or by rewording to "tax on invoices issued". | F4-sales-includes-tax-895.jpg |
| Q07-102 | MINOR | English in Urdu | pos-lang = ur → A → Sales → Item sales | No English left in Urdu (§22 Q07-83…89) | Margin column shows "No recipe —" in English | F5-ur-sales-no-recipe-english.jpg |
| Q07-103 | NIT | Urdu grammar | ur → A → Leakage → Cash per shift, Imran's open shift | singular | "ابھی کھلے" (plural) above "ابھی کھلی" | (text only) |

## 3. Passed checks, with numbers

### 1. Money parity: owner view vs the hub's X / Z

**A, 14 Dec, open (before my orders):**
- X: sales after credits 1,096 · bills 2 · tax 223.2 · service charge 45 · cash in 1,618 · card 0 · discounts 0 · refunds 0 · Sana +2,000 (approved) / −1,999 (pending).
- Owner: Rs 1,096 · 2 bills · tax 223 · SC 45 · Cash 1,618 · Extra cash 2,000 · Cash short 1,999. **Equal.**

**A, 14 Dec, after my orders:**
- X: after credits 1,618 · bills 3 · tax 895.2 · cash in 6,490, out 4,350 · reopens 2 / 4,872.
- Owner: 1,618 · 3 bills · tax 895 · Cash 2,140 (net) · reopened 4,872. **Equal**, apart from F1 and F4.

**A, 13 Dec, DR-0038 (Z):**
- Z:
  - after credits 83,652 · tax 9,994.37 + 530.21 + 27.5 (Z tax lines).
  - Payments: Card 8,059 · Cash 72,459 in / 521 out · Easypaisa 3,655.
  - Discounts 1,000 (2) · comps 5,700 with 1 removal of 1,800 · shorts −499 and −1,999 · extras +500 and +2,000.
- Owner: 83,652 · 9,994 / 530 / 28 (total 10,552) · Card 8,059 · Cash 71,938 · Easypaisa 3,655 · discounts 1,000 (2 times) · free items 3,900 · short 2,498 · per-shift rows identical. **Equal.**
- Note: on the same Z, "full refunds 3" shows as Returns "None" on the owner view. This is the same defect as F1.

**B, 13 Dec, two sessions:**
- Z: DR-0022 3,622 + DR-0023 1,160.
- Owner "Yesterday": 4,782 · Card 1,418 · Cash 3,364 · tax 128 / 336 / 38 / 30 (total 532, from 531.5) · short 500 + 499 = 999. **Equal.**

**B, close through /control:**
1. Day open → 2026-12-15.
2. Two sales on :3711: cash 1,160 and card 788 (approval code QA0001). Shift counted exact at 8,525. Card slip saved as 788.
3. Close day → 200, DR-0025. Tick → pushed.
- Z DR-0025: 1,948 · card 788 · cash 1,160 · tax 64 + 96 + 37.5 = 197.5.
- Owner: "Tue 15 Dec closed · DR-0025 · Rs 1,948", Card 788, Cash 1,160, tax 198. **Equal.**
- The doc matches the cloud by hash (72df2718acbb).
- Screenshot: P1-branchB-closed-15dec-1948.jpg. It was taken at desktop width; phone width could not be shown (§5).

**All branches:**
- Yesterday: 83,652 + 4,782 = **88,434** and leakage 14,869 + 999 = **15,868**. Both shown exactly.
- Today: A 1,618 + B 1,948 = **3,566**, each on its own business date. This is labelled.

### 2. Privacy

| Typed on the desk | Where |
|---|---|
| "call 0300-1234567 QA07NOTEZQ" | reopen note |
| "call 0300-1234567 QA07RMNOTE" | removal reason "Other" note |

- **Searched for:** `0300`, `1234567`, `QA07`, `NOTEZQ`, `RMNOTE`, `call 0`.
- **Owner API:** 0 hits in every owner API response the app loaded (branches, owner-view/branches, home, days, leaks, sales). I fetched them again with the session token, plus leaks and sales for 17 Nov–15 Dec.
- **Screen:** 0 hits in the page text, en and ur.
- **What the screen shows:** only reason codes ("Customer returned item", "Other").
- **Panel grep:** A and B both CLEAN after the push.

### 4a. Deal part
"Family deal × 1 · 3,800" shows as one row, after the bill was printed.

### 4b. Round-5 items

| Item | Result |
|---|---|
| Q07-84 | **Fixed.** Live Urdu reads "3:43 AM تک" with the space; same in the shots. |
| Q07-91 | **Fixed.** In Urdu, Payments by staff and Tax by class put the label at the right and the amount at the left. |
| Q07-92 | **Fixed.** The long branch name wraps at 1280. |
| Q07-93 | **Fixed.** The not-synced card has no date. |
| Q07-94 | **Fixed.** Urdu reads "ملین". |
| Q07-96 | **Fixed.** B 14 Dec (closed, Rs 0) shows "closed · Rs 0 · all clear" and no "No sales yet". |
| Q07-97 | **Fixed.** The earlier-hub note no longer wraps or repeats in the label column. |
| Q07-95 | Not re-run live (it needs a forced reject and a ~5-minute recovery). |

### 4d. Raw string keys
- A regex scan for `snake_case.key`, `owner_view.*`, `{{ }}`, `undefined`, `NaN` and `[object` found 0 hits.
- Pages scanned: A Home, Sales, Leakage, Yesterday, 7 days and 28 days, and All branches, in en and ur.

### 5. E1 wording

| Language | +2,000 shift | −1,999 shift |
|---|---|---|
| en | "Extra cash Rs 2,000" | "Cash short Rs 1,999" |
| ur | "کیش Rs 2,000 زیادہ" | "کیش Rs 1,999 کم" |

- No minus signs in either language.

### 6. Desktop layout (1917 px), en and ur
- A Home, Sales and Leakage, and All branches: no horizontal scroll, no clipped text nodes.
- The content pane scrolls to its last row.

### 7. Sync edge

**Two pushes with no change:**
- Both pushes carried `days: []`.
- Cloud A stayed at 39 docs. The 14 Dec doc hash stayed 45e0f0a6e64a, and the cloud copy was received at 22:39:02 and not received again.
- `open_as_of` moved 22:41:02 → 22:41:34. The UI "as of" followed.

**After one new paid sale (Rs 522):**
- The push carried `days: ["2026-12-14 (open)"]` and nothing else.
- The hash changed to dd11d3818d9d, and cloud = hub.
- The 13 Dec doc was unchanged (75c7d21f08eb). Still 39 docs.

## 4. Questions

- **Q-1:** I can't verify the build is badd232. The kit page still says "round 4 · c67ad94", and nothing served shows a commit. /shots/ has no commit stamp either.
- **Q-2 (desk lane, outside module 07):**
  - The weighed Fried Fish shows as "1×" on the desk bill and order panel.
  - The desk Money trail shows no voids for the day, while the owner view lists 3 after-print removals.
  - A manager removes after-print items with no reason prompt.

## 5. Not tested, and why

- **Live 360 / large phone / tablet:**
  - The side-panel window ignores resize (`resize_window` reports success; innerWidth stays 1917).
  - The popup was blocked.
  - The owner app refuses framing.
  - /shots/ only has 390 / 800 / 1280 / 1920 from fixtures, with no 360.
  - This needs a resizable window or device emulation. It must be run before item 6 can pass.
- **Q07-95:** not re-run live.

## 6. Leftover test data

**Hub A, 14 Dec, still open:**

| Ticket | What happened |
|---|---|
| T3 | Paid 4,350, then reopened, the item removed and refunded |
| T4 | Cancelled |
| T5 | Paid cash 522 |

- Imran's shift on the A Manager desk: opened 5,000, closed exact at 5,522.
- Bill #2 is still open and flagged. Sana's −1,999 is still waiting for sign-off (untouched).

**Hub B:**
- New day 2026-12-15 (DR-0025), closed: cash 1,160, card 788.
- Nadia's shift: opened 7,365, closed exact at 8,525.

**Sessions and settings:**
- Imran is signed in on :3702 and Nadia on :3711. The owner app is signed in as Omar in this tab.
- pos-lang is back to en.
## Resolution (spec owner, 15 Dec 2026)

- Q07-98 MAJOR → fixed in 1de15b37d: a removal during a reopen of a paid bill is not a void; it counts once, in Bills reopened (C-3: Returns excludes reopen credits, so "Returns: None" was correct).
- Q07-99 → MINOR (copy only): removals before any check print and cancellations stay out (G-6, Q-5). The void help text now says what it counts (990c5e545).
- Q07-100 MAJOR → option C (65082efd8): a weighed void row reads "· weighed ·" with no "× N"; kg stays deferred (§12.3, Q07-23). The earlier "same format as Item sales" ruling was wrong.
- Q07-101 MAJOR → fixed (990c5e545): the Sales help uses the §4.2 wording.
- Q07-102, Q07-103 → fixed (990c5e545).
- Q-1 (build stamp) and item 6 (phone/tablet sizes) → handed to the kit terminal.
- Q-2 (desk) → lane-05/desk-07g (weighed quantity on every desk surface; "Removed after check bill" in the Money trail, same definition as 07 after Q07-98). The 07 = desk agreement test is added by whichever branch reaches main second.
- Re-check: a short Chrome pass on 090d9264e.
