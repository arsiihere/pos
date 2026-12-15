# Q07 Owner View — QA round 4 report
Build build/07-qa1-fix @ c67ad94 (branch head 64a460b adds only CI / e2e-shard / audit-config / e2e-spec changes: 5 files, no app code) · spec 07 v0.9.7 (§21) plus the post-v0.9.7 build notes (hub time zone in the push; All branches "previous" + empty page date when card dates differ; "Not synced yet" vs "No days yet · hub connected, last heard h:mm") · tested 2026-12-14 09:40–10:34 PKT · Chrome side panel at 1917 / 1568 CSS px desktop. Owner app :4700 (owner, owner-a), hub A owner page + admin :3702 (Imran), A Counter :3701 (Sana), A Manager desk :3702 (Imran, Nadia), control panel (every helper pressed by me). Other sizes were reviewed from the build screenshots (/shots/ = `docs/design/handoff/07-owner-view/build-shots`, byte-identical: sha256 checked on 3 files, all 88 sizes equal).

## 1. Verdict
**FAIL**, but much closer. No BLOCKER this round. All three round-3 BLOCKERs are fixed (Q07-63 staff money, Q07-64 scrolling, Q07-65 per-branch dates), and so are Q07-66 to Q07-70, Q07-72, Q07-73, Q-8 and Q-11.

New defects that block a pass:
- **Q07-74 (MAJOR, money wording).** Needs your eye calls extra cash "Cash short". A shift that was **Rs 2,000 over** shows "Cash short Rs 2,000 · Urgent", with −2,000 in the amount column.
- **Q07-75 (MAJOR, layout).** On phone (390) and tablet (800), in English and Urdu, the "Cash per shift" rows draw the staff name over the time range and the status chip over the second line. The cash evidence can't be read there.
- **Q07-76 (MAJOR, leakage evidence).** Removing a deal after a check print is counted as 4 voids: the deal plus 3 parts at Rs 0. The Rs 3,800 row is labelled "— × 1", so the owner can't tell what was voided.

| | new (Q07-74…90) | round 3 / earlier still failing |
|---|---|---|
| BLOCKER | 0 | 0 |
| MAJOR | 3 (Q07-74, 75, 76) | 0 |
| MINOR | 9 (Q07-77 … 85) | 3 (Q07-19 PARTLY, Q07-58 STILL FAILS, Q07-71 PARTLY) |
| NIT | 5 (Q07-86 … 90) | 0 |

**Re-test (§4):**
- **Round 3 (Q07-63 … 73):** 10 FIXED, 1 PARTLY (Q07-71).
- **Older items:** Q07-19 PARTLY, Q07-58 STILL FAILS. Q-8 and Q-11 FIXED. Q-12 PARTLY (same cause as Q07-19).

**Money:** every figure I compared to the desk matched, live and after the close:
- X / Z DR-0038 against owner Sales, payment methods, payments by staff, tax lines, service charge, credits, Free items, discounts, cash short, bills.
- Items against the Food cost page.
- 7-day and 28-day totals: staff = methods.

The wrong figures are wording and evidence, not totals.

**Kit state notes:**
- A is now on generation 3, after the restore drill and two Resets.
- A's 13 Dec day is **closed (DR-0038)**, and A is open on **14 Dec** with 2 paid takeaways.
- B and C are unchanged.

