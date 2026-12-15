# Q07 Owner View — QA round 1 report
Build qa/07-round1 @ 49cd6b8f · tested 2026-12-13 17:37–18:11 PKT · Chrome, owner app :4700, hub A admin :3702, desk :3701

## 1. Verdict
FAIL. 12 scenarios not run this round (section 5). BLOCKER 4 · MAJOR 14 · MINOR 25 · NIT 7.

## 2. Money parity ledger
Desk value = desk Z figures as listed on the kit page (kit: "as the owner doc / desk Z have them"), or the live desk screen (A Counter, Sana) where marked. Tax/service lines wait for "show the Z of …".

| figure × day | owner view | desk | match? |
|---|---|---|---|
| Sales A 12-07 DR-0032 | Rs 40,437 | Rs 40,437 | yes |
| Bills A 12-07 | 9 | 9 | yes |
| Leakage A 12-07 | Rs 1,100 (disc 200 + comps 900) | Rs 1,100 | yes |
| Service A 12-07 | Rs 1,846 | Z 1,846 | yes |
| Payments A 12-07 (cash/card/Easypaisa) | 32,162 / 473 / 7,802 | Z 32,162 / 473 / 7,802 | yes |
| Tax A 12-07 | Rs 4,830 | not in the Z answer | ? |
| Cash Sana A 12-07 | exp 37,162 = counted 37,162 | Z 37,162 = 37,162 | yes |
| Sales A 12-08 DR-0033 | Rs 35,255 | Rs 35,255 | yes |
| Bills A 12-08 | 10 | 10 | yes |
| Leakage A 12-08 | Rs 1,000 (voids 500 + short 500) | Rs 1,000 | yes |
| Tax total A 12-08 | Rs 4,001 | owner doc 4,000.58 | yes |
| Service / payments A 12-08 | 1,183 · 25,709 / 6,490 / 3,056 | Z same | yes |
| Cash short A 12-08 sign-off | "Don't know · Sign-off waiting" | Z: −500 (approved) | NO |
| Item sales A 12-08 | Rs 30,070 | Food cost page Rs 30,070 | yes |
| Margin A 12-08 | 100% on uncosted items | Food cost: recipes cover 0% | NO |
| Sales A 12-12 DR-0037 | Rs 57,894 | Rs 57,894 | yes |
| Bills / leakage A 12-12 | 19 / Rs 2,000 | 19 / Rs 2,000 | yes |
| Free items A 12-12 | Rs 1,800 (1) | Z comps 1,950 − 1 removal 150 = 1,800 | yes |
| Payments / cash A 12-12 | — / 42,349 = 42,349 | Z 37,349 / 16,019 / 4,526 · 42,349 = 42,349 | yes (cash) |
| Sales A 12-05 DR-0029 (picker) | Rs 73,739 | Rs 73,739 | yes |
| Sales A 12-05 DR-0030 Home | Rs 21,321 / 9 bills | Z 21,321 / 9 | yes |
| Payments / service A 12-05 DR-0030 | 13,080 / 7,642 / 599 · 1,173 | Z same | yes |
| Cash count A 12-05 (two shifts) | 32,982 = · 18,080 = | Z DR-0029 32,982 = · DR-0030 18,080 = | yes |
| Sales A 12-05 DR-0030 Sales tab | Rs 95,060 / 27 bills | Rs 21,321 / 9 | NO |
| Leakage A 12-05 DR-0030 | Home 450 · Leakage tab 900 | Rs 450 | NO (Leakage tab) |
| Sales B 12-12 DR-0021 | Rs 13,723 | Z 13,723 (cash 10,730, card 1,208, Easypaisa 1,785) | yes |
| Sales B 13 Dec DR-0022 (closed 18:44) | Rs 3,622 / 3 bills / avg 1,207 | Z 3,622 / 3 / 1,207 | yes |
| Payments B DR-0022 | cash 2,204 · card 1,418 | Z 2,204 · 1,418 | yes |
| Tax B DR-0022 | total Rs 372; by class one line "GST 16% Rs 372" | Z total 371.50: GST 16% 64 + 37.50; **Reduced 5% 240 + 30** | total yes · class NO |
| Leakage B DR-0022 | Rs 500 (cash short) | doc Rs 500 | yes |
| Ali shift B today (live, my test) | Short Rs 500 · exp 7,204 · counted 6,704 · "Sign-off waiting" | desk: approved by Nadia 18:41; API state "approved" | NO (state) |
| Bills / leakage B 12-12 | 9 / Rs 100 | 9 / Rs 100 | yes |
| All branches Yesterday | Rs 71,617 | 57,894 + 13,723 | yes |
| Sales A today 17:38 | Rs 4,353 / 3 bills | kit Rs 4,353 / 3 | yes |
| Sales / payments A today at X time | 16,683 / 5 · cash 12,714, card 1,260, Easypaisa 2,709 | X same | yes |
| Tax by class A today | single line "GST 16%" (Rs 2,143 incl. Token 11) | X: GST 16% on cash 1,753.60 + GST 16% class at 5% 161.50 + **Reduced 5% 27.50** (before Token 11) | NO |
| Open bills A today at X time | 7: T4, #5–#8, #9, "Parking sedan" | X: same 7 ("PARKING LEA 4471 SEDAN") | yes (label redacted correctly) |
| Card / wallet / to verify A today 18:04 | 1,260 / 2,709 / 2,709 (2) | desk 1,260 / 2,709 / 2,709 (2) | yes |
| Still open A today 18:05 | Rs 23,181 · 6 | desk Still to pay Rs 23,181 | yes |
| Sales A today 18:10 | Rs 16,683 / 5 bills | 4,353 + 1,890 + 10,440 / 5 | yes |
| Still open A today 18:10 | Rs 12,741 · 5 | desk Rs 12,741 | yes |
| Item counts A today | Karahi "Sold 11" / Rs 3,600 | 2 paid karahi | NO |
| Usual Sunday at 5:30 PM, A today | UI Rs 40,240 → 41,609 (moves) | server sales_usual Rs 41,039 | NO |
| 31-day Sales A 13 Nov–13 Dec | Rs 1,716,207 | sum of kit days 1,716,207 | yes |
| 7 / 28 / 31-day leakage A | 7,960 / 68,399 / 74,972 | sums of kit leak lines | yes |
| Leakage usual (Sun/Sat/Mon/Tue) | 1,292 / 1,963 / 2,766 / 3,904 | recomputed from kit | yes |

