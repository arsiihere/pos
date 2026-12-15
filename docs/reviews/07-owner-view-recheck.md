FAIL (0 BLOCKER / 1 MAJOR)

# Module 07 "Owner View": re-check after the final-kit fixes

- **Build:** the kit header shows `97d69682f` (origin/build/07-qa1-fix @ 97d69682f34ac517b11d1b44193fe2707517d4bb) ✔
- **Run:** 2026-12-15, 14:26–14:35 PKT. Hub A business date: Mon 14 Dec (open).
- **Apps:** owner app :4700 as owner@qafoods.test (Omar); desk A Manager desk :3702 as Imran. The hub was ticked from /control (09:31:27Z, `pushed:true`).
- **Not re-tested:** screen sizes (the terminal had already checked them).

## Result per item

| # | Ticket | Result |
|---|--------|--------|
| 1 | Q07-98 refund not double counted | **PASS** |
| 2 | Q07-100 weighed void | **PASS** (en + ur) |
| 3 | Q07-99 void card text | **FAIL → F1** (the Void value card is fixed; the Total leakage card still has the old sentence, in en + ur) |
| 4 | Q07-101 Sales help | **PASS** (Sales + Home, en + ur) |
| 5 | Q07-102 / Q07-103 Urdu | **PASS** |
| 6 | Spot checks (privacy, parity, keys) | **PASS** |

## Finding

### F1 · MAJOR · Q07-99 is only half fixed: the Total leakage card still says void value is "food voided before the bill was paid" (en + ur)

**Steps:**
1. Owner app → Branch A → Leakage → Today.
2. Read the help text under "Total leakage".
3. Switch to ur (`pos-lang = ur`) and repeat.

**Expected:** no screen describes void value as "food voided before the bill was paid". The definition should match the void card: approved voids plus items removed after the check bill was printed.

**Actual:**
- **en (Total leakage card):** "All the kinds below added up. Void value is food voided before the bill was paid, including food voided after the bill was printed: it is not on the day report, so this total is more than the day report's losses."
- **ur, same card:** "…وائیڈ کی مالیت وہ کھانا ہے جو بل کی ادائیگی سے پہلے وائیڈ ہوا، بل پرنٹ ہونے کے بعد وائیڈ ہوا کھانا بھی…"
- **What is correct:** the Void value card's own help, in both languages: "Approved voids, plus items removed after the check bill was printed, at their menu price. Items removed before any print and cancelled orders are not counted…"

**Why MAJOR:** this is the sentence Q07-99 said must go. It sits on the headline leakage card, and it tells the owner the opposite of what the number counts: it says pre-print removals are included, but they are excluded. It does not change any money figure. If the team scoped Q07-99 to the void card only, this could drop to MINOR. As tested against item 3's wording, it fails.

**Screenshots:** `recheck-shots/F1-en-total-leakage-card-before-paid-text.jpg`, `recheck-shots/F1-ur-total-leakage-card-before-paid-text.jpg`

## Evidence for the passes

### 1 · Q07-98: refund not double counted