## 2. Money ledger (owner view vs desk X / Z / Food cost)
| figure × day | owner view | desk | match? |
|---|---|---|---|
| A 13 Dec at start (09:41) | 75,856 / 35 · Card 6,169 · Cash 66,505 · Easypaisa 3,182 | X 09:41 same | yes |
| A after Token 33 cash 522 (09:47) | 76,378 | 75,856 + 522 | yes |
| A after Token 34 cash 522 (600 given, change 78) | doc 76,900 | 76,378 + 522 | yes |
| A on the restored replacement (gen 2) | 76,378 (Token 34 absent on the backup) | replacement = backup 09:52:49 | yes (expected restore loss) |
| A after Reset on the original (gen 3) | 76,900 / 37 | original hub | yes |
| Void value after Token 35 removals (open, printed) | 1,350 (3) → 3,150 (4) after cancel; after_print 3 → 4 | doc | yes (Q07-68) |
| Discounts A 13 Dec | 1,000 (2): 999 Sana→Nadia, 1 Sana→Imran | X: 999 + 1 | yes |
| Payments after reopen + refund 521 (10:09) | Sales 76,900 · Cash 67,549 · Sana 76,900 · hours Σ 76,900 · order type Σ 76,900 | X net after credits 76,900 · Cash in 68,070 out 521 | yes |
| Reopen / return split | reopen 521 (1), return 0 | X reopens 1 (521), credits 1 (521); §3.4 return = credits − reopens | yes |
| Cash short kind | 2,498 (2) = 499 + 1,999 | Z shifts: −499, +500, −1,999, +2,000 | yes (extras not leakage) |
| Free items | 3,900 (2): Chicken Karahi 1,800 + Fried Fish 2,100 | Z comps 5,700, removals 1 (1,800) | yes (comp → undo → re-comp counted once) |
| **Sales A 13 Dec, closed** | **83,652 / 41** | **Z DR-0038 net after credits 83,652 / 41** | **yes** |
| Payments A 13 Dec | Card 8,059 · Cash 71,938 · Easypaisa 3,655 | Z Card 8,059 · Cash in 72,459 out 521 · Easypaisa 3,655 | yes |
| Tax lines A 13 Dec | GST 16%/cash 9,994.37 · GST 16%/digital 530.21 · Reduced 5%/digital 27.5 | Z same 3 lines | yes |
| Service charge / credits A 13 Dec | 389 / 521 | Z 389 / credits 521 | yes |
| Payments by staff A 13 Dec | Sana 83,652 | = methods | yes (Q07-63) |
| Items A 13 Dec | 72,781; Chicken Karahi 33 / 58,401 · Daal Mash 15 / 6,750 · Naan 12 / 480 · Soft drink 2 / 300 | Food cost 13 Dec: same 8 rows, 72,781 | yes (see Q-19) |
| Sales A 9 Dec (DR-0034, refund day) | Sana 49,590; methods 32,200 + 17,067 + 323 | Z 49,590 | yes (Q07-63) |
| A 7 days 7–13 Dec | 378,737; staff 378,737; methods 112,311 + 238,680 + 27,746 | Σ | yes |
| A 7 days 8–14 Dec (after day change) | 346,096 = staff = methods | Σ | yes |
| Leakage A 7 days 7–13 Dec (09:43) | 11,959 = Σ 9 kinds | Σ | yes |
| All branches Today 09:41 | 75,856 (A 13 Dec live + B 14 Dec Rs 0) | A X + B Z | yes (Q07-65) |
| All branches Yesterday after the change | 88,434 = A 13 Dec 83,652 + B 13 Dec 4,782 | Z DR-0038 + B whole date | yes |
| A 14 Dec | 1,044 (Tokens 1, 2 cash 522 each) | desk | yes |

