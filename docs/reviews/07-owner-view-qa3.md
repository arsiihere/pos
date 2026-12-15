# Q07 Owner View — QA round 3 report
Build build/07-qa1-fix @ 926f088 · spec 07 v0.9.6 (§18–§20) · tested 2026-12-14 05:00–05:50 PKT (business date 13 Dec still open on hub A the whole run) · Chrome (side panel; the window could not be resized, so every screen ran at 1917 CSS px desktop): owner app :4700 (owner + owner-a), hub A admin + owner page :3702, A Counter :3701 (Sana), control panel /control (every helper pressed by me).

## 1. Verdict
**FAIL.** 3 new BLOCKERs:
- **Q07-63, wrong money.** "Payments taken by staff" takes off cash given back twice. On any day with a cash refund, the staff total no longer matches the payment methods or the desk.
- **Q07-64, unusable on desktop.** The owner app's Home, Sales and Leakage cannot be scrolled at 1280 px and wider. Everything below about 1,080 px is out of reach: Needs your eye, Open now, the splits, the tax lines, the items, most leakage kinds.
- **Q07-65, wrong money and a branch hidden.** As soon as one branch opens the next business date, All branches jumps to that date. It showed "3 branches · Rs 0 · all clear" while A was still trading Rs 75,856 with urgent rows.

The round-2 time cluster is fixed: Today, Yesterday, 7 days and 28 days now follow the business date on the owner app, owner-a, the hub page and Urdu. Q07-51 is fixed, but the fix has a side effect. After any quiet spell of 5 minutes or more, and right after a Reset, the first push sends an old `open_as_of`, so the owner app shows a false "Not live · Data delayed" for about one tick (Q07-66).

| | new (Q07-63…73) | round 1 / 2 / questions still failing |
|---|---|---|
| BLOCKER | 3 (Q07-63, 64, 65) | 0 |
| MAJOR | 4 (Q07-66, 67, 68, 69) | 0 (Q-5 is now filed as Q07-68) |
| MINOR | 2 (Q07-70, 71) | 2 (Q07-19, Q07-58, root cause Q07-64) |
| NIT | 2 (Q07-72, 73) | 1 (Q-8) |

**Re-test:**
- **Round 2 (Q07-51…62):** 10 FIXED, 1 PARTLY (Q07-57), 1 STILL FAILS (Q07-58).
- **Round 1, still failing (Q07-1, 10, 11, 19, 25, 37, 42):** 5 FIXED (Q07-10 as accepted), 1 STILL FAILS (Q07-19), 1 NOT RUN (Q07-37, needs a 391 px window).
- **Questions Q-1…Q-10:** Q-1 to Q-4 FIXED; Q-5 PARTLY (→ Q07-68); Q-8 STILL FAILS (NIT); Q-6, Q-7, Q-9 and Q-10 were accepted in v0.9.6 and not re-run.
- **Regressions:** Q07-66 came in with the Q07-51 fix (§7.2 open_as_of rule). Q07-64 may already have been there in round 2: round 2 saw the same `overflow: hidden` container in Q07-58, but its tester read pages with scripts and never scrolled with the wheel.

**Scenarios:** 260 written (S301–S560): 107 PASS, 18 FAIL, 5 PARTLY, 1 QUESTION, 60 BLOCKED (other screen sizes), 69 NOT RUN. Six of the PASS rows turned into FAIL later in the run (S345, S367, S395, S399, S475, S560). The matrix was written right after steps 0–2, because the brief put the after-midnight checks first.

**Hostile free pass:** 40 combinations (§6b).

**Kit state notes:**
- A ended at generation 3 (two Resets in the Q-2 drill).
- B now has a third session: **14 Dec, DR-0024**, empty and closed. "Open a day" after 04:00 opened the next business date, not a Day 3 on 13 Dec. Q07-65 stays visible until A's 13 Dec day closes.
- The kit page still says C is at generation 3; the sync state says 1.

## 2. Money ledger (owner view vs desk X / Z / Food cost)
| figure × day | owner view | desk | match? |
|---|---|---|---|
| Sales A 13 Dec 05:02 (kit state) | 68,898 / 30 bills / avg 2,297 | X 68,898 / 30 (kit 04:57) | yes |
| Payments A 05:02 | Card 2,821 · Cash 62,895 · Easypaisa 3,182 (Σ 68,898) | kit X same | yes |
| Tax lines A 05:02 | GST 16 % cash 8,675 · GST 16 % 5 % digital 258 · Reduced 5 % 28 = 8,961 | X lines (same 3 keys) | lines 1:1; amounts not compared to X at this minute |
| A after Token 5 card 1,890 + Token 29 cash 522 (600 given) | doc 71,310 / 32 | 68,898 + 1,890 + 522 | yes |
| A after Token 30 card 450 × 1.05 = 472.50 | doc 71,783 / 33 | X 05:23: 71,783 / 33; Card 5,184 · Cash 63,417 · Easypaisa 3,182 | yes (Rs 473 half-up) |
| A after Token 31 split cash 1,000 + card 985 | doc 05:35: 73,768 / 34; Card 6,169 · Cash 64,417 | X 05:36: 73,768 / 34; Card 6,169 · Cash 64,417 | yes |
| A after Token 32 cash 2,088 (2,500 given) | doc 05:37: 75,856 / 35; Cash 66,505 | 73,768 + 2,088 | yes |
| Discounts / Free items A 13 Dec | 999 (Sana → Nadia) / 2,100 | X 999 / Comps 2,100 | yes |
| Unverified A | 3 · 3,182 · oldest 5:07 PM | X unverified 3 (3,182) | yes |
| Open bills A 05:36 | T4 4,389 · #21 2,088 · #32 2,088 | X T4 749 min flagged · #21 · #32 | yes |
| Void value A 13 Dec, after the after-print removal (05:22) | 450 (1) while Token 31 was open | should be 900 (2) | **NO: Q07-68** (900 / 2 only after Token 31 was paid, 05:35) |
| Void value A, removal before any print (Token 32) | not counted, also after payment | — | yes |
| Item sales A 13 Dec | 62,591 · Chicken Karahi 33 / 53,001 · Daal Mash 12 / 5,400 | Food cost 62,591, same rows | yes |
| Margins A 13 Dec | "—" with "No recipe" / "N not costed" for every item | Food cost "No recipe" / "Partial" | yes (Q07-1 fixed) |
| Sales A 9 Dec DR-0034 | 49,590 / 14 | Z 49,590 / 14 | yes |
| Payments by mode A 9 Dec | 32,200 / 17,067 / 323 | Z card 32,200 · cash in 17,118 out 51 · Easypaisa 323 | yes |
| **Payments taken by staff A 9 Dec** | **Sana 49,539** | **Z takings: Sana 49,641 + "Sana (cash back)" −51 = 49,590** | **NO: Q07-63** |
| Sales A 7 days 7–13 Dec | 371,779 (Σ of 7 day rows) | Σ days | yes |
| **Payments by staff A 7 days** | **371,728** | payment methods 371,779 | **NO: Q07-63** |
| Sales A Yesterday 12 Dec | 57,894 / 19 | round 2 Z 57,894 / 19 | yes |
| Leakage A 28 days (16 Nov – 13 Dec) | 71,948 | round 2's correct window 71,498 + today's 450 void | yes |
| Leakage A 7 days | 11,509, then 11,959 after Q07-68 counted | Σ kinds | yes |
| Sales B 13 Dec whole date | 4,782 / 4 | Z 3,622 + 1,160 | yes |
| All branches 13 Dec at 05:20 | 76,565 | 71,783 + 4,782 | yes |
| **All branches "Today" at 05:39** | **Rs 0 · all clear, A "No day open on this date"** | A X 75,856 open | **NO: Q07-65** |