**Existing T3 (bill #3):**
- Dashboard, Branch A: total leakage **Rs 11,121**. The final report had Rs 14,871; 14,871 − 11,121 = **3,750** ✔
- Bills reopened lists **#3 · 4,350**, "Customer returned item", asked by Imran ✔
- Void value is Rs 4,250 in 2 rows: Daal Mash × 1 (450) and Family deal × 1 (3,800). There is **no Fried Fish row** ✔
- Screenshots: `00-dashboard-A-leakage-11121.jpg`, `01-en-void-value-T3-no-fried-fish.jpg`

**New case, token 6 (bill QAS000638):**
- Takeaway with Daal Mash × 1, paid Rs 522 in exact cash.
- Reopened ("Customer returned an item"), Daal Mash removed ("Customer changed mind"), then "Give back · print" Rs 522 at the cash desk.
- After the tick:
  - Bills reopened shows 3 times · **5,394**, with **#6 · 522** as the newest ✔
  - Void value has **no token 6 / 2:29 PM Daal Mash row** ✔
  - Total leakage = 5,394 + 6,500 + 1,999 = **13,893**, which equals the dashboard figure. The money is counted once ✔
- Screenshot: `02-desk-token6-give-back-522.jpg`

**X vs owner, after both new cases:**

| Line | X (desk) | Owner | |
|---|---|---|---|
| Net after credits / Sales after returns | Rs 1,618 | Rs 1,618 | ✔ |
| Bills paid / avg | 3 / Rs 539 | 3 / Rs 539 | ✔ |
| Tax (before returns) | Rs 967.2 | Rs 967 | ✔ |
| Service charge | Rs 45 | Rs 45 | ✔ |
| Cash in − out | 7,012 − 4,872 = 2,140 | Cash · Rs 2,140 | ✔ |
| Reopens / credits | 3 (Rs 5,394) | Bills reopened 3 · 5,394 | ✔ |
| Shifts | Imran exact; Sana −1,999 pending; Sana +2,000 approved; Imran OPEN | same, incl. "Still open since 2:28 PM" | ✔ |
| Open bills | 2 (#2 flagged, #7) | Still open · 2 bills · 1 open too long · Rs 522 | ✔ |
| Voids | desk "none" | Void value 6,500 ("not on the day report") | by design ✔ |

### 2 · Q07-100: weighed void

- **Setup:** token 7 takeaway with Fried Fish (per kg) 0.75 kg (Rs 2,250) + Daal Mash. Sent pay-later, **check bill printed** (Rs 3,132), then the Fried Fish was removed. The bill is now Rs 522.
- **en:** the void row reads "**Fried Fish (per kg) · weighed** · 2,250", tagged "after bill printed". There is no "× 1" or "× N" ✔
- **ur:** "Fried Fish (per kg) · وزن سے" · 2,250 ✔
- **Screenshots:** `03-desk-token7-fish-removed-after-check-bill.jpg`, `04-en-void-value-weighed-fish.jpg`, `05-ur-void-value-weighed-fish.jpg`

### 3 · Q07-99: the void card itself

- The Void value card's help is correct in both languages (quoted under F1).
- The failure is only the Total leakage card (F1).

### 4 · Q07-101: Sales help

- **en, Sales and Home:** "Includes tax and service charge. Before returns, sales had tax Rs 967 and service charge Rs 45." ✔
- **ur, Sales and Home:** "ٹیکس اور سروس چارج شامل ہیں۔ واپسی سے پہلے، فروخت میں ٹیکس Rs 967 اور سروس چارج Rs 45 تھا۔" ✔
- No sentence ties the gross tax to net sales, in either language ✔

### 5 · Q07-102 / Q07-103: Urdu

- **ur → Sales → 28 days, all 13 items expanded:** the margin column reads "— ترکیب نہیں" (17 cells) or "— 5 کی لاگت نہیں". There are 0 hits for "No recipe" or other English ✔
- **ur → Leakage → Cash per shift:** Imran's single open shift reads "**ابھی کھلی**" ("⁨2:28 PM⁩ سے ابھی کھلی") ✔
- **Screenshot:** `06-ur-sales-margin-column.jpg`

### 6 · Spot checks

- **Privacy, owner API responses:** I re-fetched every `/v1/` call the app made with the owner token: `owner-view/days`, `/home`, `/leaks`, `/sales` ×2 and `/admin/branches`. I grepped them for `0300`, `1234567`, `QA07`, plus Kamran, LEA 4471 and PRIV-. **0 hits** ✔
- **Privacy, page text:** I grepped Home, Sales and Leakage in en and ur for the same strings. **0 hits** ✔
- **Privacy, kit grep of hub A** (09:31:37Z): the last push, all 39 cloud docs and all hub docs are CLEAN ✔
- **Money parity:** see the table under item 1 ✔
- **Raw keys:** I scanned Home, Sales and Leakage in en and ur for dotted or snake keys, `{placeholders}`, `undefined`, `NaN` and `[object`. **None found** ✔

## Out-of-scope notes (not counted)

- **Open bill number:** Home → Still open lists the new open bill as "**#— · open 3 min · 522**". The X calls it "#7". The owner cannot tell which bill it is. I suggest checking why the bill number is missing for a pay-later takeaway after a check-bill print. This would be MINOR.
- **English in ur:** the ur Sales page shows tender names (Cash / Card / Easypaisa) and tax lines ("GST 16% · 16 % · cash", "digital") in English. These look like config data or tax-line identities rather than UI strings. I'm listing them for the Urdu review only.

## Test data left behind (hub A, business date 14 Dec)

1. **Imran's drawer shift is OPEN** on the A Manager desk: float Rs 5,522, opened 2:28 PM. It holds token 6's +522 / −522, so its expected cash stays Rs 5,522. Count and close it before a day close.
2. **Token 6 / QAS000638** (takeaway):
   - Daal Mash × 1, paid Rs 522 cash.
   - Reopened by Imran ("Customer returned an item", no approver).
   - Daal Mash removed ("Customer changed mind") and Rs 522 given back in cash.
   - The bill is closed at Rs 0.
3. **Token 7** (takeaway, **OPEN, Rs 522 due**):
   - Daal Mash × 1 remains.
   - Fried Fish (per kg) 0.75 kg (Rs 2,250) was removed by Imran after the check bill was printed.
   - It needs paying or cancelling before a day close.
4. The fake counter printer holds token 6's receipt and give-back slip, plus token 7's kitchen slip and check bill.
5. **Browser state:**
   - The owner app is still signed in as Omar on :4700.
   - Imran is signed in on the :3702 desk.
   - `pos-lang` on :4700 was set to ur for the test and **set back to en**.
## Resolution (spec owner, 15 Dec 2026)

- F1 (Q07-99, Total leakage card help) → MAJOR, accepted: the headline card must describe void value the same way as the void card. Copy fix in en + ur.
- Open bill "#—" on Home → MINOR, fix now: show the same bill number the X shows.
- Tender / tax names in English on the ur Sales page → configuration data, not UI text; added to the Urdu review list.