## 3. Findings (new)
| id | sev | area | device + lang | exact steps | expected (spec) | actual | evidence |
|---|---|---|---|---|---|---|---|
| Q07-74 | MAJOR | Needs your eye / E1 wording | desktop 1568, en (ur not checked) | A Counter, Sana: close 4 shifts counted −499, +500, −1,999, +2,000 (10:04–10:06). Owner → Branch A → Home → Needs your eye. Second way: Leakage → Cash per shift (correct there). | §3.6 E1 "A counted shift has a difference"; §8 plain words, the desk's wording; R5 same meaning everywhere. Leakage says "Extra Rs 2,000". | "Cash short Rs 2,000 · Urgent · Sana shift · −2,000", "Cash short −Rs 1,999 · Check · −1,999", "Cash short Rs 500 · Check · −500". An **over** is called short. A real short reads "Cash short −Rs …" (double negative), and the amount column is negative for both. `owner_view.e1 = 'Cash short {rs}'` is filled with the signed `variance_minor` (Home.tsx:318). The fixture shot shows the same double negative ("Cash short -Rs 2,400 … -2,400"). | page text 10:18; API rules 10:07:12 (variance_minor +200000 / −199900 / +50000); Leakage text 10:18 |
| Q07-75 | MAJOR | Leakage / Cash per shift layout | 390 + 800, en + ur (shots); 1280 / 1920 fine | /shots/ owner-normal-leakage-en-phone-390, -ur-phone-390, -en-tablet-800, -ur-tablet-800 → Cash per shift. | §8 phone-first; rules: no overlap or cut text, ≥ 14 px; "Leakage figures drill down to their evidence". | The name ("Bilal A.", "Hina S.") is drawn over the time range ("9:00 AM–1:05 PM"), and the "Short Rs 2,400" / "Exact" chip over the second detail line. In Urdu the chip covers "waiting". Unreadable at both sizes. The audit passes because the text doesn't overflow the page, it overlaps. | crop of owner-normal-leakage-en-phone-390.jpg y 1500–1800; tiles of the 4 shots |
| Q07-76 | MAJOR | Void value evidence + count (deal) | desktop, en | A Counter: T5 → Family deal → Send → Print check bill (10:11) → Remove → Family deal (desk still offers a free removal, see Q-13). Owner → Leakage (13 Dec) → Void value. Second way: Home → "Void after the bill printed · 8 times". | §3.4 void evidence one row per voided line with its label; E6 line-aware (N-5); "Leakage figures drill down to their evidence". | 4 rows at 10:11: **"— × 1 · 3,800"**, "Soft drink × 2 · 0", "Naan × 4 · 0", "Chicken Karahi × 1 · 0". Count 8 "times" for 5 removals (4 single lines + 1 deal). The deal's own row has no name. Value is right (6,950). | API leaks 10:12 (evidence list); UI text + screenshot 10:33; doc 10:11:54 void 6,950 (8) |
| Q07-77 | MINOR | cloud API validation | API | Owner token: `GET /v1/admin/owner-view/branches?business_date=2026-02-30` (also 2026-12-32, 2026-13-40). | §9 C-7 "None becomes a 500"; bad input → 400 VALIDATION_FAILED (14-12-2026 does get 400). | 500 INTERNAL_ERROR for all three (pattern-valid, impossible dates). /sales with from=2026-02-30 gives 400 correctly. | API probes 10:28 (P3, feb30, dec32) |
| Q07-78 | MINOR | Home summary on a new day | desktop, en; owner-a | A opens 14 Dec (10:24), 2 sales by 10:31. Owner-a / owner → Branch A Home. | Q07-41 "Usual Rs 0 is a usual"; §8 every sentence true. A has 4 baseline Mondays (shown below). | Strip "Rs 1,044 so far · **first Monday here** · no comparison yet · all clear". Hero "no usual yet", then "Rs 0 · Usual = 16, 23, 30 Nov, 7 Dec" right under it. The usual at 10:31 is Rs 0 (Mondays start 11 AM), which is still a usual. | owner-a page text 10:32; owner A Home text 10:25 |
| Q07-79 | MINOR | Branch C (synced, no day) tabs | desktop, en | Owner → Branch C → Sales, then Leakage. | §21 Q07-19: the freshness line **and** content on every tab; §8 "A missing value shows — with a reason". | Strip "No days yet · hub connected, last heard 9:44 AM" is there, but the Sales and Leakage bodies are completely empty (innerText ""), with no range chips and no empty state. Home has "No data from this branch yet". | page text 09:44 (3 tabs); screenshot ss_3703o0akm |
| Q07-80 | MINOR | chart "Now" caption | desktop + shots | A Home at 09:42 (last sale 05:37), at 09:48 (after a 09:47 sale), at 10:17; the not-live state (09:52); shots not-live / needs-reset / earlier-hub / day-2. | Q-4 ruling "'Now' sits at the now dot"; §8 a stale figure never shown as live. | 09:42 axis "11 AM … 6 AM / Now". 09:48 "… 10 AM / Now". 10:17 "… 11 AM / Now". The axis ends at the last sale's hour, not now. "Now" is also printed on not-live, needs-a-Reset, earlier-hub and a **closed** day 2 (shots). | page text 09:42, 09:48, 09:52, 10:18 (ur "ابھی"); 4 phone shots |
| Q07-81 | MINOR | zero day / empty splits | desktop, en | Branch B (14 Dec, empty closed session) → Home, Sales. Second way: A 14 Dec at 10:24 (0 bills). | §8 "A missing value shows — with a reason"; "Each chart has one sentence"; Q07-73 ruling hides Rs 0 splits. | Home "Average bill **0** · net sales ÷ bills" (0 ÷ 0). Sales "Average bill · Rs 0". Sales keeps three empty cards with titles only ("Order type", "Money by how it was paid", "Payments taken by staff"). Sales by hour has no sentence. Same "Average bill 0" on A at 10:25. | B page text 09:44; screenshot ss_0748nre5v; A Home 10:25 |
| Q07-82 | MINOR | cash difference reason words | desktop, en | Shift 2 closed with reason "I may have miscounted" (desk). Owner → Leakage → Cash per shift. | §8 "shared figures use the desk's wording". The desk and manager desk say "I may have miscounted" (ShiftClose.tsx:393 maps `count_again`). | Owner shows "· **Count again** · Sign-off waiting". `labels.ts:54` takes `shift.r.count_again` ("Count again") without the desk's override. | Leakage text 10:18; manager desk request text 10:08 |
| Q07-83 | MINOR | phone header (shots) | 390, en + ur | /shots/ owner-*-home-en-phone-390, owner-day-2-home-ur-phone-390. | No cut text; every card readable as a screenshot (branch, date). | Branch name cut: "Main Bouleva…" (en), "… Boulevard" (ur day 2). Date chip wraps "Today · 11 / Dec". Day-2 chip splits the DR number: "Sat 5 Dec · DR- / 0337" (en) and "DR- · Sat 5 Dec 0337" (ur, bidi garbled). Pills wrap "as of 2:31 / PM", "Day closed · 2:31 / PM", "up to 2:31 / PM". | owner-busy-home-en-phone-390, owner-day-2-home-en/ur-phone-390, owner-not-live-home-en-phone-390 |
| Q07-84 | MINOR | Urdu layout (shots) | 390 + 800 + 1920, ur | /shots/ owner-normal-sales-ur-phone-390; hub-normal-home-ur-phone-390; owner-normal-leakage-ur-phone-390; owner-busy-home-ur-phone-390 / -desk-1920. | RTL with LTR numbers; no cut text. | (a) Hour axis labels ("9 AM … 4 PM") are clipped at the bottom by the caption line. (b) Hub footer "مالک ایپ پر یہی اعداد دیکھتا ہے۔" runs off the right edge (first letter cut); "2:31 PMتک" has no space. (c) Shift time range shows reversed: "1:05 PM–9:00 AM" for 9:00 AM–1:05 PM. (d) "Rs" and the amount split across lines ("… عام پورا دن Rs / 6,150"); "Rs9,840" has no space. (e) "waiting" left in English. | crops of the 3 shots; tiles |
| Q07-85 | MINOR | layout audit fixtures (test quality) | shots | /shots/ owner-earlier-hub-home-en-phone-390, owner-day-2-home-en-phone-390, owner-not-live-home-en-phone-390; INDEX. | §21: the audit covers "every screen and main state". §3.6: earlier hub drops E2/E7. §8: a picked day-2 session has no usual comparison. | Fixtures contradict the spec: the earlier-hub shot shows "2 payments to check" (E2) and "Table 9 open too long" (E7) plus Open now; the day-2 (picked 2nd session, closed) shot shows "↑ 10% above a usual **Friday**" for **Sat** 5 Dec, plus Open now and "Now"; not-live says "offline since 2:22 PM" but "figures as of 2:31 PM". Not covered: cards with different dates (the new Q07-65 state), Sales / Leakage with no data, a Rs 0 day. | shots listed; INDEX.html |
| Q07-86 | NIT | items table | desktop (live) + shots, en + ur | Sales → Items (13 Dec, 7 days). | §8 plain words. | Item and category run together: "Chicken KarahiMains · Sold 53", "DaalMains · Sold 22". In Urdu the category comes first: "RiceChicken biryani". "All 13 items ·" ends with a dangling separator. | page text 09:43; owner-normal-sales-en/ur-phone-390 |
| Q07-87 | NIT | Rs and spacing on cards / KPIs | desktop + shots, en + ur | All branches cards; Home KPI tiles. | §8 "Leaks are shown in Rs". | Card "Total leakage 3,999" and KPI "Total leakage 3,999" have no Rs, while the combined line has "Total leakage Rs 3,999". Card "Live ·9:41 AM" has no space after the dot. | page text 09:41; shots all-branches |
| Q07-88 | NIT | caption punctuation | desktop + shots | Sales by hour caption; Needs your eye "N more". | §8 plain words. | "Usual Sunday ( 15, 22, 29 Nov, 6 Dec )" has spaces inside the parentheses, and at 390 the ")" wraps alone onto a new line. "52 more" sits flush on the card edge. | page text 09:43; owner-normal-sales-en-phone-390; owner-busy-home-en-phone-390 |
| Q07-89 | NIT | All-branches strip when all closed | desktop, en | A closes 13 Dec (10:23) while B's 14 Dec is closed → All branches Today. | Q07-42 ruling: the strip says "Day closed" after a close. | "3 branches · Rs 84k · 6 things to look at": no closed wording, although with A live it said "· 1 day closed". | page text 10:24 |
| Q07-90 | NIT | sign-in page direction (01a, owner app entry) | desktop, pos-lang=ur | Signed-out owner app with Urdu chosen. | Phone-first en / ur, RTL. | The sign-in page is `dir=rtl` with English strings: ".follows Every branch" and right-aligned English. The owner view itself is fine. | screenshot ss_6359ir0jp |