## 3. Findings (new)
| id | sev | area | device + lang | exact steps | expected (spec) | actual | evidence |
|---|---|---|---|---|---|---|---|
| Q07-63 | BLOCKER | money / Sales | desktop 1917, en (hub page the same) | Branch A → Sales → Pick dates 9 Dec (DR-0034, the seeded day with a Rs 51 cash refund). Second way: 7 days. | §3.2 "Payments taken by staff … net per taker (C-7)"; R2 / R4 report-first; R5 same figures everywhere. 05's `takings_by_taker.amount_minor` is already in − out (docs.ts:1160 "Σ = the net"). | "Payments taken by staff · Sana Rs 49,539" while payment methods add up to 49,590 and the Z's takings show 49,590 (Sana 49,641, cash back −51). 7 days: staff 371,728 vs methods 371,779. The fold subtracts `out_minor` a second time: `fold.ts:436 net_minor: t.amount_minor - (t.out_minor ?? 0)`. Every day with a cash refund or give-back is under-stated by that amount. | panel Z 05:04:02; owner 9 Dec Sales text 05:04; hub page 9 Dec same 49,539; source lines |
| Q07-64 | BLOCKER | layout / owner app shell | desktop 1917 CSS px (screenshots 1456×819 at 80 % zoom), en + ur | Owner app → Branch A → Home (also Sales, Leakage). Scroll with the mouse wheel over the content, or press Page Down / Space. | §8 "Phone-first … kit parts"; "Leakage figures drill down to their evidence"; Q07-58 ruling "Row jumps scroll the content area only" (assumes a content area that scrolls). | Nothing moves. `.pos-page--fit` is `overflow-y: hidden` at 1,079 px, holding 2,112 px (Home), 2,219 px (Sales), 1,585 px (Leakage). No element can scroll except the side nav. The kit expects `.pos-shell__main > .pos-content { overflow-y: auto }` (bundle.css:1550), but the owner view puts `.ov-root` straight into `.pos-shell__main`, with no `.pos-content`. The owner can't reach Needs your eye, Open now, the payment / order-type splits, tax by class, items or the lower leakage kinds. The hub owner page scrolls (whole document). | ss_10660pvj8 (after wheel + PgDn); DOM audit 05:42 (scrollHeight / clientHeight per tab); bundle.css:1519, 1550 |
| Q07-65 | BLOCKER | All branches / business date | desktop, en (Yesterday too) | A's 13 Dec day open past 04:00. Panel "Open a day" on **B** at 05:38 opens **14 Dec** (past the 04:00 day end); B closes it (empty). Owner → Dashboard (All branches). | §20 "Today = the open session's business_date"; §8 landing "All branches (cards + combined total)"; D22 per-branch + combined; §8 "never shown as 0". | "Mon 14 Dec · today · 3 branches · Rs 0 · all clear". Card A: "No day open on this date", although A is open (X 75,856 / 35, 2 urgent rows, and Not live from 05:41). Combined Rs 0, needs your eye 0. The "Yesterday" chip shows A's live 13 Dec day as "Live". The cause is `OWNER_BRANCHES_SQL d = COALESCE($3, MAX(business_date) over all branches)`: one date for all branches, picked by the most advanced branch. It happens every night when one branch closes and reopens after its day end and another hasn't closed yet. | ss_3568crgbv; page text 05:39 (Today, then Yesterday); panel 05:38:41 / 05:38:45 |
| Q07-66 | MAJOR | sync / freshness (came in with the Q07-51 fix) | desktop, en | (a) A quiet for over 5 min (last change 05:11:32); 05:16:3x send Token 30 on A Counter; the regular tick at 05:16:44 pushes it. (b) Second way: right after a Reset (05:28:44 → first push 05:30:13). (c) Third: a set-aside open doc retried and stored (05:11:32). | v0.9.6: "open_as_of = the time of the open-doc version the cloud HOLDS"; §3.6 E15′ "Data delayed" only when the held data is more than 5 min old; §8 "Freshness is always visible" and true. | The cloud stores the new doc at 05:16:44, but the push's `open_as_of` is the previous version's time (05:11:32): `push.ts:88` uses `open_held_at` whenever this push itself carries the open doc. Owner API 05:17:26: `not_live: data_delayed since 05:16:44, as_of 05:11:32`, with the fresh figures labelled 5:11. It clears at the next tick. Same after a Reset ("data delayed", as of 5:22 AM, at 05:30:13) and after a set-aside retry (open_as_of 23:57:36Z after the 05:11:32 store). In steady trade the "as of" always lags one tick ("Live · 5:16 AM" over a doc built at 05:17:44). The first sale after any quiet spell of 5 min or more flashes an Urgent "Not live" row. | panel sync 05:17:04 / 05:17:48, doc 05:17:46; API 05:17:26; panel sync 05:11:36; API 05:30:13 |
| Q07-67 | MAJOR | freshness strip / range tabs | desktop, en | Panel "Key refused" A (05:37:43); after 3 min → Branch A → Sales or Leakage (Today, 7 days). | §8 "A stale figure is dimmed with its 'As of', never shown as 0 or as live"; §20 "A range that contains an open session is 'Live · as of'" (only while live). | The strip says "● Live · 5:37 AM" in green, right above the banner "Not live · hub offline since 5:37 AM". Home's strip is right ("Not live · as of 5:37 AM"). `RangeFreshness` takes `head.stale` (the browser's own read failed), never the view's `not_live`. | ss_475192tzu (7 days); zoom of Leakage and Sales Today 05:43 |
| Q07-68 | MAJOR | leakage / Q-5 after-print removal | desktop, en | A Counter: new takeaway Token 31 (Daal Mash + Chicken Karahi) → Send · pay later → Print check bill (5:21) → Remove / cancel 1 Daal Mash (05:22). Tick. Owner → Leakage Today. Then pay Token 31 (05:34) and look again. | §20 Q-5: "Read 9 includes item_removed rows whose line showed on a printed check … count as Void value with after_print and fire E6". | While Token 31 is open: doc void Rs 450 (1), after_print 1 (only the seeded void); owner "Void value · 1 time · 1 after bill printed · 450"; no new E6. After the bill is paid: void Rs 900 (2), after_print 2, total leakage 3,549 → 3,999. The removal only appears once the bill closes, and if the bill is cancelled it may never appear (not tried). Cause: read 9's after-print test joins `bill_orders` (or a seating's open bill); an open takeaway bill has no seating and, it seems, no `bill_orders` row until it is paid. The before-print removal (Token 32) correctly stays out, also after payment. | panel doc 05:23:02 vs 05:36:34; owner Leakage text 05:23; desk "Check bill printed 5:21 AM" zoom |
| Q07-69 | MAJOR | earlier hub / Reset wording and time | desktop, en | Back up A → restore to a replacement (05:24:14) → Reset on the replacement (gen 2, 05:24:36) → back to the original (05:24:41; it gets reset_required at 05:25:10) → Branch A Home at 05:26 and 05:27. Second way: Reset on the original (gen 3, 05:28:44) and watch until 05:31. | §3.6 compose `now` = `last_hub_time` when not live ("E15′, needs Reset, earlier hub"); "As of always the data's time"; §20 Q-2 wording; Q07-57 (earlier-hub wording only for a session that really came from an earlier hub). | 05:25–05:26:44: the branch's own open day (still trading on the original hub) is called "From an earlier hub · Not closed. This day was recorded by the branch's earlier hub, before it was replaced. It never closed there, so these are its figures up to 5:25 AM". The time then moves on to "5:26 AM" (API `now` = cloud now 05:26:35), although the data is from 05:23:44. From 05:26:44 "needs a Reset (was it replaced?)" appears correctly, but stacked over the same earlier-hub banner. After the correct Reset, until 05:30:13 the owner still saw "needs a Reset" and all 38 days marked earlier hub. 24 days still carried the mark at 05:31:38 (≤ 7 docs a tick). | page text 05:26:40, 05:27:30; API 05:26:35, 05:27:11, 05:29:39, 05:30:13, 05:31:38; panel 05:24:14–05:28:44 |
| Q07-70 | MINOR | All branches "as of" (operator's note) | desktop, en + ur | All branches while A is live and B closed (05:01, 05:20, 05:36). | §3.6 "'As of' always the data's time"; Q07-44. | Combined line "Rs 73,680 · as of 2:09 AM" (B's close time) under a card "Live · 5:01 AM". `AllBranches.tsx:111` takes the oldest card time, closed cards included. A closed branch's close time is final, not old, so the line says the total is 3 hours stale when A's part is live. Suggest: the oldest open or not-live card's time, else the newest close. | ss_8387s3snz; page text 05:20, 05:36 |
| Q07-71 | MINOR | consistency card vs Home | desktop, en + ur | During Q07-69 (needs Reset, earlier-hub unclosed day) → All branches card vs Branch A Home. | §8 / Q07-57: no comparison for an unclosed day; R5 same figures everywhere. | Card "Not live · Needs a Reset · Rs 71,783 · ↑ 2% above"; Home "no comparison for an unclosed day". | page text 05:27–05:28 (en, ur) |
| Q07-72 | NIT | hub owner page footer | hub :3702, 1917, en | Hub owner page → Home, bottom line. | §8 plain words. | "· Sun 13 Dec · as of 5:06 AM": a stray leading separator (the branch name is empty on the hub). The owner app reads "Branch A · Sun 13 Dec · …". | hub page text 05:06 |
| Q07-73 | NIT | B (takeaway café) Home | desktop, en | Branch B Home (13 Dec whole date). | D-3 standard product; §8 every chart one true sentence. | A takeaway-only café with no service charge shows "Dine in · 0% Rs 0 / Parking · 0% Rs 0" and "service charge Rs 0". A closed whole-day comparison carries the help text "compared at the same time of day". | B Home text 05:31 |

## 4. Re-test of round 2 findings, round 1 still-failing, questions
| id | was | now | evidence (exact steps, then a second way) |
|---|---|---|---|
| Q07-51 | BLOCKER | **FIXED** (but see Q07-66) | Exact steps: panel "Force a not-accepted doc" A 05:10:08 → Token 5 card 1,890 → Token 29 cash 522 → tick 05:11:32. The owner showed "Not live · data delayed since 5:10 AM · Figures are as of 4:57 AM · Rs 68,898", true for the doc the cloud held. It recovered by itself: the next rebuild (new hash) retried the set-aside doc, which was stored (71,310 / 32), and Live came back at 05:11:44. Second way: force 05:18:03 → check print on T4 → rejected 05:18:44 (set_aside 1, DOC_BRANCH_MISMATCH). Hub tile "1 day not accepted"; the next desk changes rebuilt it, and it was accepted at 05:22:44. No "Live" with old figures was ever seen. |
| Q07-52 | MAJOR | FIXED | 05:02: Sales "Today" = "Sales after returns · Sun 13 Dec · Rs 68,898", strip Live. Second way: the hub page and owner-a show the same; Urdu "آج · ⁨13 Dec⁩". |
| Q07-53 | MAJOR | FIXED | 7 days = 7 Dec – 13 Dec (Σ 371,779 = 7 day rows); 28 days = 16 Nov – 13 Dec. Second way: hub page the same windows; Urdu "7 دن · ⁨7 Dec – 13 Dec⁩". |
| Q07-54 | MAJOR | FIXED | Header "Today · 13 Dec" on owner, owner-a and the hub page; Urdu "آج". Second way: Yesterday = "12 Dec" on all three. |
| Q07-55 | MAJOR | FIXED | Yesterday 12 Dec "Closed · as of 11:30 PM"; Today and 7 days (open day inside) "Live · 5:04 AM". Second way: Leakage the same; hub page the same. (A separate defect, Q07-67: the range strip ignores Not live.) |
| Q07-56 | MAJOR | FIXED | B Home with no day picked: "Whole date: DR-0022 + DR-0023", Rs 4,782 / 4; no "this day only" note. Second way: Urdu B Home ("DR-0024" after the 14 Dec session). |
| Q07-57 | MAJOR | PARTLY | Home: "From an earlier hub · not closed · Rs 71,783", no "Closed / all clear" (05:26). The All-branches card in the pure earlier-hub state (before needs-Reset) was not captured in the 2-min window; with needs-Reset the card shows "Not live · Needs a Reset" (Q07-71). See also Q07-69. |
| Q07-58 | MINOR | **STILL FAILS** (root cause Q07-64) | No element scrolls on the owner app (Q07-64), so `scrollInContent` falls back to `scrollIntoView`, which moves the overflow-hidden shell. A `scroll_to` on the Not-live row clipped the side nav and left a blank band (05:42 screenshot). |
| Q07-59 | MINOR | FIXED | owner-a `#/dashboard/<A>?tab=home&day=<B day id>` → "This day isn't available · Open the newest day". Second way: owner-a `#/dashboard/<B>` → "You can't see this branch's figures." |
| Q07-60 | MINOR | FIXED | Tile "1 day not accepted · last sent 5:18 AM" (singular, no "Up to date"). Second way: after recovery "Up to date · 0 min ago · last sent 5:31 AM". |
| Q07-61 | NIT | FIXED (code + partly seen) | `Home.tsx:249-256`: Rs 0 and the usual, no chip, when 0. B 13 Dec "vs a usual whole Sunday · Rs 0" with no "× usual" chip. A live Rs 0 tile was not reachable (today has leakage). |
| Q07-62 | MINOR | FIXED | Original hub in reset_required: banner "Owner sync was reset by another hub or a restore. Press Reset if this is the branch's hub." above the tiles, tile "Reset required · last sent 5:23 AM". |
| Q07-1 | BLOCKER | FIXED | 13 Dec items: every margin "—" with "No recipe" / "33 not costed"; Food cost shows "No recipe" / "Partial", the same rows and the same 62,591. Second way: 12 Dec and 7 days, all "—", no 100 %. |
| Q07-10 | MAJOR | FIXED (as accepted) | owner-a signed out 05:32: refresh → 401 REFRESH_TOKEN_INVALID (twice). Old access token → 200 on home with 36 min left (accepted for the pilot). |
| Q07-11 | MAJOR | FIXED | All branches visible, no reload: A 71,783 (05:33:50) → 73,768 (05:36:20) after the Token 31 payment. |
| Q07-19 | MINOR | **STILL FAILS** | C card "No day open on this date" / Urdu "اس تاریخ کو کوئی دن نہیں کھلا"; C page "No data from this branch yet" with no freshness line. "Not synced yet" only shows when the hub never pushed (`synced:false`); C heartbeats, so it never shows. See Q-12. |
| Q07-25 | MINOR | FIXED | Leakage 7 days: hero "0.6× usual" chip spaced from its text; kind titles on their own line ("Discounts" / "4 times · 2.2× usual"). |
| Q07-37 | NIT | NOT RUN | Needs a 391 px window; resize is ignored and popups / iframes are blocked. |
| Q07-42 | MINOR | FIXED | Strip "3 branches · Rs 77k so far · 4 things to look at · 1 day closed" (no "all live"). |
| Q-1 | Q | FIXED | Key refused → "Not live · hub offline"; the sheet adds "If the hub is on and has internet, the hub's key may be refused or it may need a Reset: check the hub admin page." |
| Q-2 | Q | FIXED after 3 min | 05:27:11 API `hub_replaced`, Home "Not live · The branch hub needs a Reset (was it replaced?)", card "Needs a Reset" (en, ur), owner-a the same. The first 2 minutes and the post-Reset window are wrong: Q07-69. |
| Q-3 | Q | FIXED | 05:06 hub page "Live · 5:06 AM" vs cloud "Live · 5:05 / 5:06": both are worker-check times. |
| Q-4 | Q | FIXED | "Now" sits under the right end of the axis ("5 AM / Now", "6 AM / Now"). |
| Q-5 | Q | PARTLY → Q07-68 | Counted only once the takeaway bill is paid; the removal before any print stays out. Desk note (not 07): after a check print the desk still offers "Later · can be removed" with no void (Q-13). |
| Q-6, Q-7, Q-9, Q-10 | Q | accepted in v0.9.6, not re-run | — |
| Q-8 | Q | STILL FAILS (NIT) | Header dates are isolated; the summary strip "Mon 14 Dec بند ہوا · Rs 0 …", "واپسی کے بعد فروخت · Mon 14 Dec" and the footer "Branch B · Mon 14 Dec · 5:38 AM تک" have no isolates. |

## 5. Scenario coverage (written before the run's later steps; result after)
Conditions: D desktop 1917 · T tablet · P phone · en / ur · branch · session · sync · user (O owner, OA owner-a, M manager on the hub page, Ca cashier).
Totals: 107 PASS (6 of them later FAIL), 18 FAIL, 5 PARTLY, 1 QUESTION, 60 BLOCKED (window size), 69 NOT RUN.

| id | area | conditions | scenario | result |
|---|---|---|---|---|
| S301 | T | D1917 en A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | PASS — "Today · 13 Dec", Live, footer "Sun 13 Dec" (owner 05:02, owner-a 05:08, hub page 05:06) |
| S302 | T | D1917 en A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | PASS — "Today · 13 Dec", Live, footer "Sun 13 Dec" (owner 05:02, owner-a 05:08, hub page 05:06) |
| S303 | T | D1917 en A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | PASS — "Today · 13 Dec", Live, footer "Sun 13 Dec" (owner 05:02, owner-a 05:08, hub page 05:06) |
| S304 | T | D1917 ur A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | PASS — "آج · ⁨13 Dec⁩", "لائیو" |
| S305 | T | D1917 ur A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | NOT RUN (time) |
| S306 | T | D1917 ur A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | NOT RUN (time) |
| S307 | T | T1280 en A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S308 | T | T1280 en A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S309 | T | T1280 en A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S310 | T | T1280 ur A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S311 | T | T1280 ur A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S312 | T | T1280 ur A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S313 | T | T800 en A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S314 | T | T800 en A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S315 | T | T800 en A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S316 | T | T800 ur A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S317 | T | T800 ur A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S318 | T | T800 ur A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S319 | T | P390 en A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S320 | T | P390 en A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S321 | T | P390 en A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S322 | T | P390 ur A open Day1 past midnight O | owner app: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S323 | T | P390 ur A open Day1 past midnight OA | owner-a: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S324 | T | P390 ur A open Day1 past midnight M | hub owner page: header chip "Today · 13 Dec", strip Live, Home footer date = 13 Dec (never 14 Dec) | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S325 | T | D1917 en A open O | Sales → Today: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S326 | T | D1917 en A open M | Sales → Today: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S327 | T | D1917 en A open O | Leakage → Today: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S328 | T | D1917 en A open M | Leakage → Today: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S329 | T | D1917 en A open O | Sales → Yesterday: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S330 | T | D1917 en A open M | Sales → Yesterday: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S331 | T | D1917 en A open O | Leakage → Yesterday: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S332 | T | D1917 en A open M | Leakage → Yesterday: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S333 | T | D1917 en A open O | Sales → 7 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S334 | T | D1917 en A open M | Sales → 7 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S335 | T | D1917 en A open O | Leakage → 7 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S336 | T | D1917 en A open M | Leakage → 7 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S337 | T | D1917 en A open O | Sales → 28 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S338 | T | D1917 en A open M | Sales → 28 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S339 | T | D1917 en A open O | Leakage → 28 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S340 | T | D1917 en A open M | Leakage → 28 days: header range = business dates ending 13 Dec; strip Live when the open day is inside, Closed only when all closed | PASS — Today 13 Dec / Yesterday 12 Dec "Closed · as of 11:30 PM" / 7 days 7–13 Dec / 28 days 16 Nov–13 Dec, Live where the open day is inside (owner and hub page the same) |
| S341 | T | D1917 ur A open O | Urdu Today chip label + isolated date + strip word | PASS — آج / کل / 7 دن / 28 دن with isolated dates; strip لائیو / بند |
| S342 | T | D1917 ur A open O | Urdu Yesterday chip label + isolated date + strip word | PASS — آج / کل / 7 دن / 28 دن with isolated dates; strip لائیو / بند |
| S343 | T | D1917 ur A open O | Urdu 7 days chip label + isolated date + strip word | PASS — آج / کل / 7 دن / 28 دن with isolated dates; strip لائیو / بند |
| S344 | T | D1917 ur A open O | Urdu 28 days chip label + isolated date + strip word | PASS — آج / کل / 7 دن / 28 دن with isolated dates; strip لائیو / بند |
| S345 | T | D1917 en All O | All branches "Sun 13 Dec · today"; Yesterday = 12 Dec for every card | PASS at 05:01 ("Sun 13 Dec · today", Yesterday 12 Dec); FAIL from 05:38 — Q07-65 (B opened 14 Dec → A vanishes) |
| S346 | T | D1917 en All O | Combined "as of" with A live + B closed: what time does it name? | FAIL — Q07-70 ("as of 2:09 AM" = closed B, while A is live 5:01) |
| S347 | T | D1917 en B closed Day2 O | B card/Home: "Day closed", whole date DR-0022 + DR-0023 | PASS — "Whole date: DR-0022 + DR-0023", Day closed 2:09 AM, Rs 4,782 / 4 |
| S348 | T | D1917 en C none O | C card + C page: "Not synced yet" / no false "No day open" | FAIL — Q07-19 still (card "No day open on this date", page "No data from this branch yet", no freshness line) |
| S349 | M | D1917 en 13 Dec live O | Sales/bills/avg vs X | PASS — 68,898/30 (05:02), 71,310/32, 71,783/33, 73,768/34, 75,856/35 = X / expected |
| S350 | M | D1917 en 13 Dec live O | payments by mode vs X | PASS — 05:23 Card 5,184 · Cash 63,417 · Easypaisa 3,182 = X; 05:36 Card 6,169 · Cash 64,417 = X |
| S351 | M | D1917 en 13 Dec live O | tax lines vs X 1:1 | PARTLY — 3 lines shown 1:1 (labels as X); amounts compared to the doc total only (8,961 at 05:02 = Σ lines) |
| S352 | M | D1917 en 13 Dec live O | takings by staff vs X | PASS on 13 Dec (Sana = Sales, no refund today) — but see S357 |
| S353 | M | D1917 en 13 Dec live O | order type Σ = Sales | PASS — order type Σ 68,898; hourly bars Σ = Sales (5 PM … 4 AM) |
| S354 | M | D1917 en 13 Dec live O | hourly Σ = Sales | PASS — order type Σ 68,898; hourly bars Σ = Sales (5 PM … 4 AM) |
| S355 | M | D1917 en 13 Dec live O | open bills due + ages vs X | PASS — open bills T4 / #5 / #21 then T4 / #21 / #31 / #32 = X list; ages within 1 min of X |
| S356 | M | D1917 en 13 Dec live O | unverified count/value vs X | PASS — 3 · Rs 3,182, oldest 5:07 PM = X unverified 3 (3,182) |
| S357 | M | D1917 en 9 Dec DR-0034 O | payments by staff vs Z (cash refund day) | FAIL — Q07-63 (owner Sana 49,539 vs desk takings 49,590) |
| S358 | M | D1917 en 9 Dec DR-0034 O | payments by mode vs Z | PASS — 32,200 / 17,067 / 323 = Z (cash in 17,118 − out 51) |
| S359 | M | D1917 en 8 Dec DR-0033 O | Sales/bills vs Z | NOT RUN this round (round 2 PASS; regression sweep only for 7-day totals and 12 Dec) |
| S360 | M | D1917 en 8 Dec DR-0033 O | tax lines vs Z | NOT RUN this round (round 2 PASS; regression sweep only for 7-day totals and 12 Dec) |
| S361 | M | D1917 en 8 Dec DR-0033 O | void split before/after print | NOT RUN this round (round 2 PASS; regression sweep only for 7-day totals and 12 Dec) |
| S362 | M | D1917 en 7 Dec DR-0032 O | comps net of removal = 900 | NOT RUN this round (round 2 PASS; regression sweep only for 7-day totals and 12 Dec) |
| S363 | M | D1917 en 12 Dec B DR-0021 O | Sales 13,723 / 9, leak 100 | NOT RUN this round (round 2 PASS; regression sweep only for 7-day totals and 12 Dec) |
| S364 | M | D1917 en 7 days O | Σ days = range total | PASS — 7 days Σ days 371,779 |
| S365 | M | D1917 en 7 days O | payments by staff Σ = payments by mode Σ | FAIL — Q07-63 (staff 371,728 vs modes 371,779) |
| S366 | M | D1917 en 28 days O | window = last 28 business dates | PASS — 16 Nov – 13 Dec (28 business dates), leakage 71,948 = round-2 71,498 + today's 450 |
| S367 | M | D1917 en All branches today O | combined = A + B | PASS 05:20 (76,565 = 71,783 + 4,782); FAIL 05:39 (Rs 0 · all clear) — Q07-65 |
| S368 | M | D1917 en All branches Yesterday O | combined = 12 Dec A + B | PASS — Yesterday card A 57,894 / 19 (12 Dec) |
| S369 | B | D1917 en A shift short Rs 499 O | E1 boundary at Rs 499 (none / medium / medium / high) | NOT RUN (time: needs a counted shift with a set difference on the desk) |
| S370 | B | D1917 en A shift short Rs 500 O | E1 boundary at Rs 500 (none / medium / medium / high) | NOT RUN (time: needs a counted shift with a set difference on the desk) |
| S371 | B | D1917 en A shift short Rs 1,999 O | E1 boundary at Rs 1,999 (none / medium / medium / high) | NOT RUN (time: needs a counted shift with a set difference on the desk) |
| S372 | B | D1917 en A shift short Rs 2,000 O | E1 boundary at Rs 2,000 (none / medium / medium / high) | NOT RUN (time: needs a counted shift with a set difference on the desk) |
| S373 | B | D1917 en A today O | E4 positive: discounts ≥ 1.5× usual and ≥ Rs 1,000 | NOT RUN (time) |
| S374 | B | D1917 en A today O | E4 negative: Rs 999 discount → no E4 | PASS — Rs 999 discount today, no E4 row |
| S375 | M | D1917 en A today O | return + refund on a paid bill: Sales drops, Returns kind, by mode out | PARTLY — seeded 9 Dec return 51 / cash out 51 checked (it exposed Q07-63); no live return made |
| S376 | M | D1917 en A today O | reopen after print (live) → E6 reopen row | NOT RUN (time) |
| S377 | M | D1917 en A today O | deal with a void inside → Void value line, deal row in items | NOT RUN (time) |
| S378 | M | D1917 en A today O | comp → remove → re-comp: Free items net once | NOT RUN (time) |
| S379 | M | D1917 en A today O | card .50 rounding (Rs 472.50) = X | PASS — card 450 × 1.05 = 472.50 → Rs 473; doc 71,783 = 71,310 + 473 |
| S380 | M | D1917 en A today O | cash with change (600 for 522): Cash in − out = X | PASS — 600 given for 522 (change 78): Cash 63,417 = X; 2,500 for 2,088 (change 412) later |
| S381 | Q5 | D1917 en A open O | line removed after print: Void value + E6 only when after print | FAIL — Q07-68 (not counted while the takeaway bill is open; counted after it was paid) |
| S382 | Q5 | D1917 en A open M | line removed after print: Void value + E6 only when after print | NOT RUN on the hub page (same compose; the doc shows the same count) |
| S383 | Q5 | D1917 en A open O | line removed before print: Void value + E6 only when after print | PASS — removal before any print never counted, also after the bill was paid |
| S384 | Q5 | D1917 en A open M | line removed before print: Void value + E6 only when after print | NOT RUN on the hub page |
| S385 | S | D1917 en A open O | forced not-accepted doc + 2 payments: owner state true within 5 min, recovers, figures = X | PASS — "Not live · data delayed since 5:10 AM · figures as of 4:57 AM · Rs 68,898"; recovered by itself at the next rebuild |
| S386 | S | D1917 en A open M | forced not-accepted doc + 2 payments: owner state true within 5 min, recovers, figures = X | PASS — hub tile "1 day not accepted · last sent 5:18 AM" (2nd drill) |
| S387 | S | D1917 en A open O | forced not-accepted doc + no more activity: owner state true within 5 min, recovers, figures = X | NOT RUN cleanly — my next desk change rebuilt the doc (new hash) and it retried, so the "nothing else happens" case was not isolated |
| S388 | S | D1917 en A open M | forced not-accepted doc + no more activity: owner state true within 5 min, recovers, figures = X | NOT RUN cleanly — my next desk change rebuilt the doc (new hash) and it retried, so the "nothing else happens" case was not isolated |
| S389 | S | D1917 en A open O | quiet 5+ min then first sale (no failure): owner state true within 5 min, recovers, figures = X | FAIL — Q07-66 (false "Data delayed" after a 5 min quiet spell, no failure at all) |
| S390 | S | D1917 en A open M | quiet 5+ min then first sale (no failure): owner state true within 5 min, recovers, figures = X | NOT RUN (hub page has no E15′) |
| S391 | S | D1917 en A open O | black-hole cut: owner state true within 5 min, recovers, figures = X | PARTLY — black hole only used during Reset (S405) |
| S392 | S | D1917 en A open M | black-hole cut: owner state true within 5 min, recovers, figures = X | PARTLY — black hole only used during Reset (S405) |
| S393 | S | D1917 en A open O | refused cut: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S394 | S | D1917 en A open M | refused cut: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S395 | S | D1917 en A open O | key refused: owner state true within 5 min, recovers, figures = X | PASS on Home ("Not live · hub offline since 5:37 AM", sheet names the key / Reset) — FAIL on Sales / Leakage strip: Q07-67 |
| S396 | S | D1917 en A open M | key refused: owner state true within 5 min, recovers, figures = X | NOT RUN (hub tile during key refused not read) |
| S397 | S | D1917 en A open O | cloud stop/start: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S398 | S | D1917 en A open M | cloud stop/start: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S399 | S | D1917 en A open O | restore drill → Reset on replacement → original (Q-2): owner state true within 5 min, recovers, figures = X | PASS after 3 min ("needs a Reset (was it replaced?)") — FAIL in the first 2 min and after the Reset: Q07-69 |
| S400 | S | D1917 en A open M | restore drill → Reset on replacement → original (Q-2): owner state true within 5 min, recovers, figures = X | PASS — hub banner "Owner sync was reset by another hub or a restore. Press Reset if this is the branch's hub." |
| S401 | S | D1917 en A open O | restore exact (Q07-47): owner state true within 5 min, recovers, figures = X | NOT RUN (time; round 2 PASS) |
| S402 | S | D1917 en A open M | restore exact (Q07-47): owner state true within 5 min, recovers, figures = X | NOT RUN (time; round 2 PASS) |
| S403 | S | D1917 en A open O | empty hub (earlier hub): owner state true within 5 min, recovers, figures = X | NOT RUN (time; round 2 PASS) |
| S404 | S | D1917 en A open M | empty hub (earlier hub): owner state true within 5 min, recovers, figures = X | NOT RUN (time; round 2 PASS) |
| S405 | S | D1917 en A open O | cut during Reset: owner state true within 5 min, recovers, figures = X | PASS — Reset during a black hole → 503 SERVICE_UNAVAILABLE after 20.2 s, generation unchanged |
| S406 | S | D1917 en A open M | cut during Reset: owner state true within 5 min, recovers, figures = X | NOT RUN |
| S407 | S | D1917 en A open O | cut during day close: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S408 | S | D1917 en A open M | cut during day close: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S409 | S | D1917 en A open O | payment during a tick: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S410 | S | D1917 en A open M | payment during a tick: owner state true within 5 min, recovers, figures = X | NOT RUN (time) |
| S411 | S | D1917 en A O | All-branches card + Home strip wording for needs Reset | PASS — card "Not live · since 5:23 AM · Needs a Reset", Home banner |
| S412 | S | D1917 ur A O | All-branches card + Home strip wording for needs Reset | PASS — card "لائیو نہیں · 5:23 AM سے · ری سیٹ چاہیے" |
| S413 | S | D1917 en A O | All-branches card + Home strip wording for earlier hub | FAIL — Q07-69 (own running day called "recorded by the earlier hub … never closed there") |
| S414 | S | D1917 ur A O | All-branches card + Home strip wording for earlier hub | NOT RUN |
| S415 | S | D1917 en A O | All-branches card + Home strip wording for data delayed | PASS — "Not live · data delayed since 5:10 AM" (Home + card) |
| S416 | S | D1917 ur A O | All-branches card + Home strip wording for data delayed | NOT RUN |
| S417 | S | D1917 en A O | All-branches card + Home strip wording for hub offline | PASS — Home "Not live · hub offline since 5:37 AM"; card not read |
| S418 | S | D1917 ur A O | All-branches card + Home strip wording for hub offline | NOT RUN |
| S419 | S | D1917 en A O | All-branches card + Home strip wording for not synced yet | FAIL — Q07-19 (C: "No day open on this date") |
| S420 | S | D1917 ur A O | All-branches card + Home strip wording for not synced yet | FAIL — Q07-19 (C: "اس تاریخ کو کوئی دن نہیں کھلا") |
| S421 | S | D1917 en A OA | owner-a during needs-Reset: only A, banner shown | PASS — owner-a saw only A with "needs a Reset (was it replaced?)" (05:27) |
| S422 | S | D1917 ur A M | refused cut: hub tile wording in Urdu, Reset disabled reason | NOT RUN |
| S423 | P | API OA | owner-a branches → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S424 | P | API OA | owner-a days → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S425 | P | API OA | owner-a home → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S426 | P | API OA | owner-a sales → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S427 | P | API OA | owner-a leaks → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S428 | P | API OA | owner-a staff → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S429 | P | API OA | owner-a branches/B → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S430 | P | API OA | owner-a home?day=B id → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S431 | P | API OA | owner-a sales?branch=B → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S432 | P | API OA | owner-a leaks?branch=C → only A / 404 / 403, no B/C data | PASS — 13 probes: B/C → 404 BRANCH_NOT_FOUND, A + B day id → 404 BUSINESS_DAY_NOT_FOUND, branches?date → 1 card, no B/C id in any body; 32-day / inverted / duplicate branch_id → 400 |
| S433 | P | API signed out | signed-out access token on branches (accepted Q07-10: ≤60 min) + refresh token revoked | PASS (as accepted) — after sign-out: refresh → 401 REFRESH_TOKEN_INVALID (twice); old access token → 200 on home, 36 min left |
| S434 | P | API signed out | signed-out access token on home (accepted Q07-10: ≤60 min) + refresh token revoked | PASS (as accepted) — after sign-out: refresh → 401 REFRESH_TOKEN_INVALID (twice); old access token → 200 on home, 36 min left |
| S435 | P | API signed out | signed-out access token on sales (accepted Q07-10: ≤60 min) + refresh token revoked | PASS (as accepted) — after sign-out: refresh → 401 REFRESH_TOKEN_INVALID (twice); old access token → 200 on home, 36 min left |
| S436 | P | API forged | expired / alg none / widened JWT → 401 | NOT RUN (round 2 PASS) |
| S437 | P | hub cashier | Sana (cashier) cannot open /admin/owner/ | NOT RUN |
| S438 | P | hub Ali | Ali (cashier) on A Manager desk owner page refused | PASS (partly) — the A Manager desk owner page offers Omar / Imran / Nadia only; Ali is not listed |
| S439 | P | hub Bilal | order_taker on owner page refused | NOT RUN |
| S440 | P | hub shared A Counter | A Counter token on owner reads → 401 | NOT RUN |
| S441 | P | D1917 en O | deep link to a day id of another branch → "This day isn't available" | NOT RUN |
| S442 | P | D1917 en OA | deep link to a day id of another branch → "This day isn't available" | PASS — "This day isn't available · Open the newest day" |
| S443 | V | panel grep A | customer name Urdu+emoji: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S444 | V | panel grep A | phone 03xx: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S445 | V | panel grep A | phone +92: never in push / cloud docs / owner API / screens | PARTLY — "+92 300 765 4321" only inside the order note (no +92 phone field used) |
| S446 | V | panel grep A | phone 3xx bare: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S447 | V | panel grep A | CNIC in note: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S448 | V | panel grep A | plate in note: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S449 | V | panel grep A | Urdu address in note: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S450 | V | panel grep A | card approval code: never in push / cloud docs / owner API / screens | PASS — values typed on Token 30 / card slips; owner API (8 reads, 90 KB) and 5 owner screens (DOM + title + URL) have none; panel grep A CLEAN (last push, 38 cloud docs, hub docs) |
| S451 | V | panel grep A | kitchen note: never in push / cloud docs / owner API / screens | NOT RUN (no kitchen / discount note typed this round) |
| S452 | V | panel grep A | discount note: never in push / cloud docs / owner API / screens | NOT RUN (no kitchen / discount note typed this round) |
| S453 | V | owner screens DOM | grep all owner screens + titles + URLs for seeded private values | PASS — 0 hits in 73,719 chars of owner DOM |
| S454 | L | P390 en A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S455 | L | P390 ur A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S456 | L | T800 en A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S457 | L | T800 ur A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S458 | L | T1280 en A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S459 | L | T1280 ur A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S460 | L | D1920 en A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | FAIL — Q07-64 (Home, Sales and Leakage cannot be scrolled; content below ~1,080 px unreachable) |
| S461 | L | D1920 ur A O | no overlap, no text < 14 px, Pick dates reachable, long Urdu staff name wraps | FAIL — Q07-64 (Home, Sales and Leakage cannot be scrolled; content below ~1,080 px unreachable) |
| S462 | L | D1917 en A O | Total leakage tile shows "Rs" and comparison | PASS by design (Rs 0 when 0, kit amount otherwise) — see Q07-61 |
| S463 | L | D1917 en A M | hub owner page footer line text | FAIL — Q07-72 (footer "· Sun 13 Dec · as of 5:06 AM") |
| S464 | L | D1917 en A O | busiest-hour usual when baseline hour is 0 | QUESTION — Q-11 ("Busiest hour … 4 AM–5 AM … (usual —)") |
| S465 | N | D1917 en A O | back/forward across tabs | NOT RUN |
| S466 | N | D1917 en A O | refresh on Leakage kind | NOT RUN |
| S467 | N | D1917 en A O | deep link range=28 | PASS — URL range / from / to restored on reload (7 days, 9 Dec custom) |
| S468 | N | D1917 en A O | page left open 20+ min | NOT RUN (the 25-min tab was in the background, where re-reads stop by design) |
| S469 | N | D1917 en A O | All branches left open 60 s re-read | PASS — All branches went 71,783 → 73,768 by itself (05:33:50 → 05:36:20, tab visible) |
| S470 | N | D1917 en A O | bookmark of Yesterday after midnight | NOT RUN |
| S471 | N | D1917 en A O | token expiry while page open | NOT RUN |
| S472 | C | D1917 en A O+M | Home = Sales = Leakage = card = hub page same minute | PASS — 05:02–05:06 Home = Sales = Leakage = card = hub page (68,898 · 3,549 · 30 bills) |
| S473 | C | D1917 en A O+M | hub page vs cloud during forced reject | NOT RUN |
| S474 | C | D1917 en A O+M | X vs owner after each payment | PASS — 6 payments, owner = X each time (except S357) |
| S475 | C | D1917 en A O+M | combined vs per-branch | PASS until 05:38, then FAIL — Q07-65 |
| S476 | C | D1917 en A O+M | strip vs body on every tab | FAIL — Q07-67 (range strip "Live" over a "Not live" banner) |
| S477 | D | D1917 en/ur B M+O | Day 3 on one date (B) | FAIL / new state — "Open a day" after 04:00 opened 14 Dec on B (not Day 3 of 13 Dec) → Q07-65 |
| S478 | D | D1917 en/ur B M+O | refused close (shift open) in Urdu | NOT RUN — the empty 14 Dec session closed at once (no shift open, nothing to block) |
| S479 | D | D1917 en/ur B M+O | close B Day 3 then whole-date Home | PASS — B Home "Today · 14 Dec", DR-0024 closed, Rs 0 |
| S480 | D | D1917 en/ur B M+O | open the NEXT day on B (last step) | NOT RUN on purpose (optional last step; B already moved to 14 Dec by S477) |
| S481 | X | P390 en open O | Home strip + header + card agree on state "open" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S482 | X | P390 ur open O | Home strip + header + card agree on state "open" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S483 | X | T800 en open O | Home strip + header + card agree on state "open" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S484 | X | T800 ur open O | Home strip + header + card agree on state "open" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S485 | X | T1280 en open O | Home strip + header + card agree on state "open" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S486 | X | T1280 ur open O | Home strip + header + card agree on state "open" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S487 | X | D1920 en open O | Home strip + header + card agree on state "open" | PASS — card "Live · 5:17 AM" = Home strip |
| S488 | X | D1920 ur open O | Home strip + header + card agree on state "open" | PASS — card "لائیو" = Home |
| S489 | X | P390 en closed O | Home strip + header + card agree on state "closed" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S490 | X | P390 ur closed O | Home strip + header + card agree on state "closed" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S491 | X | T800 en closed O | Home strip + header + card agree on state "closed" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S492 | X | T800 ur closed O | Home strip + header + card agree on state "closed" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S493 | X | T1280 en closed O | Home strip + header + card agree on state "closed" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S494 | X | T1280 ur closed O | Home strip + header + card agree on state "closed" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S495 | X | D1920 en closed O | Home strip + header + card agree on state "closed" | PASS — B "Day closed · 2:09 AM" on card and Home (en, ur) |
| S496 | X | D1920 ur closed O | Home strip + header + card agree on state "closed" | PASS — B "Day closed · 2:09 AM" on card and Home (en, ur) |
| S497 | X | P390 en Day 2 O | Home strip + header + card agree on state "Day 2" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S498 | X | P390 ur Day 2 O | Home strip + header + card agree on state "Day 2" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S499 | X | T800 en Day 2 O | Home strip + header + card agree on state "Day 2" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S500 | X | T800 ur Day 2 O | Home strip + header + card agree on state "Day 2" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S501 | X | T1280 en Day 2 O | Home strip + header + card agree on state "Day 2" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S502 | X | T1280 ur Day 2 O | Home strip + header + card agree on state "Day 2" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S503 | X | D1920 en Day 2 O | Home strip + header + card agree on state "Day 2" | PASS — B whole date note |
| S504 | X | D1920 ur Day 2 O | Home strip + header + card agree on state "Day 2" | NOT RUN |
| S505 | X | P390 en earlier hub O | Home strip + header + card agree on state "earlier hub" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S506 | X | P390 ur earlier hub O | Home strip + header + card agree on state "earlier hub" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S507 | X | T800 en earlier hub O | Home strip + header + card agree on state "earlier hub" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S508 | X | T800 ur earlier hub O | Home strip + header + card agree on state "earlier hub" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S509 | X | T1280 en earlier hub O | Home strip + header + card agree on state "earlier hub" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S510 | X | T1280 ur earlier hub O | Home strip + header + card agree on state "earlier hub" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S511 | X | D1920 en earlier hub O | Home strip + header + card agree on state "earlier hub" | FAIL — Q07-69 |
| S512 | X | D1920 ur earlier hub O | Home strip + header + card agree on state "earlier hub" | NOT RUN |
| S513 | X | P390 en needs Reset O | Home strip + header + card agree on state "needs Reset" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S514 | X | P390 ur needs Reset O | Home strip + header + card agree on state "needs Reset" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S515 | X | T800 en needs Reset O | Home strip + header + card agree on state "needs Reset" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S516 | X | T800 ur needs Reset O | Home strip + header + card agree on state "needs Reset" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S517 | X | T1280 en needs Reset O | Home strip + header + card agree on state "needs Reset" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S518 | X | T1280 ur needs Reset O | Home strip + header + card agree on state "needs Reset" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S519 | X | D1920 en needs Reset O | Home strip + header + card agree on state "needs Reset" | PASS — card and Home agree on "needs a Reset" (en, ur); but see Q07-71 for the card's "2% above" |
| S520 | X | D1920 ur needs Reset O | Home strip + header + card agree on state "needs Reset" | PASS — card and Home agree on "needs a Reset" (en, ur); but see Q07-71 for the card's "2% above" |
| S521 | X | P390 en not synced O | Home strip + header + card agree on state "not synced" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S522 | X | P390 ur not synced O | Home strip + header + card agree on state "not synced" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S523 | X | T800 en not synced O | Home strip + header + card agree on state "not synced" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S524 | X | T800 ur not synced O | Home strip + header + card agree on state "not synced" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S525 | X | T1280 en not synced O | Home strip + header + card agree on state "not synced" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S526 | X | T1280 ur not synced O | Home strip + header + card agree on state "not synced" | BLOCKED — the window could not be resized (side-panel Chrome ignores resize; popups and iframes are blocked), so only the 1917 px desktop was available |
| S527 | X | D1920 en not synced O | Home strip + header + card agree on state "not synced" | FAIL — Q07-19 |
| S528 | X | D1920 ur not synced O | Home strip + header + card agree on state "not synced" | FAIL — Q07-19 |
| S529 | X | D1917 en A open O | O sees the right page/refusal and the same state word for "open" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S530 | X | D1917 en A needs Reset O | O sees the right page/refusal and the same state word for "needs Reset" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S531 | X | D1917 en A data delayed O | O sees the right page/refusal and the same state word for "data delayed" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S532 | X | D1917 en A open OA | OA sees the right page/refusal and the same state word for "open" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S533 | X | D1917 en A needs Reset OA | OA sees the right page/refusal and the same state word for "needs Reset" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S534 | X | D1917 en A data delayed OA | OA sees the right page/refusal and the same state word for "data delayed" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S535 | X | D1917 en A open M | M sees the right page/refusal and the same state word for "open" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S536 | X | D1917 en A needs Reset M | M sees the right page/refusal and the same state word for "needs Reset" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S537 | X | D1917 en A data delayed M | M sees the right page/refusal and the same state word for "data delayed" | PASS — same state word on Home / card / hub tile for open, needs Reset, data delayed (owner 05:02–05:36; owner-a 05:08–05:31; Imran on the hub) |
| S538 | X | D1917 en A open Ca | Ca sees the right page/refusal and the same state word for "open" | NOT RUN (cashier on the owner page not tried) |
| S539 | X | D1917 en A needs Reset Ca | Ca sees the right page/refusal and the same state word for "needs Reset" | NOT RUN (cashier on the owner page not tried) |
| S540 | X | D1917 en A data delayed Ca | Ca sees the right page/refusal and the same state word for "data delayed" | NOT RUN (cashier on the owner page not tried) |
| S541 | H | D1917 en mixed | Reset double tap → generations | NOT RUN (time) |
| S542 | H | D1917 en mixed | Reset while a push is in flight | NOT RUN (time) |
| S543 | H | D1917 en mixed | two owner browsers, one signs out | PASS — owner-a signed out in one tab, the owner tab stayed signed in |
| S544 | H | D1917 en mixed | double tap on range chips | NOT RUN (time) |
| S545 | H | D1917 en mixed | payment during Reset | NOT RUN (time) |
| S546 | H | D1917 en mixed | Reset with sign-in ended | NOT RUN (time) |
| S547 | H | D1917 en mixed | set-aside retry after rebuild | PASS — the set-aside open doc was re-sent on the next new hash and stored |
| S548 | H | D1917 en mixed | set-aside doc of a CLOSED day + no change | NOT RUN (time) |
| S549 | H | D1917 en mixed | hub tile wording "1 day not accepted" | PASS — "1 day not accepted · last sent 5:18 AM" (Q07-60) |
| S550 | H | D1917 en mixed | hub tile after recovery | PASS — "Up to date · 0 min ago · last sent 5:31 AM" |
| S551 | H | D1917 en mixed | E15′ sheet "Hub offline" lists key / Reset (Q-1) | PASS — sheet: "the hub's key may be refused or it may need a Reset: check the hub admin page" (Q-1) |
| S552 | H | D1917 en mixed | Not live row tap → sheet | PASS — row opens the "Not live" sheet |
| S553 | H | D1917 en mixed | Now caption position (Q-4) | PASS — "Now" under the right end of the axis (Q-4) |
| S554 | H | D1917 en mixed | Urdu strip date isolate (Q-8) | FAIL (NIT) — Q-8: strip "Mon 14 Dec بند ہوا …" and footer not isolated |
| S555 | H | D1917 en mixed | range=7 deep link without dates (Q-9) | NOT RUN (time) |
| S556 | H | D1917 en mixed | token label reuse after restore (Q-7) | NOT RUN (time) |
| S557 | H | D1917 en mixed | Hina on C owner page | NOT RUN (time) |
| S558 | H | D1917 en mixed | C hub owner page empty state | NOT RUN (time) |
| S559 | H | D1917 en mixed | B hub owner page after Day 2 | NOT RUN (time) |
| S560 | H | D1917 en mixed | owner app All branches Yesterday after midnight | PASS at 05:01 (Yesterday = 12 Dec); after 05:38 Yesterday shows A's live 13 Dec day (Q07-65) |

## 6. Attack techniques
| technique | attempts | bugs found |
|---|---|---|
| Boundaries | 6: E4 at Rs 999 (no row); E15′ 5-min edge (the set-aside doc stored at exactly 5:00 after the held as-of, so no row fired); hub_replaced 3-min edge (null at 05:26:35, fired at 05:27:11); 32-day range → 400; inverted range → 400; duplicate branch_id → 400 | 0 |
| Money | 9: card .50 rounding (472.50 → 473); cash with change twice (600 / 522, 2,500 / 2,088); split cash 1,000 + card 985 after "total changed after the check print"; refund day 9 Dec staff vs modes; 7-day staff vs modes; tax Σ; order type Σ; items vs Food cost | Q07-63 |
| Time | 8: Today / Yesterday / 7 / 28 days on owner, owner-a, hub page, Urdu; first sale after a 5-min quiet spell; open a day after the 04:00 day end (B); as-of during a set-aside; combined "as of" with live + closed | Q07-65, Q07-66, Q07-70 |
| Sync failures mid-action | 7: forced reject + 2 payments; forced reject + check print + 2 removals; key refused for 7 min; black hole during Reset; restore → Reset on the replacement → original; Reset recovery and re-push; set-aside retry | Q07-66, Q07-67, Q07-69, Q07-71 |
| Races | 5: Reset during a black hole (503 after 20.2 s); payment seconds before a tick; owner + owner-a in two tabs; owner-a sign-out with the owner tab open; set-aside retry vs rebuild | 0 |
| Permissions | 18: 13 owner-a API probes (B/C branch, B day id, staff, branches/B, lower-case id, duplicate param, big / inverted range); 2 owner-a URL tampers; sign-out refresh (×2) + old access token; hub owner page staff list (Ali not offered) | 0 (Q07-10 accepted) |
| Privacy | 12: Urdu + emoji customer name, bare phone, +92 phone and CNIC and plate and Urdu address in an order note, 3 card approval codes (QZ7051, AUTH88, APPR77), then owner API grep (8 reads, 90 KB), owner DOM / title / URL grep (5 screens, 74 KB), panel grep A (last push, 38 cloud docs, hub docs) | 0 |
| Input and display | 7: Urdu at 1917 (Home, chips, card, strip); long item name; zero values (B 14 Dec Rs 0); empty C; desktop wheel / PgDn scroll; hub page scroll; hub page footer | Q07-64, Q07-72, Q07-73, Q-8 still |
| Navigation | 7: deep links (range=custom 9 Dec, 7 days, tabs); day-id tamper; branch tamper; Not-live row → sheet; All branches 60 s re-read; reload keeps range; scroll_to a row | Q07-58 still (via Q07-64) |
| Consistency | 6: Home = Sales = Leakage = card = hub page (05:02–05:06); card vs Home during needs-Reset; range strip vs banner; combined vs per-branch; staff vs modes; X vs owner after each of 6 payments | Q07-63, Q07-65, Q07-67, Q07-71 |

## 6b. Hostile free pass (40 combinations)
| id | combination | result |
|---|---|---|
| HP01 | Not-accepted open doc × 2 payments | PASS ("Data delayed", true figures, recovers on the next hash) |
| HP02 | Not-accepted doc × "as of" label | PASS: as of 4:57 (held build) |
| HP03 | Set-aside retry stored × open_as_of sent | FAIL Q07-66 (23:57:36Z kept after a stored push) |
| HP04 | 5-min quiet × first sale, no failure | FAIL Q07-66 |
| HP05 | Not-accepted doc × check print × removals | PASS (recovers at 05:22:44) |
| HP06 | Not-accepted doc × hub tile | PASS ("1 day not accepted") |
| HP07 | After-print removal × open takeaway | FAIL Q07-68 |
| HP08 | After-print removal × bill paid later | PASS late (900 / 2) |
| HP09 | Before-print removal × bill paid | PASS (never counted) |
| HP10 | After-print removal × desk X | PASS (X "voids none"; owner labels it "not on the day report") |
| HP11 | Restore with no change since the backup | PASS (equal hub_seq, nothing to detect) |
| HP12 | Reset on the replacement → original, first 3 min | FAIL Q07-69 |
| HP13 | Same, after 3 min | PASS ("needs a Reset (was it replaced?)") |
| HP14 | Same × Urdu card | PASS |
| HP15 | Same × owner-a | PASS |
| HP16 | needs-Reset × card % vs Home | FAIL Q07-71 |
| HP17 | Black hole × Reset | PASS (503, gen unchanged) |
| HP18 | Reset recovery × first push | FAIL Q07-66 ("data delayed", as of 5:22) |
| HP19 | Reset recovery × past days' earlier-hub marks | QUESTION Q-15 (≈ 6 min for 38 days) |
| HP20 | Key refused × Home | PASS ("hub offline since 5:37 AM") |
| HP21 | Key refused × Sales / Leakage strip | FAIL Q07-67 |
| HP22 | Key refused × E15′ sheet | PASS (Q-1) |
| HP23 | Business date × hub owner page | PASS |
| HP24 | Business date × owner-a | PASS |
| HP25 | Business date × Urdu chips | PASS |
| HP26 | B opens 14 Dec after 04:00 × All branches Today | FAIL Q07-65 |
| HP27 | Same × All branches Yesterday | FAIL Q07-65 (A's live day under "Yesterday") |
| HP28 | Same × Branch A Home | PASS (still "Today · 13 Dec") |
| HP29 | Combined "as of" × live + closed | FAIL Q07-70 |
| HP30 | Margins × Food cost | PASS (Q07-1) |
| HP31 | Card approval codes × privacy | PASS |
| HP32 | Refund day × payments by staff | FAIL Q07-63 |
| HP33 | 7 days × staff vs modes | FAIL Q07-63 |
| HP34 | Split cash + card after "total changed after print" × X | PASS |
| HP35 | owner-a sign-out × refresh token | PASS |
| HP36 | owner-a × B day id deep link | PASS |
| HP37 | Desktop × scroll Home / Sales / Leakage | FAIL Q07-64 |
| HP38 | Hub owner page × scroll | PASS |
| HP39 | Hub owner page × footer | FAIL Q07-72 |
| HP40 | C card / page × "Not synced yet" | FAIL Q07-19 |

## 7. QUESTIONS (not filed as bugs)
- **Q-11 Busiest hour usual "—".** Today: "Busiest hour so far: 4 AM–5 AM, Rs 33,408 (usual —)". The 4 baseline Sundays closed before 4 AM, so their bucket is Rs 0. Q07-41 says a usual of Rs 0 from 2 or more dates is a usual. Should this read "usual Rs 0", or is "—" (hour outside the baseline days) intended? If intended, it needs a reason (§8 "—" with a reason).
- **Q-12 C wording.** The Q07-19 ruling says the C card shows "Not synced yet". C heartbeats every minute but never had a day, so the build shows "No day open on this date" / "No data from this branch yet". Which words do you want for "synced, never traded"? And should the C page show a freshness line ("last heard from the hub 5:44 AM")?
- **Q-13 Desk after-print removal (cross-module).** After a printed check, the takeaway Remove dialog still says "Later · can be removed" and removes with no void or approval. §20 asked the desk lane to require a void. Not a 07 defect; please confirm the desk ticket exists.
- **Q-14 Reset during a cut while reset_required.** A hub in reset_required stops pushing, so its status never becomes offline, and G-14's "Needs the internet" never disables Reset. Pressing it during a cut waits 20 s, then gives 503 (safe). OK as is?
- **Q-15 Earlier-hub marks after a Reset.** After a correct Reset, past days stay "From an earlier hub" until re-pushed, at ≤ 7 docs a tick (38 days ≈ 6 min). Is that acceptable, or should the cloud treat docs as current once the hub with the new generation has pushed?
- **Q-16 Kit / spec note.** "Day 3 on one date" can't be reached after the 04:00 day end ("Open a day" opens the next date). If Day 3 must be tested, it has to be done before 04:00 or with a later day-end setting.

## 8. Not tested + why
- **Tablet 800 / 1280, phone 390 (en and ur), Q07-37 "Pick dates" at 391 px, RTL at 390:** Chrome runs with the side panel, so `resize_window` is ignored, popups are blocked, and the owner app refuses to load in an iframe (frame-ancestors). Only 1917 CSS px desktop was tested. 60 scenarios are BLOCKED.
- **E1 at Rs 499 / 500 / 1,999 / 2,000, E4 positive, live return + refund, reopen after print (live), deal with a void inside, comp → remove → re-comp:** not reached in the time; they need counted shifts and manager approvals on the desk.
- **Refused-mode cut, cloud stop / start, restore exact (Q07-47), empty hub, cut during a day close, payment during a tick, Reset double tap, Reset during an in-flight push:** time. Round 2 covered the restore, empty-hub and cloud-stop cases.
- **Forced reject with no further activity** (does "Data delayed" stay until the next change?): my next desk action rebuilt the doc, so the case was not isolated.
- **Token expiry while a page is open, page left open 20+ min:** time. The 25-min tab was in the background, where re-reads stop by design.
- **Hub owner page in Urdu, Hina on C, C / B hub owner pages, cashier / order-taker on the owner page, shared A Counter token:** time.
- **Refused close in Urdu:** B's new 14 Dec session had nothing open, so the close went through at once.
- **"Open the NEXT day":** not used, as asked. B already moved to 14 Dec through "Open a day" (Q07-65).
- **Kitchen note and discount note privacy:** not typed this round. The panel grep and the owner API / DOM greps covered the values I did type.

## 9. Leftover test data on the hubs
- **Hub A (generation 3, original folder):**
  - Token 29 (Daal Mash, cash 522, 600 given), paid.
  - Token 30 (Daal Mash, card 473), paid. It carries private test data: name "Zainab بی بی 😀", phone 3217654321, and an order note with a CNIC shape, plate LEB-9090, a +92 phone and an Urdu address.
  - Token 31 (Chicken Karahi; Daal Mash removed after the check print), split paid cash 1,000 + card 985.
  - Token 32 (Chicken Karahi; Daal Mash removed before any print), cash 2,088 (2,500 given), paid.
  - Token 5 (private-data order), paid by card 1,890.
  - Card approval codes QZ7051 / AUTH88 / APPR77.
  - T4 has a printed check bill (5:18) and is still open; #21 is still open (kept for privacy checks).
  - Totals: A X 75,856 / 35 bills (doc 05:37); unverified 3 · 3,182; Sana's shift still open.
  - Two Resets (gen 1 → 2 on the replacement, 2 → 3 on the original).
  - Backup `state/backups/A-20261214-002411.sqlite` and replacement folder `A-restored-20261214-002414` stay on disk.
  - A is back on its original folder, key restored, internet up.
- **Hub B:** new session **14 Dec, DR-0024**, empty and closed (opened 05:38:41, closed 05:38:45). B's newest date is now 14 Dec, which keeps Q07-65 showing on All branches until A closes 13 Dec.
- **Hub C:** unchanged.
- **Sessions left signed in:** Imran on the A Manager desk origin (`/admin` and `/admin/owner/`); owner in two owner-app tabs; Sana on A Counter. Round 2's `qa_old_tok` / `qa_old_ref` keys are still in the owner-app origin's localStorage; I removed my own temporary keys.