# Q07 Owner View — QA round 2 report
Build build/07-qa1-fix @ ec35776229d5 · spec 07 v0.9.5 · tested 2026-12-14 01:24–02:30 PKT (business date 13 Dec still open on hub A, so the whole run sat across midnight) · Chrome, owner app :4700 (owner + owner-a), hub A admin + owner page :3702, A Counter :3701, A Manager desk :3702/staff, B Counter :3711, C desk :3721, control panel /control (every helper pressed by me through the panel's own /control/run).

## 1. Verdict
**FAIL.** One new BLOCKER (Q07-51: a single not-accepted open doc freezes today's figures on the owner app while it keeps saying "Live") and Q07-1 is still a BLOCKER. A second cluster of MAJORs comes from time around midnight: after 00:00 the owner app works out "today" from the phone's calendar date, not the business date (Q07-52 to Q07-55).

| | new (Q07-51…62) | round 1, still failing |
|---|---|---|
| BLOCKER | 1 (Q07-51) | 1 (Q07-1) |
| MAJOR | 6 (Q07-52, 53, 54, 55, 56, 57) | 2 (Q07-10, Q07-11) |
| MINOR | 4 (Q07-58, 59, 60, 62) | 3 (Q07-19, Q07-25, Q07-42 strip) |
| NIT | 1 (Q07-61) | 1 (Q07-37) |

Re-test of Q07-1…50: **42 FIXED, 7 STILL FAIL, 1 partly re-tested (Q07-3), 0 regressions** (Q07-58 and Q07-57 are new defects found next to fixes Q07-4 and Q07-48).
Scenario matrix: 260 written before the run (S201–S460) → 180 PASS, 15 FAIL, 6 PARTLY, 3 BLOCKED, 3 QUESTION, 53 NOT RUN (reasons in §5 and §8). Hostile free pass: 42 combinations (§6b).

Kit state notes before the run: sync state had all hubs at generation 1 (the kit page still says C is at 3 and B has 23 seeded sessions — kit page stale, not a product issue). Hub A ended the run at generation 6 after my drills.

## 2. Money ledger (owner view vs desk X / Z / kit)
| figure × day | owner view | desk | match? |
|---|---|---|---|
| Sales + bills, all 37 closed A sessions (11-07 … 12-12) | /days list | kit table (Z) | yes, 37/37 (Σ 2,243,849 also after all drills) |
| Sales + bills, B DR-0021 (12 Dec, kit sample) | 13,723 / 9 | kit 13,723 / 9 | yes (other B days not compared one by one) |
| Sales A 13 Dec 01:30 | 31,183 / 16 | X 31,183 / 16 | yes |
| Tax lines A 13 Dec 01:30 | GST 16 % cash 3,753.60 · GST 16 % digital 161.50 · Reduced 5 % digital 27.50 | X same 3 lines | yes |
| Payments A 13 Dec 01:30 | Card 1,260 · Cash 27,214 · Easypaisa 2,709 | X same | yes |
| Unverified A 13 Dec 01:30 | 2 · 2,709, oldest 5:07 PM | X 2 (2,709) | yes |
| Open bills A 13 Dec 01:30 | T4 4,389 (502 min) · #5 2,088 (498 min) | X T4 502 min, #5 498 min | yes |
| Σ hours (incl. bucket 25 = 01:00–02:00 next day) | 31,183 | = Sales | yes |
| Sales A after Token 16 paid during the cut (01:45) | 31,705 / 17 | X 31,705 / 17 | yes (counted once) |
| Sales A 01:50 (Token 17 card 1,250 → 1,312.50) | 33,018 / 18 | X 33,018 / 18 | yes (Rs 1,313 half-up) |
| Tax lines A 01:50 | 3,825.60 / 224 / 27.50 | X same | yes |
| Comps A 13 Dec (live, Fried Fish 0.7 kg) | 2,100, Sana → Imran, reason other | X Comps 2,100 | yes |
| **Sales A 01:59 (after a not-accepted doc)** | **33,018 / 18, 2 to verify 2,709, "Live · 1:59 AM"** | **X 34,039 / 20, unverified 3 (3,182)** | **NO — Q07-51** |
| Sales A 02:00:49 after Reset | 34,039 / 20 | X 34,039 / 20 | yes |
| Sales A after restore drill (original) | 34,561 / 21 | X original 34,561 / 21 | yes |
| Sales A while "Reset on the wrong folder" (02:07) | 34,039 "Data delayed" | running original X 34,561 | NO (Q-2) |
| Sales A 02:21 (discount 999, paid 929 with 1,000) | 35,490 / 22, Cash 29,487 | X 35,490 / 22, Cash in 29,487 | yes (in − out) |
| Discounts A 13 Dec | 999, Sana → Nadia, complaint | X 999 (1) Sana / Nadia | yes |
| Tax lines A 02:21 | 4,067.17 / 258.31 / 27.50 | X same | yes |
| Sales A 8 Dec DR-0033 | 35,255 / 10 / avg 3,526 | Z same | yes |
| Payments A 8 Dec | 6,490 / 25,709 / 3,056 | Z same | yes |
| Tax lines A 8 Dec | 3,138 / 408 / 430 / 25 (total 4,001) | Z 3,138.08 / 408 / 429.50 / 25 (4,000.58) | yes (rounding half-up) |
| Cash A 8 Dec | exp 30,709 · counted 30,209 · −500 · Signed off | Z −500 (approved) | yes |
| Item sales A 8 Dec | 30,070 | Food cost 30,070 | yes |
| **Margin A 8 Dec and 13 Dec** | **100 % on every no-recipe item / category** | **Food cost: "No recipe", recipes cover 0 %** | **NO — Q07-1** |
| Sales A 5 Dec whole date | 95,060 / 27 | Z 73,739 + 21,321 | yes |
| Leakage A 5 Dec whole date | 900 (waste, Chicken (raw)) | kit 450 + 450 | yes |
| Sales B 13 Dec DR-0022 | 3,622 / 3 | Z 3,622 / 3 | yes |
| Tax lines B DR-0022 | GST 16 % cash 64 · Reduced 5 % cash 240 · GST 16 % digital 37.50 · Reduced 5 % digital 30 | Z same 4 lines | yes |
| Sales B 13 Dec DR-0023 (Day 2, my sale) | date total 4,782 | Z 3,622 + 1,160 | yes |
| Cash B Day 2 shift | −499 "Wrong change given · Signed off" | desk −499, Nadia approved | yes |
| Leakage B 13 Dec | 999 (500 + 499) | Σ negative variances | yes |
| All branches today 01:39 | 34,805 | 31,183 + 3,622 | yes |
| All branches Yesterday (12 Dec) | 71,617 | 57,894 + 13,723 | yes |
| 31-day Sales A 13 Nov – 13 Dec | 1,743,037 | Σ kit 1,711,854 + 31,183 | yes |
| 7-day leakage A at 01:35 | 6,860 for "8 Dec – 14 Dec" | Σ kit 8–12 Dec + 0 | yes for the dates shown — but 7 Dec dropped (Q07-53) |
| 28-day leakage A at 02:27 | 71,346 for "17 Nov – 14 Dec" | last 28 business dates (16 Nov – 13 Dec) = 71,498 | NO — Q07-53 |
| Leakage usual whole Tuesday / Saturday | 3,904 / 2,028 | recomputed from kit | yes |
| Usual Sunday A / B | 70,667 / 11,103 | mean of 4 / 3 kit Sundays | yes |

## 3. Findings (new)
| id | severity | area | device + language | exact steps | expected (spec rule) | actual | evidence |
|---|---|---|---|---|---|---|---|
| Q07-51 | BLOCKER | H/A | desktop 1456, en; hub 3702 | Panel "Force a not-accepted doc" A (01:57:07) → pay T1 Rs 548 on A Counter (cash 300 + card 248) → Tick A (01:58:09) → pay Token 18 Rs 473 Easypaisa → Tick A (01:59:07) → owner app Branch A Home | R7 "A bad doc never blocks the queue"; R5 "same figures everywhere"; §8 "A stale figure is dimmed with its 'As of', never shown … as live" | The rejected doc is the OPEN day's doc. It stays set aside (DOC_BRANCH_MISMATCH) through every later rebuild (hash 33ed… → 86b4…, built_seq 22158; cloud stuck at a0bf…, built_seq 22135), so nothing for today reaches the cloud. Heartbeats keep sending open_as_of = now, so E15′ never fires. Owner Home 01:59:18: "Live · 1:59 AM · Rs 33,018 · 18 bills · 2 payments to check 2,709" while desk X = Rs 34,039 · 20 bills · unverified 3 (3,182) and the hub owner page shows Rs 34,039. Hub tile: "Up to date · 0 min ago · last sent 1:59 AM · 1 days not accepted". It only recovered when I pressed Reset; otherwise §7.2 retries at boot / every 24 h — a whole service day shown wrong as "Live". | ss_9047nl0cg; panel sync 01:58:09 / 01:59:07 (set_aside 1, DOC_BRANCH_MISMATCH); panel doc A 2026-12-13 (hub vs cloud hashes); X 01:59 |
| Q07-52 | MAJOR | D/C (time) | desktop, en | At 01:35 (business date 13 Dec still open) → Branch A → Sales (or Leakage) → chip "Today" | §3.1 a day session belongs to its business date; §8 "Freshness is always visible"; "A missing value shows '—' with a reason" | Header "Today · 14 Dec", body "No data from this branch yet · Figures show here once the branch's hub sends its first day" for a branch with a live day of Rs 31,183. No freshness strip at all. URL range=today from=2026-12-14. | ss_07825fhm1; page text 01:35 |
| Q07-53 | MAJOR | D/F (time) | desktop, en | 01:35 → Branch A → Leakage → "7 days"; 02:27 → "28 days" | "7 days" / "28 days" = the last 7 / 28 business dates; §3.6 range usual = sum of per-date means for the dates shown | Windows are cut by the phone's calendar date: "7 days · 8 Dec – 14 Dec" (7 Dec dropped, 14 Dec has no day) → Rs 6,860 for 6 business dates; usual Rs 16,468 = Σ per-date means 8–13 Dec. "28 days · 17 Nov – 14 Dec" → Rs 71,346; the last 28 business dates (16 Nov – 13 Dec) total Rs 71,498. | page text 01:35 and 02:27 (range=28 from=2026-11-17 to=2026-12-14); kit sums |
| Q07-54 | MAJOR | D/K (time) | desktop + hub page, en + ur | After 00:00 with 13 Dec still open → Branch A (owner, owner-a and hub owner page) | §8 v0.9.4 "Yesterday = the previous business date"; header shows the session picker / date shown | Header chip says "Yesterday · 13 Dec" (Urdu "کل · 13 Dec") over the live open day ("Live · 1:30 AM", "so far"), while All branches calls the same day "Sun 13 Dec · today". rangeLabel.dayName compares with the browser's calendar date. | ss_23394jt7v; hub owner page text 01:40; owner-a text 01:37 |
| Q07-55 | MAJOR | H/K (time) | desktop, en | 01:31 Branch A → Sales (13 Dec); 01:36 Leakage → "Yesterday" | §3.6 "As of" = the data's time; stale or closed state must be true (§8 "never shown … as live" works both ways) | Status strip "Closed · as of 1:31 AM" over the open session. Leakage "Yesterday · 13 Dec" says "Closed · as of 1:36 AM" while the same page lists Sana's shift "Still open since 5:07 PM" and live "To verify Rs 2,709". Same on 7 days (range includes the open day) at 01:35. | ss_69235eqve; page text 01:31, 01:35, 01:36 |
| Q07-56 | MAJOR | C/D | desktop, en + ur | B after Day 2 opened → B Home with no day picked (01:39); again after Day 2 closed (02:09) | §8 v0.9.4: Home without a picked session = the whole business date; a picked session alone says so | Figures are the whole date (Rs 3,622 = DR-0022 + Day 2 Rs 0; later Rs 4,782 = 3,622 + 1,160) but the page also shows "2nd day on this date · The first day on 13 Dec is DR-0022. These figures are for this day only." and the strip "Closed · 13 Dec · DR-0023 · nothing can change" names only DR-0023. The owner is told Rs 4,782 is Day 2's money; Day 2 took Rs 1,160. | page text B 01:39, 02:09; ur text 02:28 |
| Q07-57 | MAJOR | H/K | desktop, en | Panel "Start a brand-new EMPTY hub" A (02:09:55, gen 5) → Tick → All branches; Branch A Home | §5.4 earlier-hub rows carry the "From an earlier hub" label; an earlier-hub open session "Not closed (earlier hub)"; §8 state words must be true | Home is right ("From an earlier hub · Not closed (earlier hub)", no Live), but its strip says "Sun 13 Dec closed · Rs 34,561 · 51 % below a usual Sunday · all clear" under "no comparison for an unclosed day". The All-branches card says "Closed · Rs 34,561 · all clear" with no earlier-hub mark: the owner sees Branch A closed in the middle of service. | All branches text 02:10; Home text 02:10 |
| Q07-58 | MINOR | L/K | desktop 1456, en | Branch A Home → tap "2 payments to check" (or any row whose target scrolls; also "Not live" row) | Each row lands on its evidence, highlighted (A2); layout must stay usable | Highlight works (Q07-4 fixed) but the jump scrolls the `.pos-page--fit` container (scrollTop 299): the whole shell moves up, the branch header, session chip and status strip leave the screen and a blank band appears under the clipped sidebar. | ss_3830sqh10, ss_4878t94nl, ss_6660jci9k; DOM scrollTop |
| Q07-59 | MINOR | L/J | desktop, en | owner-a: `#/dashboard/<A>?tab=home&day=<B's business_day_id>` (same for any bookmarked day id that no longer exists) | §8 "A missing value shows '—' with a reason"; 404 BUSINESS_DAY_NOT_FOUND is a state, not a network failure | API 404 BUSINESS_DAY_NOT_FOUND; UI "Couldn't load this day · Your phone couldn't reach the owner app. Nothing is lost at the branch. Try again". | owner-a page text 01:38 |
| Q07-60 | MINOR | H | hub 1568, en | During Q07-51 → hub admin home | §7.4 tile states: "N days not accepted" is a problem state | Tile reads "Up to date · 0 min ago · last sent 1:59 AM" and under it "1 days not accepted" (plural for one). "Up to date" next to a refused day contradicts it. | hub tile text 01:59:30 |
| Q07-62 | MINOR | H | hub 1568, en | Restore drill: hub on the replacement folder or back on the original (status reset_required) → hub admin home | §7.2: reset_required → "Hub banner: 'Owner sync was reset by another hub or a restore. Press Reset if this is the branch's hub.'" | Only the tile line "Reset required · last sent 2:00 AM"; no banner text anywhere on the admin home. | ss_8847macyp; tile text 02:01:48 |
| Q07-61 | NIT | K/F | desktop + hub, en | Branch A Home today (no leakage yet) | §8 "Leaks are shown in Rs"; every number has a comparison | Total leakage tile shows "0" (no Rs) with a green chip "↓ 0.0× usual". | Home text 01:30 |

Round 1 findings that still fail are in §4 with their evidence (Q07-1, 10, 11, 19, 25, 37, 42).

## 4. Re-test of round 1 (Q07-1 … Q07-50)
First attempt = round 1's exact steps; "second way" = a different path to the same rule.

| id | round 1 | result | evidence (exact steps, then second way) |
|---|---|---|---|
| Q07-1 | BLOCKER margin | **STILL FAILS** | 8 Dec → Sales → Items: Family deal, Fried Fish, Karahi, Lassi, Kheer and every category "100 %" under "Unreliable — recipes cover 0 %". Second way, 13 Dec: only "Partial" items (Karahi, Naan, Mutton Karahi) get "—"; Daal Mash, Seekh Kabab, Soft drink, Lassi, Special Karahi show 100 % while hub Food cost lists them "No recipe · Menu cost Rs 0" (API cost_minor 0, uncosted_units 0). |
| Q07-2 | BLOCKER People scope | FIXED | owner-a People: 7 Branch A staff, no Hina / B / C. Second way: /v1/admin/staff has no B/C ids; staff?branch_id=B → 404; branches/B, branches/C → 404. |
| Q07-3 | MAJOR clock usual | PARTLY RE-TESTED | Label rounds down ("by 1:30 AM" 01:30–01:44, "by 2:00 AM" at 02:02) and equals the API usual; card = Home = hub page % at the same minute (56 % 01:30; 51 % 02:18). The intraday drift path can't be reached after midnight (the usual is the whole day). |
| Q07-4 | MAJOR E2 tap | FIXED | Tap → Leakage, To verify card `is-hl`, scrolled into view. Side effect: Q07-58. |
| Q07-5 | MAJOR DR-0030 Sales | FIXED | Picked DR-0030: Home 21,321 / 9; Sales "Sat 5 Dec · whole date (DR-0029 + DR-0030)" 95,060 / 27; Leakage 900 whole date. |
| Q07-6 | MAJOR header chip | FIXED | Picked 5 Dec → 7 days: header "7 days · 8 Dec – 14 Dec" (follows the chip; the dates themselves are Q07-53). |
| Q07-7 | MAJOR range usual | FIXED | 31 days by day: "Not enough history yet" only 13–20 Nov (0–1 same-weekday dates); 21 Nov onward has a usual. |
| Q07-8 | MAJOR sign-off | FIXED | 8 Dec "Don't know · Signed off" (Z approved). Second way: live B shift −499 approved by Nadia → "Wrong change given · Signed off". |
| Q07-9 | MAJOR item counts | FIXED | "Includes 8 on open bills (not yet charged)"; Mutton Karahi on T4 counted with Rs 0 and "—". |
| Q07-10 | MAJOR signed-out token | **STILL FAILS** | owner-a signed out 01:39; old access token → 200 on branches, days, home, sales, leaks and /v1/admin/staff (exp 58 min away). Only the refresh token is revoked (401 REFRESH_TOKEN_INVALID). |
| Q07-11 | MAJOR stale page | **STILL FAILS** (second way) | Home now re-reads (31,705 → 33,018 by 01:50:22 without reload). All branches does not: loaded 01:44:59 during the cut, still "1 not live · A Not live · Hub offline · B Live · 1:44 AM · Rs 34,805" at 01:46:34 and 01:47:21 (tab visible) while the API had A live at 31,705 from 01:45:21. |
| Q07-12 | MAJOR Back | FIXED | Back: kind → Leakage → Sales; Forward works; kind / tab / day in the URL. |
| Q07-13 | MINOR zero rows | FIXED | Desktop zero rows label left / "None" right; 391 px en + ur audits: no overlap, no text < 14 px. |
| Q07-14 | MINOR "None today" | FIXED | "None" on past days. |
| Q07-15 | MINOR approver split | FIXED | 8 Dec void "Approved by Imran 250 · No approver 250". |
| Q07-16 | MINOR void help | FIXED | Help names voids after the bill was printed. |
| Q07-17 | MINOR waste name | FIXED | 5 Dec "Chicken (raw) 900". |
| Q07-18 | MINOR All-branches card | FIXED | "Sun 13 Dec · today", "Live · 1:39 AM" per card, hero "as of 1:39 AM". |
| Q07-19 | MINOR Branch C | **STILL FAILS** | C card "No day open on this date" for a branch that never traded (C page: "No data from this branch yet"; commit a6c21d9a promised "Not synced yet"); C page still has no freshness line. |
| Q07-20 | MINOR Yesterday dates | FIXED | B Yesterday card "Usual = 28 Nov, 5 Dec". |
| Q07-21 | MINOR 7-day label | FIXED | "vs usual for these 7 days". |
| Q07-22 | MINOR axis | FIXED | Axis starts 11 AM (usual's first hour). |
| Q07-23 | MINOR weighed | FIXED | "Fried Fish (per kg) · 2 orders". |
| Q07-24 | MINOR Urdu date / plural | FIXED | Header "⁨13 Dec⁩" isolated; "1 چیز دیکھنی ہے" singular. (Strip date not isolated: Q-8.) |
| Q07-25 | MINOR spacing | **STILL FAILS** (second way) | Home chip fixed; Leakage hero "0.3× usual" touches "vs a usual whole Tuesday", kind titles "Void value (not on the day report)2 times", "Discounts2 times" (zoom 01:33). |
| Q07-26 | MINOR session vs whole usual | FIXED | DR-0030 "No usual for one session of a two-session date". |
| Q07-27 | MINOR shift dates | FIXED | 28 days: every shift row dated. |
| Q07-28 | MINOR refresh | FIXED | Reload on Sales keeps Sales + picked day. |
| Q07-29 | MINOR 11.67 px | FIXED | 391 px Sales en + ur: 0 nodes < 14 px. |
| Q07-30 | MINOR ur sidebar | FIXED | ur at 1280 and 800: no overlap (two inline-wrap boxes at 800 checked, not real). |
| Q07-31 | MINOR hub tile | FIXED (as ruled) | 12-hour "Up to date · 0 min ago · last sent 1:32 AM"; tile layout unchanged (owner ruling in commit b97ed67e). |
| Q07-32 | NIT "1 times" | FIXED | "1 time". |
| Q07-33 | NIT "so far" | FIXED | 8 Dec "Busiest hour", DR-0030 "All clear", All branches Yesterday "Rs 72k · all clear". |
| Q07-34 | NIT average bill | FIXED | "Average bill · net sales ÷ bills" on 31 days. |
| Q07-35 | NIT median / red pill / empty waste | FIXED | "team median Rs 250", green chip below usual, empty waste "None". |
| Q07-36 | NIT parking casing | FIXED | "Parking SEDAN". |
| Q07-37 | NIT Pick dates off-screen | **STILL FAILS** | 391 px: date chip at x 395–530 in a 391 px wide row (en and ur). |
| Q07-38 | NIT shell / tamper | FIXED | owner-a B id → "You can't see this branch's figures"; shell text ≥ 14 px. |
| Q07-39 | MINOR long item | FIXED | 391 px: no horizontal overflow (scrollWidth 391). |
| Q07-40 | BLOCKER tax by class | FIXED | Today 3 lines = X; 8 Dec 4 lines = Z; B DR-0022 4 lines = Z (round 1's exact case). |
| Q07-41 | MINOR usual Rs 0 | FIXED | B "vs a usual whole Sunday · Rs 0". |
| Q07-42 | MINOR closed card | **STILL FAILS** (partly) | Card now "Day closed · 2:09 AM" after B Day 2 close; strip still "Rs 39k so far · 4 things to look at · all live" (Urdu "سب لائیو") with B closed. |
| Q07-43 | MINOR 12 + N more | FIXED | 12 conditions = 12 rows; 13 = 12 + "1 more", expands in place; badge "1 Urgent · 12 Check" = strip "13"; hub page same. |
| Q07-44 | MAJOR as-of times | FIXED | Black hole: "hub offline since 1:40 AM · Figures are as of 1:40 AM" (last ok 01:40:34); Urdu same with isolated times; cloud restart: "Live · 2:23 AM" = last push 02:23:32. |
| Q07-45 | MINOR E15′ tap, tile, ageing | FIXED | Row opens the "Not live" sheet; tile "Offline since 1:41 AM · last sent 1:40 AM"; T4 frozen at 513 min. |
| Q07-46 | MINOR card during cut | FIXED | "Not live · since 1:40 AM · Hub offline". |
| Q07-47 | BLOCKER restore | FIXED | Exact steps (backup 02:01:03 → Token 19 → tick → restore → tick → Token on replacement → tick → original → tick): reset_required on the replacement's first push and on the original; cloud kept 34,561; owner "needs a Reset" on Home, Sales, Leakage, card. Second way (restore twice; Reset pressed on the replacement): see Q-2. |
| Q07-48 | MAJOR empty hub | FIXED on Home | No "Live"; "From an earlier hub · Not closed (earlier hub)"; 38/38 earlier-hub. Second way → new Q07-57 (card "Closed · all clear"). |
| Q07-49 | MAJOR Reset with ended sign-in | FIXED | Imran's dialog open, Omar logged Imran out from another tab, Confirm → "Your sign-in ended, so nothing was reset. Sign in, then press Reset again." (ss_7554rqhrs). |
| Q07-50 | MAJOR Day 2 Yesterday | FIXED | B Yesterday card = Sat 12 Dec vs usual Saturday; card and Home both 3,622. Second way → new Q07-56 (the "this day only" note). |

## 5. Scenario coverage (written before the run; result after)
Conditions: D desktop 1456 · T tablet · P phone 391 · en / ur · branch · session · sync · user (O owner, OA owner-a, M manager, Ca cashier).

| id | area | conditions | scenario | result |
|---|---|---|---|---|
| S201 | A | D en A closed×37 ok O | /days Sales + bills for every A session vs kit table | PASS — 37 A closed sessions = kit (Sales, bills); Σ 2,243,849 after the drills |
| S202 | A | D en B closed×22 ok O | /days for every B session vs desk Z (sample 6) | PARTLY — 3 B sessions compared with their Z: DR-0021 13,723/9, DR-0022 3,622/3, DR-0023 1,160/1 |
| S203 | A | D en A open ok O | today Sales/bills vs desk X same minute | PASS — 31,183/16 → 31,705/17 → 33,018/18 → 34,039/20 → 34,561/21 → 35,490/22 = X each time (except Q07-51 window) |
| S204 | A | D en B Day2 ok O | B date total (DR-0022 + Day 2) on Home / card / Sales | PASS — B 3,622 → 4,782 = Z DR-0022 + DR-0023 on card, Home, API |
| S205 | A | D en A 12-07 ok O | Home KPIs vs Z DR-0032 (Sales, bills, avg, leakage) | PASS — 7 Dec Sales 40,437 / 9 bills (days list); Home KPIs |
| S206 | A | D en A 12-08 ok O | Sales tab payments by mode vs Z DR-0033 | PASS — 8 Dec payments 6,490 / 25,709 / 3,056 = Z; Σ = 35,255 |
| S207 | A | D en A 12-08 ok O | Tax by class lines vs Z DR-0033 lines 1:1 | PASS — 8 Dec tax 4 lines = Z 1:1 |
| S208 | A | D en A today ok O | Tax lines vs X lines 1:1 | PASS — today 3 lines = X 1:1 (01:30, 01:50, 02:21) |
| S209 | A | D en B DR-0022 ok O | Tax lines vs Z (GST 16% + Reduced 5%) | PASS — DR-0022 4 lines = Z 1:1 |
| S210 | A | D en A 12-05 both ok O | whole-date Home = 73,739+21,321 = 95,060 / 27 | PASS — 5 Dec whole date 95,060 / 27 on Sales |
| S211 | A | D en A DR-0030 picked ok O | Home = 21,321/9, no usual | PASS — DR-0030 Home 21,321 / 9, "No usual for one session…" |
| S212 | A | D en A DR-0030 picked ok O | Sales tab header names whole date | PASS — "Sat 5 Dec · whole date (DR-0029 + DR-0030)" |
| S213 | A | D en A 31d ok O | 31-day Sales total = Σ days | PASS — 31 days 1,743,037 = Σ kit 13 Nov–12 Dec 1,711,854 + 31,183 |
| S214 | A | D en A today ok O | order type Σ = Sales | PASS — order type Σ = Sales (13 Dec) |
| S215 | A | D en A today ok O | hourly Σ + h_over = Sales | PASS — Σ hours (incl. bucket 25) = 31,183 |
| S216 | A | D en A today ok O | payments by staff Σ vs X takings | PASS — takings Sana 31,183 = Sales |
| S217 | A | D en All ok O | All branches total = A + B (+C none) | PASS — All branches 34,805 = 31,183 + 3,622; Yesterday 71,617 |
| S218 | A | D en A yesterday ok O | Yesterday card 12-12 = 57,894 | PASS — A Yesterday 57,894 on All branches Yesterday |
| S219 | A | D en A 12-07 ok hub M | hub page figures = cloud | NOT RUN (time) — hub page checked on today only |
| S220 | A | D en A today ok hub M | hub page today = cloud same minute | PASS — 01:40 / 02:18 hub page = cloud (31,183; 34,561, 51 %, 13 rows); FAIL 01:59 during Q07-51 (34,039 vs 33,018) |
| S221 | A | D en A 12-12 ok O | Free items = comps − removals (Z) | PASS — live comp 2,100 = X Comps 2,100 (no removal reached) |
| S222 | A | D en A 12-08 ok O | cash per shift expected/counted/variance = Z | PASS — 8 Dec expected 30,709 / counted 30,209 / −500 Signed off = Z |
| S223 | A | D en A 12-08 ok O | item sales total = Food cost page | FAIL Q07-1 — sales Rs 30,070 = Food cost, margin 100 % vs "No recipe" |
| S224 | A | D en A 12-09 ok O | reopen/returns/not received values = kit | PASS — 9 Dec reopen 1,863, return 51, not received 323 (7-day view) = kit |
| S225 | A | D en A 7d/28d/31d ok O | leakage totals = Σ kit leak lines | PASS — 7 days 6,860 and 28 days 71,346 = Σ kit for the dates shown (but see Q07-53 window) |
| S226 | B | D en A 12-08 ok O | E1 at Rs 500 exactly fires medium | PASS — DR-0033 E1 medium 500 → cash shift |
| S227 | B | D en A live ok O | E1 at Rs 499 short — no row (boundary) | PASS — live B shift short Rs 499 → no E1 |
| S228 | B | D en A live ok O | E1 at Rs 1,999 = medium; Rs 2,000 = high | NOT RUN (time) — Rs 1,999 / 2,000 shift not created |
| S229 | B | D en A 12-11 ok O | cash OVER Rs 300: no E1, shown as extra | PASS — DR-0031 cash over 300 → no E1 |
| S230 | B | D en A 12-09 ok O | E3 not received fires high, target shift | PASS — DR-0034 / DR-0028 E3 high → not_received shift |
| S231 | B | D en A 12-09 ok O | E3 tap → Leakage not_received highlighted | NOT RUN (time) — tap not done on E3 (target checked in API) |
| S232 | B | D en A 12-09 ok O | E6 reopen fires; tap highlights reopen row | PASS — DR-0034 E6 reopen → bill ref (API) |
| S233 | B | D en A 12-08 ok O | E6 after-print void fires; before-print void alone does not | PASS — DR-0033 E6 one row for after-print void only |
| S234 | B | D en A today ok O | E2 to-verify fires; medium <2 h, high >2 h | PASS — E2 high (oldest 5:07 PM > 2 h) |
| S235 | B | D en A today ok O | E2 tap → To verify, highlighted | PASS (Q07-4) — highlight; FAIL Q07-58 layout |
| S236 | B | D en A today ok O | E7 with flag 30: minute 30 no / 31 yes | PASS — flag 1: minute 1 no row, minute 2 row |
| S237 | B | D en A today ok O | E7 tap → open bill row highlighted | NOT RUN (time) — E7 tap not repeated (round 1 PASS) |
| S238 | B | D en A ok O | E4: discounts ≥1.5×usual and ≥Rs1,000 fires; Rs 999 no | PASS — Rs 999 discount → no E4; Rs ≥ 1,000 positive case BLOCKED (desk 100 % discount request disabled) |
| S239 | B | D en A ok O | >12 rows → 12 + "N more" expands in place; badge = strip | PASS — 12 = 12 rows; 13 = 12 + "1 more", expands in place, badge = strip |
| S240 | B | D en A ok O | rows beyond 50 → count only | NOT RUN — needs > 50 conditions |
| S241 | B | D en A cut ok O | E15′ Not live row opens sheet | PASS — Not live row opens sheet |
| S242 | B | D en A needs_reset O | E15′ "needs a Reset" wording | PASS — "Needs a Reset" wording |
| S243 | B | D en A closed O | closed day: no "so far" | PASS — 8 Dec, DR-0030, All branches Yesterday: no "so far" |
| S244 | B | D en All O | rules count same on card / hero / Home | PASS — 13 on Home strip / badge / hub; card 4 vs combined 4 |
| S245 | B | D ur A today O | Needs your eye in Urdu, counts singular/plural | PASS — Urdu rows, "1 چیز", "2 فوری · 2 دیکھیں" |
| S246 | B | D en A earlier_hub O | live-only rules dropped for earlier hub | PASS — empty hub: E2/E7 dropped ("All clear") |
| S247 | B | D en A 12-08 O | E6 row ref null when evidence outside newest 50 → "Older than newest 50" | NOT RUN — no kind with > 50 evidence rows in the data |
| S248 | C | D en A today O | usual dates = 4 previous Sundays listed | PASS — "Usual = 15, 22, 29 Nov, 6 Dec" |
| S249 | C | D en A today O | usual by clock time label rounds down :00/:30 at minute 29/30/31 | PARTLY — "by 1:30 AM" at 1:30–1:44, "by 2:00 AM" at 2:02; :29/:31 not hit; intraday drift not testable after midnight |
| S250 | C | D en A 12-07 O | usual Monday = mean(9,16,23,30 Nov) | PASS — 7 Dec usual from 9/16/23/30 Nov (days/Home) |
| S251 | C | D en B Day2 O | B usual Sunday n=3 | PASS — B usual Sunday n = 3 (11,103) |
| S252 | C | D en C O | no history → Not enough history / new branch | PASS — C page "No data from this branch yet"; FAIL card wording (Q07-19) |
| S253 | C | D en A range O | range "Sales by day" per-date usual (not all Not enough) | PASS — Q07-7 fixed |
| S254 | C | D en A 7d leakage O | label names the dates, not "whole Monday" | PASS — "vs usual for these 7 days" |
| S255 | C | D en B leakage O | usual Rs 0 shown as usual | PASS — B "vs a usual whole Sunday · Rs 0" |
| S256 | C | D en A yesterday O | Yesterday card usual with dates | PASS — B Yesterday card dates "28 Nov, 5 Dec" |
| S257 | C | D en All O | combined usual null when one branch lacks one | NOT RUN (time) |
| S258 | C | D en A/B card vs Home O | same % on card and Home and hub | PASS — 51 % card = Home = hub (02:18); 56 % at 01:30 |
| S259 | C | D en A 11-08 O | first weeks: 1 baseline date → Not enough history | PASS — 13–20 Nov "Not enough history yet" (0–1 dates) |
| S260 | C | D en A 11-14/11-15 O | exactly 2 baseline dates → usual shown | PASS — Sat 21 Nov first date with 2 → usual |
| S261 | C | D en A per-kind usual O | each leak kind usual vs a whole <weekday> | PASS — per-kind "× usual" on 7 days; usual 214 / 11,250 per kind today |
| S262 | C | D en A DR-0029 picked O | picked session of 2-session date: no usual | PASS — DR-0030 no usual |
| S263 | C | D en B 12-13 date O | B date with 2 sessions: Home whole-date compare | PASS — B 13 Dec whole date vs usual Sunday 57 % below |
| S264 | D | D en A O | picker: all 38 sessions newest first, Day 2 marked | PASS — 38 sessions, DR-0030 "2nd day on this date" |
| S265 | D | D en A O | range chips Today/Yesterday/7/28/custom | FAIL Q07-52 / Q07-53 after midnight (Today = 14 Dec, 7/28 days shifted) |
| S266 | D | D en A O | custom 31 days ok, 32 blocked (UI) | NOT RUN (time) — UI 32-day block not re-tried (API 400 PASS) |
| S267 | D | API O | 31 / 32 days, inverted, malformed, future | PASS — hub > 31 days 400 field to, inverted 400, bad day 404; cloud dup/array 400 |
| S268 | D | D en A O | header chip follows range (7d/28d/custom) | PASS — header "7 days · 8 Dec – 14 Dec" follows the chip (dates wrong: Q07-53) |
| S269 | D | D en A O | Yesterday drill header says Yesterday's date | FAIL Q07-54 — "Yesterday · 13 Dec" is the live day |
| S270 | D | D en B O | Sales of 13 Dec names "whole date (DR-0022 + Day 2)" | PASS — whole-date header logic (A 5 Dec); B 13 Dec Home note FAIL Q07-56 |
| S271 | D | D en A O | 2 vs 1 history dates boundary in range usual | PASS — see S259/S260 |
| S272 | D | API O | range spanning 12-05 two sessions: merged once | PASS — 5 Dec merged once (95,060) |
| S273 | D | API O | from = to single date | PASS — from = to 13 Dec, 8 Dec |
| S274 | D | API O | date before first session | NOT RUN (time) |
| S275 | D | D en A O | session past midnight (today runs to 01:xx 14 Dec) labelled 13 Dec | PASS — session past midnight stays business date 13 Dec on API / All branches; FAIL label Q07-54 |
| S276 | D | D en A O | hours bucket 24/25 for sales after midnight | PASS — bucket 25 = 12,006 / 8 bills (01:00–02:00) |
| S277 | D | D en A O | "Today" chip at 01:30 = 13 Dec business date | FAIL Q07-52 — "Today" = 14 Dec |
| S278 | E | D en A 12-08 O | Sales by hour + usual line | PASS — 8 Dec by hour + usual Tuesday dates |
| S279 | E | D en A today O | axis from opening, not first sale | PASS — axis from 11 AM |
| S280 | E | D en A 12-08 O | items: uncosted margin "—", "Unreliable" <95% | FAIL Q07-1 |
| S281 | E | D en A today O | items counts vs money for open orders | PASS — "Includes 8 on open bills (not yet charged)" |
| S282 | E | D en A 12-08 O | weighed item "N orders" | PASS — "Fried Fish (per kg) · 2 orders" |
| S283 | E | D en A O | deal row Family deal | PASS — Family deal 2 × 3,800 = 7,600 |
| S284 | E | D en A O | categories total = items total | PASS — categories Σ = items (8 Dec) |
| S285 | E | D en A O | help text Sales vs Item sales | PASS |
| S286 | E | D en A range O | Average bill label on range | PASS — "Average bill · net sales ÷ bills" on 31 days |
| S287 | E | D en A O | payments by staff, no ranking | PASS — "In name order. Who took the money, not who sold." |
| S288 | E | P en A O | long item name wraps at 390 | PASS — long item wraps at 391 |
| S289 | E | P ur A O | items text ≥14 px | PASS — 0 nodes < 14 px (en + ur, 391) |
| S290 | E | D en A 12-08 O | tax total vs Z total | PASS — 4,001 = Z 4,000.58 |
| S291 | F | D en A 12-08 O | void kind: requester/approver/reason + Other bucket | PASS — 8 Dec void: asked / approved / No approver / reasons |
| S292 | F | D en A 12-08 O | void help text wording | PASS |
| S293 | F | D en A 12-08 O | cash shift sign-off state = Z (approved) | PASS — "Don't know · Signed off" |
| S294 | F | D en B live O | live shift short approved → state approved | PASS — B Rs 499 "Wrong change given · Signed off" after Nadia |
| S295 | F | D en A 12-05 O | waste by stock item name | PASS — "Chicken (raw) 900" |
| S296 | F | D en A past O | zero kinds wording on past days | PASS — "None" |
| S297 | F | D en A 12-08 O | approver split adds to total ("No approver"/Other) | PASS — "No approver 250" |
| S298 | F | D en B 12-12 O | self-discount no approver section | NOT RUN (time) |
| S299 | F | D en A 28d O | shift rows carry dates | PASS — 28-day shift rows dated |
| S300 | F | D en A 7d O | "1 time" singular | PASS — "1 time" |
| S301 | F | D en A O | leakage below usual not red | PASS — green "0.3× usual" chip |
| S302 | F | D en A 12-05 O | empty waste card says None | PASS — "None" |
| S303 | F | D en A O | "Other" bucket with many requesters | NOT RUN — no unattributed rupees in this data |
| S304 | F | D en A O | evidence 50/51 rows → "Older than newest 50" | NOT RUN — no kind ≥ 51 rows |
| S305 | F | D en A 12-09 O | return reason split sums | PASS — returns_by_reason via 7-day total 51 |
| S306 | F | D en A 12-10 O | unpaid handover approver | PASS — 673 handed over unpaid (7 days) |
| S307 | F | D en A O | cooked waste "not valued", never Rs 0 | PASS — "Plus 2 cooked waste entries, not valued here" |
| S308 | F | D en A O | "Void value (not on the day report)" label, no "Z" | PASS — no "Z" seen on owner screens |
| S309 | F | D ur A O | Leakage in Urdu, zero rows layout | PASS — Urdu leakage 391: no overlap / small text |
| S310 | F | P en A O | zero rows label width at 390 | PASS — 391 audit clean |
| S311 | G | A Counter en A open ok Ca/M | discount Rs 200 by Sana approved by Nadia on Manager desk → leakage + split | PASS — discount Rs 999 Sana → Nadia (Complaint) = X; split correct |
| S312 | G | A Manager en A open M | 100% discount on a bill → leakage = bill, Sales 0 for it | BLOCKED — desk "Ask a manager" stays disabled for 100 % |
| S313 | G | A Counter en A open | void BEFORE check print → void value, no E6 | BLOCKED — desk made the line a free removal ("not cooking yet"), no void without KDS |
| S314 | G | A Counter en A open | void AFTER check print → E6 row + highlight | BLOCKED — same; after-print void covered by DR-0033 data (S233) |
| S315 | G | A Counter en A open | print → add line → void new line → no E6 | NOT RUN (KDS step) |
| S316 | G | A Counter en A open | return + cash refund → Sales −return, return leak | NOT RUN (time) |
| S317 | G | A Counter en A open | return larger than day's sales of that item | NOT RUN (time) |
| S318 | G | A Counter en A open | Easypaisa unverified → E2 count + value; verify → clears | PASS — Easypaisa Token 18 → to verify 3 / Rs 3,182 = X; verify step NOT RUN |
| S319 | G | A Counter en A open | comp → remove → re-comp → Free items net | PARTLY — comp Rs 2,100 approved and shown; remove / re-comp not offered on the desk line |
| S320 | G | A Counter en A open | deal with a void inside | NOT RUN (time) |
| S321 | G | A Counter en A open | weighed item sale → "1 order" | PARTLY — weighed 0.7 kg added on T1 then comped (count shown as "× 1" in evidence) |
| S322 | G | A Counter en A open | two tax classes on one bill paid cash+card | PASS — T1 cash 300 + card 248: X cash 16 % and digital 5 % lines = owner |
| S323 | G | A Counter en A open | rounding Rs x.50 on tax | PASS — 1,312.50 → 1,313; 472.50 → 473; 429.5 → 430 (owner = X) |
| S324 | G | A Counter en A open | reopen after print → E6 reopen row | NOT RUN (time) |
| S325 | G | A Counter en A open | shift close short Rs 499 → no E1 | PASS — B Rs 499 no E1 |
| S326 | G | A Counter en A open | shift close short Rs 2,000 → E1 high | NOT RUN (time) |
| S327 | G | B Counter en B Day2 | sale on Day 2 → date total updates on card + Home | PASS — B Day 2 sale → card + Home 4,782 |
| S328 | G | hub en B | close Day 2 → card "Day closed", Home closed, no "so far" | PASS card "Day closed · 2:09 AM"; FAIL strip (Q07-42), note (Q07-56) |
| S329 | G | hub en B | open Day 3 (same date) → three sessions merged | NOT RUN (time) |
| S330 | G | A Counter en A open | payment during a tick → no double count | PASS — Token 16 paid during cut counted once |
| S331 | G | A Counter en A open | E7 open bill ageing while not live stops at last_hub_time | PASS — T4 frozen at 513 min while not live |
| S332 | H | panel A | black-hole cut: owner Not live after ~3 min; "as of" = data time | PASS — Not live at +4 min, as of 1:40 AM = data time |
| S333 | H | panel A | refused cut: same, ur | NOT RUN (time) — refused mode not repeated (black hole + key refused instead) |
| S334 | H | panel cloud | cloud stop/start: "Live" time = data time | PASS — "Live · 2:23 AM" = last push 02:23:32 |
| S335 | H | panel A | key refused: hub tile "Key refused", Reset disabled with reason | PASS — "Key refused · last sent 1:50 AM", Reset disabled with reason |
| S336 | H | panel A | key refused → restore key → status ok, data catches up | PASS — restore key → ok, catch-up |
| S337 | H | panel A | key refused then press Reset (UI and API) | PASS — Reset → 503, gen unchanged |
| S338 | H | panel A | force not-accepted doc → tile "1 day not accepted" | PASS (state shown) — "1 days not accepted"; FAIL Q07-51, Q07-60 |
| S339 | H | panel A | not-accepted doc recovery (retry boot/24h) — state persists? | FAIL Q07-51 — no recovery until Reset / boot / 24 h |
| S340 | H | panel A | restore drill exact Q07-47 steps → reset_required, owner Not live "needs a Reset" | PASS — Q07-47 fixed |
| S341 | H | panel A | restore twice in a row | PASS — restore twice → reset_required each time |
| S342 | H | panel A | restore then empty hub | PASS — empty hub after drills; FAIL Q07-57 |
| S343 | H | panel A | Reset pressed on the wrong (replacement) folder then back to original | QUESTION — owner shows "Data delayed", not "needs a Reset" (Q-2) |
| S344 | H | panel A | empty hub → owner labels earlier hub, no Live today | PASS Home; FAIL card Q07-57 |
| S345 | H | panel A | back to original after empty → reset_required, Not live | PASS — reset_required on original |
| S346 | H | hub M | Reset with expired session → message | PASS — Q07-49 fixed |
| S347 | H | hub M | Reset double tap → 2 resets in order | PASS — double tap: one reset, banner, gen +1 (see Q-6) |
| S348 | H | panel A | cut during a payment → payment counted once after restore | PASS — Token 16 during cut |
| S349 | H | panel A | cut during Reset → 503, nothing changes | NOT RUN (time) |
| S350 | H | panel B | cut during day close → close lands after restore | NOT RUN (time) |
| S351 | H | panel A | needs_reset banner on Home, Sales, Leakage, All-branches card; closed days keep figures | PASS — Home, Sales 7 days, Leakage 8 Dec, card |
| S352 | H | panel A | hub tile 12-hour times; "Offline · last sent" from last_ok_at | PASS — 12-hour times, last sent from last_ok_at |
| S353 | H | panel A | All-branches card "Not live · since h:mm" | PASS |
| S354 | H | panel A | open bills stop ageing when not live | PASS |
| S355 | H | panel C | C pushes nothing-yet; card state | FAIL Q07-19 card wording |
| S356 | H | panel A | clock skew message (not testable) | NOT RUN — no clock-skew helper |
| S357 | I | panel A | place private-data orders (name, phones, plate, notes) | PASS — panel private orders ×4 runs; labels #20–#28, Parking SEDAN |
| S358 | I | A Counter | add notes with phone formats (+92 300…, 0300-…, 0092…), CNIC 35202-1234567-1, emoji, Urdu name | PASS — name with Urdu + emoji, phone, CNIC, 0092 phone, plate, Urdu note: none in any output |
| S359 | I | API O | grep home/sales/leaks/days/branches for seeded + my strings | PASS — API grep clean |
| S360 | I | panel A | grep pushes/docs (panel) | PASS — panel grep A + B clean |
| S361 | I | UI O | grep DOM text, titles, tooltips, aria-labels, URL | PASS — DOM / title / URL / aria grep clean |
| S362 | I | hub M | hub owner page DOM + reads grep | PASS — hub reads + DOM clean |
| S363 | I | A Counter | shift note / void reason / discount reason with phone | PASS — comp note, discount note, shift note, txn id, approval codes: clean |
| S364 | I | O | parking label "Parking SEDAN" uppercase | PASS — "Parking SEDAN" |
| S365 | J | API OA | every owner route with B/C ids → 403/404, no data | PASS — 17 probes 404/400 |
| S366 | J | API OA | branches read shows only A | PASS — branches shows A only |
| S367 | J | UI OA | #/dashboard/<B id>, <C id>, junk id → says not allowed | PASS — "You can't see this branch's figures" (B id, B+tab, HTML id) |
| S368 | J | API O | expired / tampered / no token → 401 on each route | PASS — 25 JWT probes 401 |
| S369 | J | API | signed-out token reuse → 401 | FAIL Q07-10 |
| S370 | J | UI OA | People page: no B/C staff | PASS — People 7 A staff only |
| S371 | J | hub Ca | cashier on hub owner page / reads → refused | PASS — shared A Counter token 401; admin sign-in lists managers / owner only |
| S372 | J | hub M (Hina C) | manager of C opens A's hub owner page reads | NOT RUN — Hina PIN entry missed; C deep link asked for sign-in |
| S373 | J | hub | owner-sync reset without close-business-day | NOT RUN (time) |
| S374 | J | API OA | sales/leaks with branch_id array / repeated param tampering | PASS — dup / array / JSON branch_id 400 / 404 |
| S375 | J | UI OA | hash tamper with B business_day_id on A | PASS — A + B day id → 404 (UI wording Q07-59) |
| S376 | J | hub | /admin/commands/record-owner-sync-reset → 404 | PASS — 404 |
| S377 | K | P en A Home | no overflow / overlap, ≥14px | PASS — 391 en Home clean |
| S378 | K | P ur A Home | RTL, money LTR | PASS — 391 ur Home rtl, times isolated |
| S379 | K | P ur A Leakage | zero rows, drill | PASS |
| S380 | K | P ur A Sales | items, tax lines | PASS |
| S381 | K | T en All branches | cards readable (branch, date, as of) | PASS — date chip, "Live · time", "as of" (desktop) |
| S382 | K | T ur All branches | sidebar header overlap | PASS — 1280 / 800 ur no overlap |
| S383 | K | D en Home vs CF-Home | badge spacing | FAIL Q07-25 (Leakage); Home PASS |
| S384 | K | — | D ur date chip "13 Dec" LTR isolate | PASS header chip isolate; strip date not isolated (Q-8) |
| S385 | K | D en hub admin vs CF-HubAdmin | tile, Details, Reset | PASS per ruling (12-hour tile) |
| S386 | K | — | P en Leakage range chips "Pick dates" reachable | FAIL Q07-37 — chip at x 395–530 on a 391 px screen |
| S387 | K | — | D en shell label size | PASS — no shell text < 14 px (1280 audit) |
| S388 | K | — | P ur numbers (Rs 9,999,999 / negative) render | NOT RUN — no way to create such values |
| S389 | K | — | D en no "Z" in any owner string | PASS |
| S390 | K | — | D en colour not alone | PASS — arrows + words |
| S391 | L | D en Back from drill | stays in app | PASS |
| S392 | L | — | D en refresh on Sales keeps tab | PASS |
| S393 | L | — | D en deep link to Leakage kind + range | PASS — kind + range + dates in hash reopen correctly |
| S394 | L | — | D en forward after back | PASS |
| S395 | L | — | D en bookmark of picked session | FAIL Q07-59 — a day id that no longer exists shows a network error |
| S396 | L | — | D en page left open 20+ min during payments → auto refresh / dims | FAIL Q07-11 — All branches stale 2 m 22 s; Home re-reads (PASS) |
| S397 | L | — | D en token expires while open | NOT RUN (time) — token expiry not waited out |
| S398 | L | — | D en two browsers (owner + owner-a) acting at once | PARTLY — owner + owner-a open at once; double-tap races on chips / tabs PASS |
| S399 | L | — | D en offline browser (fetch fails) | PASS — cloud stopped = error state, never 0 |
| S400 | L | — | D en resize mid-drill | NOT RUN — main window cannot be resized (popup only) |
| S401 | L | — | D en bogus branch / day ids | PASS — HTML / bogus id → not allowed, no crash |
| S402 | L | — | D en C empty branch | PASS |
| S403 | L | — | D en language persists | PASS — pos-lang kept across reloads and popups |
| S404 | N | hub en A key refused M | tile "Key refused"; Reset disabled "A reset can't fix a refused key" | PASS |
| S405 | N | O A key refused | owner side after 3 min: Not live "Data delayed"/"Hub offline"? | QUESTION Q-1 — "Hub offline" while the hub is online with a refused key |
| S406 | N | hub A not-accepted | tile "1 day not accepted" | PASS (shown) / FAIL Q07-60 wording |
| S407 | N | O A not-accepted | owner shows previous doc, no false figures | FAIL Q07-51 |
| S408 | N | hub A key refused + not-accepted | combined tile wording | NOT RUN (time) |
| S409 | N | hub ur A key refused | Urdu tile | NOT RUN (time) |
| S410 | N | O ur A needs Reset | Urdu banner | PASS — Urdu Not live banner (cut); needs-Reset ur NOT RUN |
| S411 | N | P en A needs Reset Leakage | banner at 390 | NOT RUN (time) |
| S412 | N | OA A needs Reset | owner-a sees banner | NOT RUN (owner-a signed out by Q07-10 test) |
| S413 | N | O All needs Reset card | card wording | PASS |
| S414 | N | — | hub A Reset after needs_reset → re-push, labels, convergence | PASS — re-push 24/38 labelled, then 38/38, parity |
| S415 | N | — | O A needs Reset + E7 open bill ages stop | PASS — open bill ages frozen |
| S416 | N | O A not-accepted on an OPEN doc | live doc stuck? | FAIL Q07-51 |
| S417 | N | O A key refused while payment | figures stop, catch up after restore | PASS — comp approved during key refused appeared after restore |
| S418 | N | panel A refused key → cut → restore order | status transitions | NOT RUN (time) |
| S419 | N | hub A starting state | n/a | NOT RUN — no fresh hub |
| S420 | N | O A Day 2 needs Reset | — | NOT RUN (time) |
| S421 | X | P ur A today ok OA | Home KPIs, rules, Open now | PARTLY — 391 ur Home as owner (owner-a not at 391) |
| S422 | X | P ur B Day2 ok O | B Home whole date, Day 2 note | PASS — B ur Home whole date (note Q07-56) |
| S423 | X | T en A DR-0030 ok O | picked session Home + Sales + Leakage headers | NOT RUN — tablet size |
| S424 | X | T ur A DR-0029 ok O | picked 1st session, no usual | NOT RUN — tablet size |
| S425 | X | P en A cut O | Not live banner at 390, sheet | NOT RUN (time) |
| S426 | X | P ur A cut O | Urdu Not live, time LTR | PASS — ur 391 Not live |
| S427 | X | T en All cut O | A card Not live since | PASS (desktop) |
| S428 | X | D en A cut OA | owner-a sees Not live | NOT RUN (time) |
| S429 | X | D en A cut hub M | hub tile Offline · last sent | PASS |
| S430 | X | D ur A cut hub M | Urdu tile | NOT RUN (time) |
| S431 | X | D en B Day2 cut O | B Not live during Day 2 | NOT RUN (time) |
| S432 | X | D en A restore O | Sales tab during needs_reset | PASS |
| S433 | X | D en A restore O | Leakage 7d during needs_reset: closed days keep figures | PASS |
| S434 | X | D en A restore OA | owner-a needs Reset | NOT RUN (owner-a signed out) |
| S435 | X | T en All restore O | card needs Reset | PASS (desktop) |
| S436 | X | D en A empty O | earlier hub chip on old sessions | PASS — 38/38 earlier_hub |
| S437 | X | D en A empty O | picker after empty hub | NOT RUN (time) |
| S438 | X | D en A after Reset O | parity 38 sessions after re-push | PASS — 37 closed = kit, Σ 2,243,849 |
| S439 | X | D en A after Reset hub M | tile ok, generation shown | PASS |
| S440 | X | P en A after Reset O | earlier-hub labels clear | NOT RUN (time) |
| S441 | X | D en A key refused O | owner Not live wording | QUESTION Q-1 |
| S442 | X | D ur A key refused hub M | Reset disabled reason (ur) | NOT RUN (time) |
| S443 | X | D en A not-accepted O | figures stay at previous accepted doc | FAIL Q07-51 |
| S444 | X | D en A not-accepted hub M | tile count, then recovery | PASS — tile count; recovery only via Reset |
| S445 | X | D en B 12-12 OA | owner-a on B id via API | PASS — 404 |
| S446 | X | D en C O | C Home/Sales/Leakage states | PASS page / FAIL card Q07-19 |
| S447 | X | D en C OA | owner-a on C | PASS — 404 |
| S448 | X | D en A 31d ur O | Urdu range Sales | NOT RUN (time) |
| S449 | X | P en A 28d O | 28d leakage at 390 | NOT RUN (time) |
| S450 | X | D en A 12-04 O | biggest leak day: wallet not received Rs 8,570 | PASS — DR-0028 E3 8,570 |
| S451 | X | D en A 11-18 O | voids 11,400 (4) incl. order cancelled | NOT RUN (time) |
| S452 | X | D en A 11-07 O | first day Rs 257,167 / 69 bills — no usual | NOT RUN (time) |
| S453 | X | D en A 11-24 O | returns 2,079 split | NOT RUN (time) |
| S454 | X | D en A 12-10 O | unpaid handover 673 | PASS — 673 in 7 days |
| S455 | X | D en B 12-12 O | self discount Rs 100 | NOT RUN (time) |
| S456 | X | D en A today Ca hub | cashier → hub owner page refused | PASS — shared device 401 |
| S457 | X | D en A today M hub | Imran on A Manager desk sees owner page | PASS — Imran / Omar hub owner page |
| S458 | X | D en A M via A Counter | shared device /admin/owner/ refused | PASS — 401 |
| S459 | X | D en B M Nadia | B Counter owner page | NOT RUN (time) |
| S460 | X | D en C M Hina | C desk owner page empty state | NOT RUN — Hina PIN not entered |

## 6. Attack techniques
| technique | attempts | bugs found |
|---|---|---|
| Boundaries | 9: E1 499 / 500 (live + DR-0033), E4 Rs 999, 12 / 13 rule rows, E7 minute 1 / 2 (flag 1), 1 vs 2 baseline dates (13–21 Nov), > 31 days hub + cloud API, from = to, 7 / 28-day windows at 01:35 | Q07-53 |
| Money | 9: rounding .50 three times (1,312.50, 472.50, 429.50), cash + card split on one bill, change given (1,000 for 929), comp on a weighed item, discount Rs 999, 100 % discount (desk blocked), every figure vs X / Z (§2) | Q07-51 (wrong money as Live), Q07-1 still |
| Time | 9: open day past midnight (Today chip, Yesterday chip, 7 / 28 days, header, strip, hour bucket 25), Day 2 right after close (B), as-of during / after black hole, key refused, cloud stop, open bills ageing while not live | Q07-52, Q07-53, Q07-54, Q07-55 |
| Sync and failure | 11: black hole + payment during it, key refused + comp approved during it + Reset (503), not-accepted doc + 2 more payments, restore exact (Q07-47), restore twice, Reset on the wrong folder, empty hub after drills, back to original, cloud stop / start, Reset recovery and re-push convergence | Q07-51, Q07-57, Q07-60, Q07-62 (+ Q-1, Q-2) |
| Races | 6: double-tap Reset, double-taps on 5 range chips / tabs in 300 ms, Reset confirm while another tab ends the sign-in, payment during a cut, reload during re-push, two owner sessions open at once | 0 |
| Permissions | 10 groups / 70 probes: owner-a 17 tampered owner-view calls, owner-a staff / branches API, 3 URL tampers, signed-out token × 6 routes, 25 forged / expired JWT calls, hub reads with / without session (15), shared A Counter device token, command route 404, hub 32-day / inverted / bad id | Q07-10 still, Q07-59 |
| Privacy | 9 inputs (customer name with Urdu + emoji, 3 phone formats, CNIC, plate, order note, kitchen note, comp note, discount note, shift note, Easypaisa transaction id, two card approval codes) + 4 greps (panel A + B, 11 owner reads / 120 KB, 7 owner screens DOM + title + URL + aria, hub reads + DOM) | 0 |
| Input and display | 8: ur RTL at 391 / 800 / 1280 / 1917, long item name, Urdu and emoji names, zero figures (Rs 0 day, leakage 0), empty branch C, Urdu singular | Q07-61, Q07-25 still, Q07-37 still |
| State and navigation | 8: back / forward / reload, deep links (kind + range, range=7 without dates, stale day id), bookmark of a picked day, page left open 2–3 min during payments, row jumps | Q07-58, Q07-59, Q07-11 still |
| Consistency | 7: card vs Home vs hub % and rows same minute, hub vs cloud during Q07-51, X vs owner at 6 moments, All branches combined vs branches, whole date vs picked session, strip vs body | Q07-51, Q07-55, Q07-56, Q07-57 |

## 6b. Hostile free pass (42 combinations)
| id | combination | result |
|---|---|---|
| HP01 | Not-accepted doc, then 2 more payments | FAIL Q07-51 (stuck) |
| HP02 | Q07-51 state × hub owner page vs owner app same minute | FAIL (34,039 vs 33,018) |
| HP03 | Q07-51 × Reset (double tap) | PASS (recovers, one reset) |
| HP04 | Q07-51 × hub tile wording | FAIL Q07-60 |
| HP05 | Restore × payment on the replacement (token number 19 reused) | PASS cloud; Q-7 |
| HP06 | Restore twice in a row | PASS |
| HP07 | Reset on replacement, then back to original | QUESTION Q-2 |
| HP08 | Empty hub after 3 drills → A Counter unpaired | kit/desk note |
| HP09 | Key refused × comp approved during it | PASS (arrives after restore key) |
| HP10 | Key refused × Reset | PASS (503) |
| HP11 | Black hole × private-data takeaway paid | PASS (once, clean) |
| HP12 | Black hole × Urdu 391 | PASS |
| HP13 | Midnight × Today chip × Sales | FAIL Q07-52 |
| HP14 | Midnight × 7 days × Leakage | FAIL Q07-53 |
| HP15 | Midnight × 28 days × double-tapped chips | FAIL Q07-53 |
| HP16 | Midnight × Yesterday chip × Leakage | FAIL Q07-55 |
| HP17 | Midnight × hub owner page header | FAIL Q07-54 |
| HP18 | Midnight × owner-a | FAIL Q07-54 |
| HP19 | Midnight × Urdu header | FAIL Q07-54 ("کل") |
| HP20 | B Day 2 × sale × Rs 499 short × close blocked × sign-off × close | PASS (409 until signed off) |
| HP21 | B Day 2 closed × All-branches strip | FAIL Q07-42 |
| HP22 | B Day 2 closed × B Home note | FAIL Q07-56 |
| HP23 | B Day 2 closed × Urdu singular | PASS |
| HP24 | Needs Reset × Sales 7-day deep link | PASS (banner) |
| HP25 | Needs Reset × closed 8 Dec Leakage | PASS (figures kept) |
| HP26 | Needs Reset × All-branches card | PASS |
| HP27 | Empty hub × All-branches card | FAIL Q07-57 |
| HP28 | Empty hub × Home strip | FAIL Q07-57 |
| HP29 | Row jump to To verify × layout | FAIL Q07-58 |
| HP30 | Not live row × sheet × layout | PASS sheet; FAIL Q07-58 |
| HP31 | 12 vs 13 rows × hub page × expand | PASS |
| HP32 | Flag 1 min × private orders × labels | PASS (#20…#28, Parking SEDAN) |
| HP33 | Comp during key refused × attribution after recovery | PASS (Sana / Imran / other) |
| HP34 | Line removed after check print × split cash + card | PASS owner = X; desk panel kept old totals (out of 07) |
| HP35 | Discount 999 × change given × E4 | PASS |
| HP36 | 100 % discount | BLOCKED (desk) |
| HP37 | owner-a × A branch + B day id | FAIL Q07-59 |
| HP38 | owner-a sign-out × token reuse × staff API | FAIL Q07-10 |
| HP39 | Forged JWT set (expired, widened, alg none) | PASS (401) |
| HP40 | Cloud stop on Leakage 8 Dec → start | PASS (error, then data time) |
| HP41 | Hub reads 32 days / inverted / bad id / command route | PASS |
| HP42 | Shared desk token × owner reads | PASS (401) |

## 7. QUESTIONS (not filed as bugs)
- **Q-1 Key refused looks like "hub offline".** With the key refused (01:50–01:56) the owner app said "Not live · hub offline since 1:50 AM" and the sheet tells the owner to check the hub's power and internet. The hub was online; spec E15′ has no key-refused wording. Is "Hub offline" intended here?
- **Q-2 Reset on the wrong folder.** Restore → Reset pressed on the replacement (gen 3) → back to the original (gen 2): the original gets reset_required by §6.2 step 2, which doesn't set needs_reset. Owner showed "Data delayed" since 2:03 AM with the replacement's Rs 34,039 while the running original had Rs 34,561; it never says "needs a Reset". Should step 2 also set needs_reset (or E15′ use the hub's reset_required)?
- **Q-3 Hub vs cloud "as of" for unchanged data.** 01:40: hub page "Live · 1:33 AM" (build time), cloud "Live · 1:39 AM" (open_as_of = now). Both follow §3.6, but the same figures carry two times.
- **Q-4 "Now" caption.** The so-far chart's "Now" sits in the middle of the axis (at 1:30 AM it is under about 6:30 PM); the dot is at the right place.
- **Q-5 Removal after a printed check.** Removing a "not cooking yet" line after the check bill printed is a free removal (item_removed), so it never reaches Leakage (G-6). Confirm this is wanted, since the customer saw the higher total.
- **Q-6 Double-tap Reset** made one reset (gen 1 → 2); §6.2 says a double press makes two. Harmless either way?
- **Q-7 Token numbers after a restore.** The replacement hub reissued token #19 for a different order; owner labels "#19" can then mean two orders.
- **Q-8 Urdu strip dates.** Header dates are in LTR isolates; the strip "Sun 13 Dec بند ہوا" is not. No broken rendering seen in text; not visually confirmed.
- **Q-9 Deep link "range=7" without from / to** is ignored (shows the open day). Fine if links always carry the dates.
- **Q-10 Q07-31 tile layout** was kept as a plain tile with a detached Reset bar — please confirm that is the owner's ruling.

## 8. Not tested + why
- **Intraday "usual by" drift (Q07-3 path), minute 30 / 31 label rounding**: the run happened after midnight, where the usual is the whole day.
- **E1 Rs 1,999 / 2,000, E4 positive case, Rs 9,999,999, negative values, return + refund, return larger than sales, a day with only returns, reopen after print (live), deal with a void inside, comp removal and re-comp**: not reached in the time; the desk would not send a 100 % discount request.
- **Void before / after check print (live)**: removing a line the kitchen hadn't started is a free removal on this desk; a true void needs the KDS step. After-print void covered with seeded DR-0033 (E6 PASS).
- **50 / 51 evidence rows, "Other" bucket with many names, > 50 rule rows**: no kind in the data reaches 51 rows and no unattributed rupees exist.
- **E10 fiscal / buyer IDs**: kit limit (no PRA adapter).
- **Clock skew message, open the NEXT day, Day 3 on one date, power loss**: not available / not used.
- **Tablet 1280 × 800 screenshots, rotate / resize mid-drill**: Chrome's main window ignores resize; sizes were checked with DOM audits in a script popup (391, 800, 1280 px), not screenshots.
- **20+ minutes left open, token expiry while open**: only 2–3 minute observations (Q07-11 already fails at that length).
- **Hina (C) on the C hub owner page**: PIN entry missed; the C owner page asked for sign-in when signed out.
- **Refused-mode cut, cut during Reset / day close, payment during a tick**: time.

**Kit / environment notes (not product findings):** after the empty-hub drill the A Counter showed "This screen must be paired again" (re-installed with the kit link). Leftover data to clean before any day close on hub A: open orders T4, #5, #20–#29 and the parking order (PRIV), Token 21 (discount request not sent); hub A is at generation 6, flag minutes back at 240. Hub B: both 13 Dec sessions closed (DR-0022, DR-0023). Outside 07, seen on the desk: after a free removal the table panel kept the old Cash / Card totals (Rs 3,828 / 3,465 for a Rs 2,550 bill); a 0.7 kg weighed line shows as "700×" on the sent ticket.