## 4. Re-test of round 3 findings and earlier items
| id | was | now | evidence (exact steps, then a second way) |
|---|---|---|---|
| Q07-63 | BLOCKER | **FIXED** | Sales → Pick dates 9 Dec: "Payments taken by staff · Sana Rs 49,590" = methods 32,200 + 17,067 + 323. Second way: 7 days 378,737 = staff; after a live cash refund (10:09) staff 76,900 = methods; closed 13 Dec Sana 83,652 = Z. |
| Q07-64 | BLOCKER | **FIXED** at 1917 / 1568 (other sizes only from the audit shots) | Home: wheel 10 + 30 ticks reached the footer (`.pos-content ov-content` sh 2045 / ch 1079). Home / Page Down / End keys work. Sales 7 days reached Categories (scrollTop 1352 = max). Leakage 7 days reached "Waste by stock item" (986 = max). Second way: owner-a Home and the C tabs. Header and strip still scroll away: see Q07-58. |
| Q07-65 | BLOCKER | **FIXED** | 09:41 with B on 14 Dec and A open on 13 Dec: card A "Sun 13 Dec · Live · Rs 75,856 · ↑7% above", B "Mon 14 Dec · Day closed", page "Each branch on its own business date", combined 75,856. Second way: Yesterday = A 12 Dec 57,894 + B 13 Dec 4,782. After the day change: A 13 closed + B 14 (dates labelled); after A opens 14 Dec: "Mon 14 Dec · today", Yesterday 88,434. Urdu the same. |
| Q07-66 | MAJOR | **FIXED** | First sale after ~4 h quiet (Token 33, 09:47): API as_of 09:47:35 = last push, not_live null. Second way: after the Reset on the original (09:59:20), the first push at 09:59:45 gives Live, as_of 09:59:45, 76,900. Also after the Reset on the replacement. |
| Q07-67 | MAJOR | **FIXED** | Key refused A 09:48:44; at 09:51:42 hub_offline. Strips on Home, Sales Today, Sales 7 days and Leakage 7 days all read "Not live · as of 9:48 AM" under the banner. Second way: Yesterday (closed range) reads "Closed · as of 11:30 PM" with no banner. Hub tile "Key refused · last sent 9:48 AM", Reset disabled "A reset can't fix a refused key." |
| Q07-68 | MAJOR | **FIXED** | Token 35 send-pay-later → check print 10:01 → remove Daal Mash: doc 10:01:47 void 1,350 (3), after_print 3, while the bill is open. Second way: remove the last item (bill cancelled): void 3,150 (4); the cancelled bill keeps its voids. Q-13 still open on the desk (free removal after print). |
| Q07-69 | MAJOR | **FIXED** | Backup 09:52:49 → sale → restore 09:53:33 → Reset on the replacement (gen 2) → back to the original 09:55:55. Until 09:58:33 "Live · 9:55" (3-min rule). At 09:58:56 one banner, "Not live · The branch hub needs a Reset (was it replaced?)", time held at 9:55 AM, no earlier-hub wording on the running day. Second way: Urdu card "لائیو نہیں · 9:55 AM سے · ری سیٹ چاہیے". After the Reset on the original, the card shows earlier_hub + as_of null for 25 s until the first push (accepted, Q-15). |
| Q07-70 | MINOR | **FIXED** | 09:41: combined "as of 9:41 AM" = live A (B closed 5:38). Second way: all closed (10:24) "as of 10:23 AM" = newest close; Yesterday "as of 10:23 AM". |
| Q07-71 | MINOR | **PARTLY** | Card in needs-Reset: "Not live · since 9:53 AM · Needs a Reset · Rs 76,900 · no comparison for an unclosed day" (fixed). But A Home at the same moment shows "↑ 9% above vs a usual Sunday by 9:30 AM" and "↑ 3.1× usual", so card and Home still disagree (R5), now the other way round. |
| Q07-72 | NIT | **FIXED** | Hub owner page footer "Sun 13 Dec · as of 9:45 AM" (no leading separator). Second way: the hub-normal-home shots (en, ur) have no leading dot. |
| Q07-73 | NIT | **FIXED** (see Q07-81 for the Sales tab) | B Home 14 Dec: no Rs 0 order types or service charge, no "compared at the same time of day". Second way: A 14 Dec Home shows only "Takeaway · 100%". |
| Q07-19 | MINOR | **PARTLY** | Today card and every C tab: "No days yet · hub connected, last heard 9:41 AM". But the **Yesterday** card says "Sun 13 Dec · No day open on this date" (09:42 and again at 10:24). The API gives C a business date it never had (`2026-12-14` today, `2026-12-13` yesterday, business_day_id null), and the card prints it ("Mon 14 Dec"). Sales / Leakage tabs are empty (Q07-79). |
| Q07-58 | MINOR | **STILL FAILS** | Row jump E7 "Table T4" (10:18): the content area scrolls (scrollTop 644) while the shell and side nav stay (document scrollTop 0). But the branch header and the freshness strip scroll away (strip top −571), and the marked row lands at the bottom edge. Only `.ov-tabs` is sticky. The ruling keeps "the shell, branch header and strip" in place; §8 "Freshness is always visible". Second way: wheel to the bottom of Home: only the tabs remain. |
| Q-8 | Q | **FIXED** | Urdu Home strip "لائیو · ⁨10:17 AM⁩", footer "⁨Branch A⁩ · ⁨Sun 13 Dec⁩ · ⁨10:17 AM⁩ تک", chips "آج · ⁨13 Dec⁩". Second way: All branches Urdu: 38 isolates, cards and combined line isolated. |
| Q-11 | Q | **FIXED** | "Busiest hour so far: 4 AM–5 AM, Rs 33,408 (usual Rs 0)." Second way: 9 Dec "8 PM–9 PM, Rs 12,301 (usual Rs 2,028)". |
| Q-12 | Q | **PARTLY** | As Q07-19. |