## 3. Findings
| id | severity | area | device + language | exact steps | expected (rule) | actual | evidence |
|---|---|---|---|---|---|---|---|
| Q07-1 | BLOCKER | E/A | desktop 1917, en | Owner app → Branch A → pick Tue 8 Dec → Sales → Items | "Every owner number must equal … the Food cost page. Any unexplained difference = BLOCKER." | Margin 100% for Family deal, Fried Fish, Chicken Karahi, Lassi, Kheer, every category 100%. Hub Food cost 8 Dec: "Unreliable — recipes cover 0 % of sales", every item "no recipe". Today: Karahi "11 not costed", others "100%". | Owner Sales tab text 8 Dec; hub /admin/food-cost/ 8 Dec |
| Q07-2 | BLOCKER | J | desktop, en | Sign in owner-a@qafoods.test → People | "Owner A must never see B or C data, even by editing URLs / ids" | Lists Hina (Branch C only), work assignments "…P0GY" (B) and "…DRXD" (C) for Ali, Nadia, Omar, with a Reset PIN button on Hina. Module: owner app's existing People page, not the 07 screens. | People page text (owner-a) |
| Q07-3 | MAJOR | C | desktop, en; hub page 1917 | Branch A Home today, read at 5:38, 5:47, 5:49, 5:50, 6:02 | "Today compares at the same CLOCK time ('by 2:30 PM', rounded down to :00/:30)" | Label "by 5:30 PM" while the usual reads 40,240 / 41,267 / 41,495 / 41,609 (worked out for the current minute from hourly buckets). Server sales_usual for 17:30 = 4,103,888 minor (Rs 41,039). At 6:02 the hub page shows 42,957 "by 6:00 PM" vs 42,750 expected. % drifts 89→90; All branches B card 49% vs B Home 50%. | API home.sales_usual; owner Home text at each time; hub /admin/owner/ |
| Q07-4 | MAJOR | B | desktop, en | Branch A today → Needs your eye → "1 payment to check" | "Each row tap lands on its exact evidence row (highlighted)" | Leakage tab opens at top: no scroll, no highlight; "To verify" shows a total only. API rule target {tab:leakage, kind:to_verify, ref:null}. E1 and E6 do highlight. | ss_20995u3m0; DOM check (scrollTop 0, no highlight class); API rules |
| Q07-5 | MAJOR | D/A | desktop, en | Day picker → "Sat 5 Dec · DR-0030" → Home, then Sales, then Leakage | Each session's numbers equal its desk report (DR-0030 = Rs 21,321) | Home Rs 21,321 / 9 bills. Sales Rs 95,060 / 27 bills (both sessions). Leakage Rs 900 vs Home 450. No note on Sales or Leakage; header still says DR-0030. | Text of the three tabs; ss_31948rajl |
| Q07-6 | MAJOR | D/K | desktop, en | Pick 5 Dec → Leakage → 7 days / 28 days / custom 13 Nov–13 Dec; also Yesterday → Discounts | "every card readable as a screenshot (branch, date, As of visible)" | Header chip and strip stay "Sat 5 Dec · DR-0030 · Closed · nothing can change" while the figures cover up to today's open day. Yesterday drill header says "Today · 13 Dec". | ss_95530orpn; ss_2851n4o68 |
| Q07-7 | MAJOR | C | desktop, en | Sales → custom 13 Nov–13 Dec → Sales by day | "below 2 = 'Not enough history yet'" | Every one of the 31 days says "Not enough history yet", incl. Mon 7 Dec (Home shows usual from 9/16/23/30 Nov). | Sales tab text |
| Q07-8 | MAJOR | F | desktop, en | (a) 8 Dec → Leakage → Cash per shift. (b) Live, B: close Ali's shift Rs 500 short at 18:36, Nadia approves on B Counter at 18:41, owner Leakage at 18:42 | Owner states equal the desk | (a) "Don't know · **Sign-off waiting**"; Z says −500 **(approved)**. (b) API `cash.shifts[0].state = "approved"`, UI still "Don't know · Sign-off waiting". The UI ignores the sign-off state, so every past shift with a difference looks unsigned. | Operator Z A 12-08; API leaks B 18:42:19; owner Leakage text |
| Q07-9 | MAJOR | E | desktop, en | Branch A today → Sales → Items, before and after paying Token 4 | Item sales "before tax, by order day", count and money for the same lines | Karahi "Sold 11" with Rs 1,800, then Rs 3,600 after one more paid. Open orders (5 tokens × 1, parking × 5) are counted but not valued. Mains 13 / 2,250; Breads 12 / 240. | Sales text at 17:45 and 18:06; desk bill of Car LEA 4471 (5 × Chicken Karahi) |
| Q07-10 | MAJOR | J | API | Sign in owner → note access token → Sign out → GET /v1/admin/owner-view/branches with old token | Signed out = no access | 200. JWT ttl 60 min, about 50 min left at sign-out; refresh endpoint not revoked-tested. Module: owner app auth (shared). | JS fetch status; token payload exp/iat |
| Q07-11 | MAJOR | H/L | desktop, en | Owner Home open; go Leakage → 7 days → Discounts and stay; pay Car LEA 4471 Rs 10,440 cash on A Counter at 18:08; back to Home at 18:10. Second run: same page left open from 18:10 | "stale data dims, never … looks live" | Home shows Rs 6,243, 4 bills, "Live · 6:07 PM" at 18:10:00; after reload Rs 16,683, "Live · 6:10 PM". Second run: at 18:26 the page still showed "Live · 6:12 PM" (16 min stale) with Rs 16,683, T4 "64 min" and no E7. The API then had Rs 18,133 and E7 on T4/#5–#8; reload fixed it. Third run: owner-a's access token expired at 18:47:48; at 18:48 the open page still said "Live · 6:28 PM" (20 min stale) with no sign-in prompt; only a reload refreshed the session. Auto-refresh stops and nothing dims. | Text 18:10:00 vs 18:10:18; 18:26:16 UI vs 18:26:26 API |
| Q07-12 | MAJOR | L | desktop, en | Leakage → 7 days → Discounts → browser Back | Back returns to the Leakage list | Leaves the owner app to the previous site (:3702/admin/owner/). Drill, tab and range aren't in the URL (hash stays #/dashboard). Workaround: in-app "‹ Leakage". | location after back |
| Q07-13 | MINOR | K | desktop 1917, 1366, 1280, 800, 390; en + ur | Leakage on any day | Matches CF-Leakage (label left, "None today" right) | In zero rows the label column is 40 px: "DiscountsNone today" overlaps; "Void value (not on the day report)" wraps 7 lines. | ss_2851n4o68; popup geometry (label w40) |
| Q07-14 | MINOR | F | en | Yesterday / 7 Dec / 8 Dec → Leakage | Correct wording for the day shown | "None today" on past days. | Leakage text |
| Q07-15 | MINOR | F | en | 8 Dec → Void value; B 12-12 → Discounts | "Requester / approver / reason splits + 'Other'" | Approved by shows Imran 250 of a 500 total; no bucket for the unapproved Kheer. B self-discount: no Approved-by section. | Drill text |
| Q07-16 | MINOR | F | en | 8 Dec → Void value | Correct help text | "Food voided before it was billed…" while the list includes "after bill printed" Kheer. | ss_3078ggg0i |
| Q07-17 | MINOR | F | en | 5 Dec → Leakage → Waste by stock item | Item name | Shows "…AC5B 900". | Leakage text |
| Q07-18 | MINOR | K | en | All branches (owner) vs CF-AllBranches | "every card readable as a screenshot (branch, date, As of visible)" | No date chip; cards "Live" without time; hero repeats "Rs 7,511" instead of "· as of HH:MM". | ss_519520itk vs ss_52671jbqq |
| Q07-19 | MINOR | C/L | en | All branches; Branch C | C: "Not enough history yet" / new-branch state | C card "No day open on this date … all clear". C page has no freshness line; home API 404. | All branches text; C page text |
| Q07-20 | MINOR | C | en | Branch A Home → Yesterday card | "dates listed on the card" | "27% below vs a usual whole Saturday" with no dates. | Home text |
| Q07-21 | MINOR | C | en | Leakage → 7 days | Correct baseline label | "vs a usual whole Monday · Rs 19,233". The number is the average of the previous four 7-day windows. | Leakage text |
| Q07-22 | MINOR | E | en | Today → Sales by hour | Usual line from opening | Axis starts at 5 PM (first sale) and hides usual 11 AM–5 PM. | Sales text |
| Q07-23 | MINOR | E | en | 8 Dec → Items | Weighed item in kg | Fried Fish (per kg) "Sold 2". | Sales text |
| Q07-24 | MINOR | K | ur, 1917 | ?lang=ur → header chip | "money / times / names left-to-right" | "13 Dec" not kept left-to-right → shows "Dec 13". "1 ادائیگیاں" uses the plural for 1. | ss_3105rg34x |
| Q07-25 | MINOR | K | en + ur | Home today vs CF-Home | Badge then space then text, as in frame | "89% belowvs a usual…", "1 payment to checkCheck". | ss_9355gdost |
| Q07-26 | MINOR | C | en | DR-0030 Home | Fair comparison | Session 2 alone vs a whole usual Saturday: "82% below". | Home text |
| Q07-27 | MINOR | F | en | 28 days → Cash per shift | Each shift identifiable | Shift rows have no date. | Leakage text |
| Q07-28 | MINOR | L | en | Sales tab → reload | Refresh keeps tab | Back to Home. | aria-selected after reload |
| Q07-29 | MINOR | K | 390×843 and 800 en + ur | Sales → Items | "text ≥ 14 px" | Item sub-lines and category counts 11.67 px (15–21 nodes). | Popup font audit |
| Q07-30 | MINOR | K | ur at 800, 1280, 1366 | Any owner page | No overlap | Sidebar header: "Owner A only" overlaps "مالک کی ایپ". Module: owner app shell. | Popup overlap audit |
| Q07-31 | MINOR | K | hub 1917, en | Hub admin home vs CF-HubAdmin | Owner sync banner with last sent time, Details, Reset | Plain grid tile "Owner view · Up to date · 0 min ago"; Reset is a detached bar at the bottom; no Details. | ss_4559zl6my vs ss_493191sty |
| Q07-39 | MINOR | K/L | popup 366 px, en | Sell "Special Chicken Karahi Half, Extra Butter and Green Chillies" (Token 11), then Owner app → Branch A → Sales → Items at phone width | "phone 390×844 first"; no cut-off text or overlap | Item name is white-space:nowrap: runs to x=421 at 366 px wide and the page becomes 587 px wide, so the whole screen scrolls sideways. Desktop is fine. | Popup geometry: rect 40..421, document scrollWidth 587 |
| Q07-40 | BLOCKER | E/A | desktop, en | Branch A today → Sales → Tax by class; compare desk X (operator line 5) | "Every owner number must equal what the desk shows"; owner card says "As the day report shows it" | Owner shows one line "GST 16%" for the whole tax. The desk X splits it: GST 16% on cash 1,753.60, GST 16% class at the 5% digital rate 161.50, Reduced 5% class 27.50. The Reduced 5% line is missing, and the GST 16% figure is overstated by it. The total is right (2,143 = 1,942.60 + 200 for Token 11). The API sends `money.taxes` as one class ("TAX" / "GST 16%"), so the split is lost in the doc itself. Same on the closed B day DR-0022: owner "GST 16% Rs 372"; Z has GST 16% 101.50 and Reduced 5% 270 (240 on cash at 16%, 30 on card at 5%). | Operator X hub A; owner Sales text 18:28; Z DR-0022 vs owner B Sales 18:45 |
| Q07-41 | MINOR | C/F | desktop, en | Branch B today → Leakage (after Ali's short) | "below 2 = 'Not enough history yet'" | Says "Not enough history yet". The API baseline has n = 3 (22, 29 Nov, 6 Dec) with usual Rs 0; B Home also shows "vs a usual whole Sunday" with no figure. | API leaks B baselines; Leakage text 18:38 |
| Q07-42 | MINOR | K/C | desktop, en | After B's day close (18:44) → All branches | Closed day shown as closed; no "so far" | B card still says "Live", and the strip says "Rs 22k so far … all live". B Home correctly says "Closed · 13 Dec · DR-0022 · nothing can change". | All branches text 18:45:41 |
| Q07-43 | MINOR | B | desktop, en; hub page 1568 | Hub A at 30 min: 12 bills open too long + 2 payments to check = 13 conditions (18:59) | "Max 12 rows + 'N more'" | 12 rows + "1 more" shown correctly on owner app and hub page, but the section badge says "12 Check" while the strip says "13 things to look at". "1 more" is plain text, so #15 can't be reached from Needs your eye. | Owner + hub Home text 18:59:34 / 18:59:56 |
| Q07-47 | BLOCKER | H/A | desktop, en; hub 1568 | Panel: back up hub A (19:19:51) → pay Token 12 Rs 522 on A Counter → tick → restore from newest backup (19:21:20) → tick; pay Token 9 Rs 2,088 on the replacement → tick; back to the original folder (19:24:06) → tick | Tile: "may need Reset (was this hub restored?)"; "Every owner number must equal what the desk shows"; never silent data loss | Replacement hub: tile "Up to date · 0 min ago", hub status ok. Cloud silently ignored its pushes (built_seq 21792 < cloud 21800, hub vs cloud differ in 32 fields) while the owner app said "Live". Once the replacement's seq passed the cloud's (21810), the cloud accepted it: owner today went to Rs 20,743 with Token 12's Rs 522 gone, no warning. Back on the original folder: tile "Up to date" again, cloud ignores it (21809 < 21810), owner shows Rs 20,743 including Token 9, a payment the live hub doesn't have, as "Live". Only a manual Reset fixed it (gen 2 → Rs 19,177). | Panel: owner doc hub vs cloud 14:21:57 / 14:22:33 / 14:23:42 / 14:24:28; hub tile 19:22:14 and 19:24:36; owner API 19:21:57 and 19:23:52 |
| Q07-44 | MAJOR | H | desktop, en + ur | Cut hub A (black hole 19:01:55, last ok push 19:01:54) → reload owner app at 19:06; refused cut 19:12:53 (last ok 19:12:09) → reload at 19:15 in ur; cloud stop/start (last push 19:16:11) → owner at 19:18 | "Freshness: 'As of HH:MM'"; stale data never looks live | Banner says "Not live · hub offline since 7:06 PM. Figures are as of 7:06 PM, not now", and the header and cards say "as of 7:06 PM": that's the time the page loaded, not the data's time (19:01:54). Urdu shows "7:15 PM تک" for 19:12 data. After the cloud restart: "Live · 7:18 PM" for data last pushed at 19:16:11. One outage gets three times: cloud 7:06, hub tile 19:03, real cut 19:01:55. | Owner text 19:06:10 / 19:15 (ur) / 19:18:22; panel sync state 14:13:12, 14:18:29 |
| Q07-48 | MAJOR | H | desktop, en | Panel: start an EMPTY hub for A (19:28:06, gen 4) → tick → owner app; then back to the original (hub status reset_required) → owner app | "Earlier-hub data labelled 'From an earlier hub'"; stale never looks live | Empty hub (cloud gen 4, open_business_day_id null): owner still shows today Rs 19,177 "Live · 7:28 PM" with 10 open bills, and API earlier_hub = 0/38. After back to the original (tile "Reset required"): owner still "Live · 7:29 PM". The labels only appear after Reset (24/38 "From an earlier hub" during the re-push, PASS). | Panel sync state 14:28:28 / 14:29:10; owner text 19:28:36 / 19:29:34; API days 19:28 |
| Q07-49 | MAJOR | H/J | hub 1568, en | Hub restarted (back to original) → Imran's admin session gone → tile Reset → confirm | Reset failure shows a message (frame CF-HubResetFailed) | POST /admin/owner-sync/reset → 401; the button spins forever and the dialog sits over the sign-in screen; no message. Workaround: cancel, sign in, retry. | Network log (POST 401); ss_3937ufcj2 / ss_2551hg717 |
| Q07-50 | MAJOR | C/D | desktop, en | Panel: open Day 2 on hub B (19:32:54) → tick → B Home and All branches | Yesterday card = previous date; "Usual <weekday>" of that day; owner numbers consistent | B Home's top card says "Yesterday · Sun 13 Dec · DR-0022" (it's today's first session) and compares it with "a usual whole **Saturday**". All branches shows B as Rs 3,622 / 59% below (date total) while B Home shows Rs 0 / 100% below (Day 2 only). | Owner text 19:33:15 / 19:33:28 |
| Q07-45 | MINOR | B/H | desktop, en; hub 1568 | During the black-hole cut | E15′ row taps to its evidence; hub times consistent | Tapping the "Not live · Urgent" row does nothing. Hub tile shows 24-hour "Offline since 19:03" (the app uses 12-hour), counting from the first failed push, not the last good one (19:01:54). Open bills keep ageing from stale data ("#10 · open 44 min" after it was paid during the cut). | Owner text 19:06; hub tile 19:03:43 |
| Q07-46 | MINOR | K/H | desktop, en | All branches during the cut | CF-AllBranches: "Not live · since 2:04 PM" plus an explanation | The A card says "Not live" (greyed out) with no time and no text. | All branches text 19:06:30 |
| Q07-32 | NIT | F | en | Any kind | "1 time" | "1 times". | — |
| Q07-33 | NIT | B/E | en | Closed days | — | "All clear so far", "Busiest hour so far", legend "Today" on past days; All branches Yesterday "Rs 72k so far · all live". | — |
| Q07-34 | NIT | E | en | Range Sales | — | "Average bill · average across days" shows total ÷ bills. | — |
| Q07-35 | NIT | F/K | en | Drills; leakage hero | — | "The line is the team median" with no line drawn; leakage below usual shown in a red pill; empty "Waste by stock item" card with no text. | — |
| Q07-36 | NIT | I | en | Open orders | Rule label "Parking SEDAN" | "Parking sedan". | — |
| Q07-37 | NIT | K | 390, en + ur | Leakage range chips | — | "Pick dates" sits off-screen in a scroll row with no affordance. | Popup geometry |
| Q07-38 | NIT | K/J | en | Owner app sidebar; owner-a URL tamper | — | Shell labels 12–13 px. #/dashboard/<B id> silently shows Branch A (no leak). PRA row "0 sent" while jurisdiction PK. | — |

## 4. Scenario coverage table

| id | area | scenario | result |
|---|---|---|---|
| S001 | A | A 12-07 Home Sales = Rs 40,437 vs kit/picker (desktop, en, owner) | PASS |
| S002 | A | A 12-07 bills 9, avg bill 4,493 = 40,437/9 | PASS |
| S003 | A | A 12-07 payments Card+Cash+Easypaisa = Sales (473+32,162+7,802) | PASS |
| S004 | A | A 12-07 order types Dine in+Takeaway+Parking = Sales | PASS |
| S005 | A | A 12-07 service 1,846 and payments = Z (tax line not in the Z answer) | PASS |
| S006 | A | A 12-07 leakage 1,100 = discount 200 + comp 900 (removed comp 900 not leakage) | PASS |
| S007 | A | A 12-07 cash per shift 37,162 = 37,162 = Z | PASS |
| S008 | A | A 12-08 Sales 35,255, bills 10, avg 3,526 | PASS |
| S009 | A | A 12-08 payments sum = Sales | PASS |
| S010 | A | A 12-08 tax total 4,001 = doc 4,000.58 (class split not in Z answer; today's split wrong, Q07-40) | PASS |
| S011 | A | A 12-08 leakage 1,000 = voids 500 + cash short 500 | PASS |
| S012 | A | A 12-08 item sales 30,070 = Food cost page 30,070 | PASS |
| S013 | A | A 12-08 item margin vs Food cost page (recipes cover 0%) | FAIL |
| S014 | A | A 12-12 Sales 57,894, bills 19, leakage 2,000 (yesterday card, owner + owner-a + hub page) | PASS |
| S015 | A | A 12-12 Free items 1,800 = Z comps 1,950 - removal 150 | PASS |
| S016 | A | A 12-05 DR-0029 picker 73,739 / DR-0030 picker 21,321 | PASS |
| S017 | A | A 12-05 DR-0030 Home 21,321 / 9 bills (session only) | PASS |
| S018 | A | A 12-05 DR-0030 picked -> Sales tab shows 95,060 / 27 bills | FAIL |
| S019 | A | A 12-05 DR-0030 picked -> Leakage shows Rs 900 (both sessions) while Home says 450 | FAIL |
| S020 | A | A today Sales 16,683 / 5 and payments = desk X | PASS |
| S021 | A | A today payments 1,260+2,274+819 = 4,353; tax 413 recomputed by mode rates | PASS |
| S022 | A | A today open bills = desk X (7, parking label redacted) | PASS |
| S023 | A | A today item sales: counts vs money (Karahi Sold 11 = Rs 1,800) | FAIL |
| S024 | A | B 12-12 Sales 13,723, 9 bills, leakage 100 (All branches Yesterday + B Home) | PASS |
| S025 | A | All branches Yesterday combined 71,617 = A + B | PASS |
| S026 | A | All branches Today combined 7,511 = 4,353 + 3,158 | PASS |
| S027 | A | Day picker: all 38 A sessions' Sales vs kit table | PASS |
| S028 | A | 31-day range Sales total 1,716,207 = sum of the 31 days; order types sum | PASS |
| S029 | A | Hub owner page (A Manager desk) figures = cloud owner app (today/yesterday) | PASS |
| S030 | A | Today vs usual: shown usual value vs server sales_usual (by 5:30 PM) | FAIL |
| S031 | B | E1 cash short exactly Rs 500 (A 12-08) appears in Needs your eye | PASS |
| S032 | B | E1 tap -> Leakage, Sana shift row highlighted | PASS |
| S033 | B | E1 below threshold (Rs 499) not shown | NOT RUN (time) |
| S034 | B | E1 severity: Rs 500 = medium 'Check' (spec 07 v0.9.3 §3.6: high only at Rs 2,000 or more; frame's 'Urgent' is a frame error) | PASS |
| S035 | B | E2 payments to verify (A today Easypaisa Rs 819) appears with oldest time | PASS |
| S036 | B | E2 tap -> lands on exact 'To verify' evidence row, highlighted | FAIL |
| S037 | B | E3 wallet not received (A 12-09 / 12-04) shows | NOT RUN (time) |
| S038 | B | E4 not fired for A 12-07 (Rs 200 < Rs 1,000; spec: at least 1.5x whole-day usual AND at least Rs 1,000) | PASS |
| S039 | B | E6 void after printed check (A 12-08 Kheer) appears; tap highlights exact row | PASS |
| S040 | B | E6 reopen after printed check (A 12-09) appears | NOT RUN (time) |
| S041 | B | E7: kit value confirmed 240 (not fired at 60 min); at 30 min fires with Check, exact-row highlight, edge 30 false / 31 true | PASS |
| S042 | B | E10 fiscal refused (PRA adapter absent; kit limit) | BLOCKED |
| S043 | B | E15' 'Not live · Urgent' row appears after reload; tap does nothing (Q07-45) | FAIL |
| S044 | B | Max 12 rows + 'N more': 13 conditions -> 12 rows + '1 more' (owner + hub); badge says 12, strip 13; '1 more' not tappable (Q07-43) | FAIL |
| S045 | B | Evidence older than newest 50 rows -> 'Older than the newest 50 rows' | NOT RUN (time) |
| S046 | B | Needs your eye on closed day 12-07: 'All clear so far' wording | FAIL |
| S047 | B | Needs your eye count same on All-branches card, hero, Home list | PASS |
| S048 | B | Yesterday card 'Needs your eye 0' for 12-12 matches day | PASS |
| S049 | C | A today usual Sunday dates listed: 15, 22, 29 Nov, 6 Dec (4) | PASS |
| S050 | C | A 12-07 usual Monday = avg(9,16,23,30 Nov) = 37,459, +8% | PASS |
| S051 | C | A 12-08 usual Tuesday 41,715, -15% | PASS |
| S052 | C | A 12-05 usual Saturday dates 7,14,21,28 Nov | PASS |
| S053 | C | Yesterday card 12-12: -27% vs usual Saturday (incl. both 5 Dec sessions) - dates listed on card? | FAIL |
| S054 | C | Leakage usual whole Sunday Rs 1,292 / Saturday 1,963 / Monday 2,766 / Tuesday 3,904 | PASS |
| S055 | C | Kind-level usual (discounts 5.3x on 12-07; voids usual Rs 0 on 12-08) | PASS |
| S056 | C | B usual Sunday with 3 weeks history: 22, 29 Nov, 6 Dec | PASS |
| S057 | C | C no history -> 'Not enough history yet' / new-branch card | FAIL |
| S058 | C | Range 'Sales by day' per-day usual: every day says 'Not enough history yet' | FAIL |
| S059 | C | 7-day leakage usual label says 'usual whole Monday' | FAIL |
| S060 | C | 28-day leakage 'Not enough history yet' (prior window 9 days) | PASS |
| S061 | C | Clock rounding: label 'by 5:30 PM' at 5:38/5:47/5:49 while value drifts | FAIL |
| S062 | C | All-branches B card % (49%) vs B Home % (50%) | FAIL |
| S063 | C | Hub page % (90%) vs cloud card (89%) at same minute | FAIL |
| S064 | D | Picker lists Today live + every session newest first | PASS |
| S065 | D | Two sessions on 5 Dec: DR-0030 flagged '2nd day on this date' with note on Home | PASS |
| S066 | D | Range Today / Yesterday / 7 days / 28 days on Leakage | PASS |
| S067 | D | Custom 31 days accepted; 32 days blocked with message | PASS |
| S068 | D | API rejects >31 days / inverted / malformed dates (400) | PASS |
| S069 | D | Header date chip + status strip follow range (7d/28d/custom keep 'Sat 5 Dec · DR-0030 · Closed') | FAIL |
| S070 | D | 'Pick dates' pill replaced by picked day label; custom range still reachable | PASS |
| S071 | D | Range kept when returning from a kind drill-down | PASS |
| S072 | D | Future dates via API -> 404 BUSINESS_DAY_NOT_FOUND | PASS |
| S073 | D | Range/tab after refresh: back to Home, tab and range not in the URL (Q07-28) | FAIL |
| S074 | E | Sales by hour with usual line + usual dates (12-08) | PASS |
| S075 | E | Sales by hour today axis starts at 5 PM, hides usual 11 AM-5 PM | FAIL |
| S076 | E | Order type split sums | PASS |
| S077 | E | Payment methods sum | PASS |
| S078 | E | Payments taken by staff (name order, no ranking) | PASS |
| S079 | E | Tax by class vs desk X (Reduced 5% line missing, Q07-40) | FAIL |
| S080 | E | Items incl. deal (Family deal 2 x 3,800 = 7,600) | PASS |
| S081 | E | Weighed item (Fried Fish per kg) shows kg | FAIL |
| S082 | E | Categories total = items total | PASS |
| S083 | E | Help text explains Sales vs Item sales | PASS |
| S084 | E | Margin column for uncosted items | FAIL |
| S085 | E | Range Sales: average bill label 'average across days' | FAIL |
| S086 | F | 9 kinds listed incl. 'Void value (not on the day report)' | PASS |
| S087 | F | Discount split asked/approved/reason (12-12 Sana/Nadia/Complaint) | PASS |
| S088 | F | Self discount (Imran 10%, Nadia Rs 100 B) -> requester only, 'No approver' | PASS |
| S089 | F | Approver split adds up to the kind total (unapproved bucket) | FAIL |
| S090 | F | 'Other' bucket when many names | NOT RUN (time) |
| S091 | F | Free items = comps minus removed (12-07 900) | PASS |
| S092 | F | Void before / after print tagged (12-08) | PASS |
| S093 | F | Void hero text vs after-print void | FAIL |
| S094 | F | Reopen (12-09 1,863 in 7-day) | PASS |
| S095 | F | Return 51 in 7-day | PASS |
| S096 | F | Handed over unpaid 673 (12-10) | PASS |
| S097 | F | Wallet not received 323 (12-09) | PASS |
| S098 | F | Cash short 500 shift evidence row | PASS |
| S099 | F | Cash over shown as 'Extra Rs 300', not leakage | PASS |
| S100 | F | Waste raw valued 450/session; cooked 'not valued here', never Rs 0 | PASS |
| S101 | F | Waste by stock item shows item name | FAIL |
| S102 | F | Zero kinds say 'None today' on past days | FAIL |
| S103 | F | Cash per shift sign-off: Z 8 Dec approved / live B approved -> UI 'Sign-off waiting' (Q07-8) | FAIL |
| S104 | F | Cash per shift in ranges shows the date of each shift | FAIL |
| S105 | F | No staff ranking anywhere (name order + median line) | PASS |
| S106 | F | Leakage 7d / 28d / 31d totals = sum of kit leak lines | PASS |
| S107 | G | Wallet payment (Token 4) and cash payment (parking) on A Counter -> owner Home auto-updates; Sales, to-verify, still open = desk (about 95 s) | PASS |
| S108 | G | Discount by cashier w/ approval on Manager desk -> leakage + split | NOT RUN (time) |
| S109 | G | Void before check print on waiter tablet -> void value | NOT RUN (time) |
| S110 | G | Void after check print -> E6 row + highlight | NOT RUN (time) |
| S111 | G | Return + refund -> Sales minus return, return leak | NOT RUN (time) |
| S112 | G | Unverified wallet -> E2 count 1 -> 2, Rs 2,709 = desk; verify -> row disappears (verify step pending) | NOT RUN (time) |
| S113 | G | E7 at 30 min: T4/#5-#8 flagged, Check, tap highlights the open-bill row (owner app + hub page); edge #9/#10: 29 and 30 min false, 31 true (#10 at 18:52:26) | PASS |
| S114 | G | B: Ali shift closed Rs 500 short 18:36 -> E1 'Check' on owner by 18:38; tap highlights Ali shift row; free-text note not shown | PASS |
| S115 | G | Day close on B (DR-0022, 18:44): Home 'Closed · 13 Dec · DR-0022 · nothing can change', no 'Z' word; Sales/payments/leakage = Z; All-branches B card still 'Live' (Q07-42) | FAIL |
| S116 | G | Day 2 on B: '2nd day on this date' note, Rs 0 empty state; top card says 'Yesterday' for today's first session vs usual Saturday; All branches shows the date total (Q07-50) | FAIL |
| S117 | G | Hub owner page follows live (A Manager desk): E7 rows, 12 + '1 more', open bills match the cloud after reload | PASS |
| S118 | H | Hub tile 'Up to date · 0 min ago' (A) | PASS |
| S119 | H | Reset confirm dialog text + Cancel | PASS |
| S120 | H | Black hole on A: tile 'Offline since 19:03' about 1 min after the cut, Reset disabled with reason; owner 'Not live' only after about 3 min and a reload; dimmed, not 0; 'as of' shows load time (Q07-44) | FAIL |
| S121 | H | Refused cut on A: hub status offline at once (14:12:53); owner not_live after about 3 min (19:15:27); same 'as of' error in ur | FAIL |
| S122 | H | Reset disabled with reason 'Needs the internet; nothing to reset while offline.' | PASS |
| S123 | H | Cloud stopped: owner shows 'This day couldn't load … nothing is lost at the branch' + Retry; hub tile Offline; all hubs recover on their own after start | PASS |
| S124 | H | Restore drill: tile 'Up to date', no restored hint; cloud silently ignores, then rewrites today (Q07-47) | FAIL |
| S125 | H | Empty hub: gen 3->4, but owner keeps old today 'Live', earlier_hub 0/38 (Q07-48) | FAIL |
| S126 | H | Back to original: tile 'Reset required'; Reset -> 'From an earlier hub' labels during the re-push, then 38/38, parity 2,243,849 (owner 'Live' meanwhile, Q07-48) | PASS |
| S127 | H | Reset double tap: one POST (200); Reset during the gen-2 re-push -> gen 3, converges 38/38, no duplicates; Reset with expired session hangs (Q07-49) | PASS |
| S128 | H | Key refused / N days not accepted states (no kit helper to force them) | BLOCKED |
| S129 | H | Restore internet: Token 10 paid during the cut counted once (Rs 18,655 / 7 bills), #10 gone, Live + Up to date back | PASS |
| S130 | I | Owner API home/days/sales/leaks A,B,C (today + 31 days): no Kamran/phone/plate/note/buyer strings | PASS |
| S131 | I | UI labels for PRIV orders: '#4', 'Parking sedan', 'Table T4' | PASS |
| S132 | I | Page title / URL carry no private data ('POS', ids only) | PASS |
| S133 | I | Private-data orders on A + operator grep of push, cloud and hub docs: CLEAN; owner shows #9 / Parking sedan | PASS |
| S134 | I | Parking label casing 'Parking sedan' vs rule 'Parking SEDAN' | FAIL |
| S135 | J | owner (3 branches) -> All branches | PASS |
| S136 | J | owner-a -> straight to Branch A Dashboard | PASS |
| S137 | J | owner-a API home/days/leaks with B and C ids -> 404 | PASS |
| S138 | J | owner-a URL #/dashboard/<B id> -> shows A, no B data | PASS |
| S139 | J | owner-a JWT allowed_branch_ids only A | PASS |
| S140 | J | owner-a People page: no B/C staff | FAIL |
| S141 | J | No token -> 401 | PASS |
| S142 | J | Access token after Sign out | FAIL |
| S143 | J | Hub admin sign-in lists managers/owner only (cashier Ali not offered) | PASS |
| S144 | J | Cashier: admin sign-in offers managers/owner only; shared A Counter refuses /admin/owner/; signed-out deep link asks PIN | PASS |
| S145 | J | Expired session: owner-a token expired 18:47:48, open page stayed 'Live' with no prompt; reload refreshes the session (Q07-11) | FAIL |
| S146 | K | All branches vs CF-AllBranches (date chip, Live · time, as of) | FAIL |
| S147 | K | Home vs CF-Home (badge spacing, sub-lines, severity) | FAIL |
| S148 | K | Leakage vs CF-Leakage (zero rows layout) | FAIL |
| S149 | K | Urdu RTL: dir=rtl, money/time LTR | PASS |
| S150 | K | Urdu: date chip '13 Dec' isolated LTR | FAIL |
| S151 | K | Text >= 14 px in owner view main (en, ur) | PASS |
| S152 | K | Shell sidebar labels 12-13 px | FAIL |
| S153 | K | Phone 390x844 (popup window 390x843, en+ur): no h-overflow, no overlaps on Home; Sales items 11.67px; Leakage zero-row labels 40px squeezed; Pick dates chip off-screen in scroll row | FAIL |
| S154 | K | Tablet 800x1155 (max reachable) and 1280x800 (got ~1338x820), en+ur: zero-row label overlap; ur sidebar name/subtitle overlap; Sales text <14px | FAIL |
| S155 | K | Hub 1917x1078 (main window) admin: no overflow, tile text 12-13px; owner app 1366x768 exact en+ur: zero-row overlap, ur sidebar overlap | FAIL |
| S156 | K | Every card readable as a screenshot (branch, date, as of) | FAIL |
| S157 | K | Colour not the only signal (arrows + words present) | PASS |
| S158 | K | Leakage below usual shown in red pill | FAIL |
| S159 | L | Branch C empty: no crash, 'No data from this branch yet' | PASS |
| S160 | L | Branch C All-branches card 'all clear' with no data | FAIL |
| S161 | L | Bogus branch id -> 404, no crash | PASS |
| S162 | L | Refresh keeps tab / range / open kind (Sales -> Home after reload) | FAIL |
| S163 | L | Browser Back from kind drill-down (leaves the owner app) | FAIL |
| S164 | L | Two browsers at once (owner + owner-a) | NOT RUN (time) |
| S165 | L | Slow network / offline browser | NOT RUN (time) |
| S166 | L | Zero-sale day: B Day 2 shows Rs 0 with 'No bills yet today', not a false figure; C 'No data from this branch yet' | PASS |
| S167 | L | Long names: long menu item overflows phone width (Q07-39); long staff name has no payments yet, so not shown | FAIL |
| S168 | L | Language persists after ?lang=ur (stored pos-lang) | PASS |

## Hostile pass (25 new combinations + 2 found live)

| id | combination | result |
|---|---|---|
| HP01 | Live wallet payment on desk while owner view open on Home (auto-refresh) | PASS |
| HP02 | Live parking cash payment while owner view sits in a 7-day kind drill, then back to Home: shows 6:07 data at 6:10 as 'Live · 6:07 PM'; reload shows the payment | FAIL |
| HP03 | Live payments vs item counts: Karahi Sold 11 / Rs 1,800 -> Rs 3,600 (open parking order holds 5 karahi) | FAIL |
| HP04 | Browser Back from a kind drill-down | FAIL |
| HP05 | Refresh on Sales tab | FAIL |
| HP06 | owner-a + URL edited to B id + Leakage tab | PASS |
| HP07 | Sign out, then reuse access token on owner-view API | FAIL |
| HP08 | owner-a API with B id and 31-day range | PASS |
| HP09 | Shared desk device (A Counter) opens /admin/owner/ | PASS |
| HP10 | Cashier signed in on listed kiosk staff app, then /admin | PASS |
| HP11 | Hub admin signed out, deep link /admin/owner/ | PASS |
| HP12 | Day 2 (DR-0030) x Sales x Urdu | NOT RUN |
| HP13 | Urdu x 390 x Leakage zero rows | FAIL |
| HP14 | Urdu x 800 tablet x sidebar header | FAIL |
| HP15 | 390 x Sales items font size | FAIL |
| HP16 | Hub page at 6:02 (label by 6:00 PM, usual 42,957) vs server value for 6:00 (42,750) | FAIL |
| HP17 | Desk '7 running late' vs owner E7 (too_long=false at 60 min): correct, since the kitchen running-late rule is separate from E7 (240 min default) | PASS |
| HP18 | API bypass of 31-day limit | PASS |
| HP19 | Pay an order during internet cut, restore: owner catches up, no double count | PASS |
| HP20 | Reset double tap while a push runs | PASS (one POST; Reset during re-push converges) |
| HP21 | Cut internet while owner app sits on Yesterday card: yesterday stays, today dims | PASS after reload (open page doesn't switch: Q07-11) |
| HP22 | Stop cloud while owner app open on a tab: error state, never 0 | PASS |
| HP23 | Close day on B while owner app open on B Today: closed state, no 'Z' word | PASS (All-branches card still Live: Q07-42) |
| HP24 | Day 2 on B: card labels and All-branches total | FAIL (Q07-50) |
| HP25 | Private-data order paid during an internet cut, restore, grep payload | NOT RUN (grep after restore not repeated) |
| HP26 | Restore drill + payments on both folders: cloud flips between folders silently | FAIL (Q07-47) |
| HP27 | Empty hub then back to original: owner stays Live throughout | FAIL (Q07-48) |
| HP28 | Owner-a token expires while the page is open: page keeps 'Live · 6:28 PM' at 18:48, no sign-in prompt | FAIL |
| HP29 | Private order #4 cancelled + shift note with a phone number: nothing reaches the owner view or B API | PASS |

## 5. What I could not test, and why
- **Not run this round (time)**: S033 E1 at Rs 499, S037 E3, S040 reopen after print, S045 the 50-row limit, S090 the 'Other' bucket, S108–S112 live discount / void / return / verify flows, S164 two browsers at once, S165 slow network.
- **Sync and failure (H)**: all run from the control panel (black hole, refused, cloud stop/start, restore drill, empty hub, Reset double tap and during the re-push). The hub tile on the EMPTY hub couldn't be viewed: it has no paired device (kit limit).
- **Per-class tax on closed days**: the operator Z answers gave no tax lines, so the per-day class split (7, 8, 12 Dec) is unverified; today's X shows the split the owner view lacks (Q07-40).
- **Privacy**: operator grep CLEAN (last push, all 38 cloud docs, hub docs). Owner API grep clean for seeded PRIV data, history customer names (Faisal Raza, Ayesha Khan …) and my test shift note "QA07 PRIVATE NOTE 03001112223" (B).
- **Thresholds**: settled by spec 07 v0.9.3 §3.6 (E7 after open_bill_flag_minutes, default 240; E4 at least 1.5x usual and at least Rs 1,000; E1 high from Rs 2,000). E7 was tested with the kit's flag set to 30 min (see S041 / S117; set back to 240 afterwards). E3, E6-reopen, E15′, "12 rows + N more" and "older than the newest 50 rows" need data or outages not yet created.
- **E10 fiscal refused / buyer IDs**: kit limit (no PRA adapter on this hub build).
- **Open the NEXT day**: not used (instruction: last step only, B only). Not run this round.
- **Long names**: item tested (Q07-39). The long staff name has taken no payment yet, so it doesn't appear in the owner view.
- **Test data left on hub A**: open pay-later takeaways #10 and #12–#15 (mine) must be paid or cancelled before any day close on hub A.
- **Exact sizes**: Chrome's main window is maximized and ignores resize_window. Sizes were run in a script-driven popup at 390×843, 800×1155 (largest reachable height), about 1338×820 for 1280×800, and exact 1366×768. 1920×1080 used the maximized main window (1917×1078). Layout results in the popup come from a DOM geometry audit (overflow, overlap, font size), not screenshots, because the popup is outside the tab group.
- **Live flows still to do on the UI**: discount with approval, voids before/after a check print, return, verify a wallet, shift close short, two browsers at once, slow network.

## Kit notes (not product findings)
- The panel's Tick during a refused cut returned `"pushed":true` while hub A's status was offline and last_ok_at didn't move; read "pushed" as "attempted".
- Hub C was at generation 7 at 19:09 (the kit page says 3), so other drills ran on C before or during this round.
- Leftover test data: hub A open orders T4, #5–#8, #9, the parking order and #13–#15. Token 12 is paid on the original A, while #9 was paid only on the replacement folder, so it's still open on A. Hub B Day 2 is open. All of it must be paid or cancelled before any day close.
- Outside module 07, seen on the desk: removing a takeaway's only line asked for no reason, and the preview said "Rs 638 to Rs 88"; the desk header cuts off the long staff name.