## 5. Scenario coverage (what each step covered; result)
| step | scenario | result |
|---|---|---|
| 1 | Re-tests above, each with a second way | 10 FIXED, 3 PARTLY, 1 STILL FAILS (§4) |
| 2 | 88 shots: every phone 390 shot en + ur (22) tiled and read; tablet 800 leakage en / ur and all-branches ur; desk 1280 leakage en; desk 1920 busy-home ur and normal-home en; 6 crops at full resolution | FAIL: Q07-75, 83, 84, 85, 86, 88 |
| 2 | Shots vs the C frames | NOT RUN frame by frame (time). Checked against the rules: ≥ 14 px, overlap, cut text, RTL, one banner (one banner holds in every state shot) |
| 3 | E1 at 499 / 500 / 1,999 / 2,000 (−, +, −, +) | PASS on severity: none / medium / medium / high. FAIL on wording: Q07-74 |
| 3 | E4 at exactly Rs 1,000 (999 + 1; usual 214) | PASS (medium; round 3 had the 999 negative) |
| 3 | Return + cash refund on a paid bill | PASS: Sales 76,900 = X net after credits; Cash in − out; staff = methods; reopen 521 once, return 0 |
| 3 | Reopen of a paid, printed bill → E6 | PASS: "Bill reopened · 1 time · 521" (E6 reopen, medium) |
| 3 | Deal removed after a check print | FAIL: Q07-76 (counted; label and count wrong) |
| 3 | Comp → undo → re-comp | PASS: Free items 3,900 (2), Chicken Karahi counted once |
| 3 | Wallet verify → E2 | PASS: 3 → 2 (high, oldest 6:04 PM) → 0; fresh Easypaisa → E2 medium (oldest 10:16) → verified → gone |
| 4 | Clear A's guards in the UI | done: T4 cash, #21 card, T6 Rs 0, shift exact 8,868, 4 sign-offs, carry paid-not-made food, kitchen tick, card slip 8,059 |
| 4 | Close A 13 Dec → cards / Yesterday / 7 days / Home, en + ur | PASS (DR-0038 = owner), NIT Q07-89 |
| 4 | Open A's next day (14 Dec) | PASS: "Mon 14 Dec · today", Yesterday 13 Dec for both branches, G-8 Yesterday card on A Home; FAIL Q07-78 |
| 5 | Money ledger rows from round 3 | PASS (§2) |
| 5 | Privacy greps (panel A and B, owner API, owner DOM) | PASS (§6) |
| 5 | Restore drill (Q07-47) | PASS: needs_reset at the first stale push (09:54:24), Not live "needs a Reset (was it restored?)" |
| 5 | Forced not-accepted doc (Q07-51), isolated with no further activity | PASS: Live (older as_of 10:24:56) for ≤ 5 min → "Not live · Data delayed" at 10:30:56 → recovered by the next sale 10:31:56. See Q-17 |
| 6 | 40 combinations | §6b |

## 6. Attack techniques
| technique | attempts | bugs found |
|---|---|---|
| Boundaries | E1 at 499 / 500 / 1,999 / 2,000 (both signs); E4 at exactly 1,000; E15′ at exactly 5:00 (no fire at 10:30:09) and 6:00 (fires 10:30:56); E2 medium vs high; impossible calendar dates; 32-day and inverted ranges; duplicate `from` | Q07-74, Q07-77 |
| Money | Cash with change (600 → 78, 5,000 → 611); card; Easypaisa; Rs 1 discount; reopen + cash refund; comp cycle; deal removal; cancelled bill; X / Z / Food cost cross-checks | Q07-76 |
| Time | First sale after a 4 h quiet; close past midnight; open the next business date; Yesterday on both sides of the change; the 3-min hub_replaced edge | Q07-78, Q07-80 |
| Sync failures mid-action | Key refused; backup → sale → restore; Reset on the replacement; back to the original; Reset on the original; forced reject with and without later activity | Q07-71 (partly) |
| Races | Payment just before a tick; Reset while the old open doc is held (25 s earlier-hub window) | 0 |
| Permissions | owner-a after the day change: 1 card, B home / days / sales → 404 BRANCH_NOT_FOUND, no B id in any body; C day reads → 404 BUSINESS_DAY_NOT_FOUND | 0 |
| Privacy | Typed shift notes "QA4 E1 …", card code QA4C21, wallet txn "QA4TXN 03009998877"; seeded Kamran Akhtar / 03001234567 / LEA 4471 / Zainab / wallet refs. Panel grep A (39 cloud docs 344 KB, hub docs 317 KB, last pushes) and B: CLEAN. Owner API, 9 reads (94 KB), 23 patterns: 0 hits. Owner DOM + title + URL on 13 Dec Leakage / Sales / Home: 0 hits | 0 |
| Input and display | Every phone / tablet shot; Urdu Home and All branches live; zero-value day; C empty tabs; long deal | Q07-75, 79, 81, 83, 84, 86–88, 90 |
| Navigation | Row jumps (void, E7); range chips; pick dates; deep link with range=custom; reload after language change | Q07-58 still |
| Consistency | Needs your eye vs Leakage cash; card vs Home in needs-Reset; strip vs banner; owner vs X / Z / Food cost; staff vs methods; hours / order type vs Sales | Q07-74, Q07-71 |

## 6b. Hostile free pass (40 combinations)
| id | combination | result |
|---|---|---|
| HP01 | A open 13 Dec × B closed 14 Dec × All branches Today | PASS (own dates, labelled) |
| HP02 | Same × Yesterday | PASS (A 12 Dec, B 13 Dec) |
| HP03 | Same × Branch C card | FAIL Q07-19 (invented date; "No day open" on Yesterday) |
| HP04 | A closes 13 Dec while B is on 14 Dec | PASS (dates labelled, page date empty) |
| HP05 | A opens 14 Dec → page date | PASS ("Mon 14 Dec · today") |
| HP06 | Yesterday after the change × combined total | PASS (88,434) |
| HP07 | Combined "as of" × every card closed | PASS (newest close, 10:23) |
| HP08 | All-branches strip × every card closed | NIT Q07-89 |
| HP09 | New day < 60 min × Home Yesterday card (G-8) | PASS (Sun 13 Dec · DR-0038 vs a usual whole Sunday) |
| HP10 | owner-a × after the day change | PASS (only A) |
| HP11 | open_as_of × first sale after a 4 h quiet | PASS |
| HP12 | open_as_of × first push after a Reset | PASS |
| HP13 | Set-aside open doc × < 5 min quiet | PASS (Live with the held as_of 10:24:56) |
| HP14 | Set-aside × > 5 min quiet | PASS ("Data delayed" at 10:30:56) |
| HP15 | Set-aside × still no change | QUESTION Q-17 (stays delayed) |
| HP16 | Set-aside × next sale | PASS (recovers at the next tick) |
| HP17 | Key refused × Sales / Leakage range strips | PASS |
| HP18 | Key refused × closed range | PASS ("Closed", no banner) |
| HP19 | Restore (needs Reset) × card comparison | PASS (none) |
| HP20 | Restore (needs Reset) × Home comparison | FAIL Q07-71 |
| HP21 | Replaced hub × banner count | PASS (one) |
| HP22 | Replaced hub × time | PASS (held at 9:55) |
| HP23 | Reset × first 25 s | note (earlier_hub, as_of null until the first push; Q-15 accepted) |
| HP24 | Scroll container × wheel / Home / PgDn / End × 3 tabs | PASS |
| HP25 | Scroll container × row jump (E7) | FAIL Q07-58 |
| HP26 | Row jump × evidence on another tab (void) | PASS (marked row, header kept: page fits) |
| HP27 | After-print removal × open takeaway | PASS |
| HP28 | After-print removal × cancelled bill | PASS |
| HP29 | After-print removal × deal | FAIL Q07-76 |
| HP30 | E4 × exactly Rs 1,000 | PASS |
| HP31 | E1 × four boundaries × both signs | PASS severity / FAIL Q07-74 |
| HP32 | E2 × partial verify | PASS (count and oldest update) |
| HP33 | E2 × fresh payment | PASS (medium) |
| HP34 | Reopen + cash refund × staff = methods | PASS |
| HP35 | Reopen + refund × Returns kind | PASS (counted once as reopen) |
| HP36 | Comp → undo → re-comp × Free items | PASS |
| HP37 | Hidden zero splits × B 14 Dec Home / Sales | PASS Home / FAIL Q07-81 Sales |
| HP38 | Hidden zero splits × A 14 Dec (takeaway only) | PASS |
| HP39 | Impossible business_date × /branches | FAIL Q07-77 |
| HP40 | business_date + previous=true | QUESTION Q-18 |

## 7. QUESTIONS (not filed as bugs)
- **Q-17 Set-aside doc on a quiet branch.** After a rejected open doc, the hub retries only on a new hash (v0.9.6). With no further sales, A stayed "Not live · Data delayed" until the next sale (set_aside still 1 at ≥ 10:31). The figures were 4 min old, and a retry would have been accepted. Should the hub also retry a set-aside doc on a timer, or is "delayed until the next change" intended?
- **Q-18 `business_date` + `previous=true`.** `/branches?business_date=2026-12-14&previous=true` returns 14 Dec and ignores `previous`. Should it give 13 Dec, give 400, or ignore it? The client doesn't send both today.
- **Q-19 Removed deal parts in Item sales (cross-module 08).** After the T5 deal was removed, Food cost 13 Dec lists "Soft drink 2 · Rs 300" and Naan 12 (the deal's 4 included), and the owner mirrors Food cost exactly. Is selling food that was removed before payment right for Food cost? 07 follows Food cost by ruling.
- **Q-20 Desk notes (cross-module 05 / 02b), seen while testing.**
  - After a check print, "Remove" is still free with no void: takeaway and the dine-in deal. Q-13 ticket not done.
  - The remove dialog says "Bill goes from Rs 2,088 to Rs 288" when the only item is removed.
  - On a reopened paid bill, the dialog says "Not paid yet, so no refund".
  - The refund bill shows as "Token 0".
  - "Gave back" shows a red "This bill is already closed" although the refund went through. X / Z then say "full refunds 3" for one refund and two cancellations.
- **Q-21 Order-type bill counts.** On 13 Dec after the reopen, `order_type` bills are 1 + 34 + 3 = 38 while Sales bills = 37 (= X). The owner screens don't show the per-type bill count, so nothing visible is wrong today. Intended?

## 8. Not tested + why
- **Live 390 / 800 / 1280 windows:** Chrome runs with the side panel and the window can't be resized. Sizes come from the audit shots only.
- **Frame-by-frame comparison with /design/ C frames:** time. The shots were checked against the rules (size, overlap, cut text, RTL, one banner, card readable) instead.
- **Urdu text review:** out of the kit's scope. Untranslated words and the bidi problems are still logged.
- **Refused-mode cut, cloud stop / start, empty-hub drill, cut during the day close, payment during a tick, Reset double tap, token expiry with a page left open:** time. Round 2 / 3 covered most of them.
- **Hub owner page after the day change, hub page in Urdu, Hina on C, C / B hub owner pages, cashier / order-taker on the owner page:** time.
- **E1 / Needs your eye in Urdu:** the Q07-74 wording was seen in English only.
- **Day 2 on the same date:** can't be reached after 04:00 (Q-16).
- **Pure "Return" path:** the desk only refunds paid food through Reopen, so the `return` kind (credits not named by a reopen) had no live case. Round 3 covered the seeded 9 Dec return.

## 9. Leftover test data on the hubs
- **Hub A, generation 3, original folder:**
  - **13 Dec is closed as DR-0038:** Rs 83,652 / 41.
    - Tokens 33 (cash 522) and 34 (cash 522, 600 given).
    - Token 35, cancelled after the check print.
    - Token 36: discount Rs 1, reopened, refunded 521 cash; the desk now calls it "Token 0".
    - T5: Family deal removed after the check print.
    - T6: Chicken Karahi comped, undone, re-comped; closed at Rs 0.
    - T4: cash 4,389 (5,000 given).
    - #21 (PRIV order): card 1,890, code QA4C21.
    - Token 37: Easypaisa 473, txn "QA4TXN 03009998877", verified.
    - All wallets verified.
    - 5 Sana shifts with differences −499 / +500 / −1,999 / +2,000 / 0. Notes "QA4 E1 …"; all signed off by Nadia.
    - Card slip 8,059. Paid food not made (T6, Token 37) carried.
  - **14 Dec is open:**
    - Sana's shift open (float 8,868).
    - Tokens 1 and 2 (Daal Mash, cash 522 each).
  - Backups `state/backups/A-20261214-045249.sqlite` and the replacement folder `A-restored-20261214-045333` stay on disk.
  - Key restored, internet up.
- **Hub B / C:** unchanged (B 14 Dec closed empty; C no days).
- **Sessions left signed in:**
  - Sana on A Counter (my working tab).
  - Nadia on the A Manager desk origin.
  - Imran on hub A admin (:3702).
  - The owner and owner-a tabs I opened are closed. Their tokens were tab-scoped, and refresh tokens were not revoked.
- **Language:** the owner-app origin is back on English (pos-lang=en).
