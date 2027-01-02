# 08e status

Method: `docs/plans/08e-loop.md`. Lane `lane-05/inventory-08e`. The lead writes this file until `READY FOR QA`; the fixer adds the kit's state with every push until `READY FOR MERGE`.

**State: DONE (2027-01-02). KITCHEN ROUND, build 29, `840649cf5`, on `main` with PR #770 (`8b4e828eb`). PR #771 and PR #772 repaired three older browser tests that failed on a slow CI machine (no app code); CI on `main` is green on `9b28d3d57`. Nothing is running; the fixer and QA are stopped.** QA CLEAN on that commit: KR-1 to KR-12 closed, all 12 rows of the owner's list passed. At the owner's word QA ran two things once more on build 29: the tandoor with 40 places (2, 18, 18 and 5 naan, also with Done late) and a rush with delivery (every order cooked, handed out and paid, two deliveries settled, shift difference 0): PASS. After QA's commit: tests and documents only. Spec 03b v1.0.55, rows KR4-1 to KR4-13; cloud migration 0052 only.

**Not run by QA on build 29:** closing the day (last PASS on builds 23 to 25); the karahi itself 25 minutes late (build 27); the drink at 1, 3 and 4 minutes (build 28); an order from a guest's phone.

**Before it, on `main` (PR #767): step 2 of the last scope, build 22, `3756790ac` (2027-01-01), branch `claude/08e-old-faults`.** QA CLEAN on that commit; after it only this file. Built by the lead, spec 05 v1.0.117: CT-1 (R-85, more card money after the slip total was typed), RL-1 (R-99, the desk's "To pay" list at 1280 × 800), R-90 (only a test; P9-57 had repaired it), SB-1 (P9-82, the send bar on a phone). QA tested these four and one day close with more card money after the slip total in it: day DR-0071 is 6,290 (cash 3,380, card 2,910, 6 bills), equal to QA's own sum on the desk, the shift (difference 0), the paper and the owner app. Next: one PR to `main`, one full CI; after that the fixer and QA stop. No migration, no event.

**After QA CLEAN, one line of style, by the lead for the red CI of PR #767:** Close the day in English at 1280: on a day with many rows a row was pressed to 58 px and its text crossed the border. The rule Urdu already had (QA P9-50) holds in every language now. No amount and no button touched.

**Not run by QA on build 22:** the buyer form with an ID number (browser test `12-delivery-settle-buyer`); a rider's settle again (last PASS on `219906aae`, with Skip); Escape in the Activity log's date panel (unit test).

**Step 1, DONE, on `main` (PR #766, `adc5c6c69`, 2026-12-31): the small round before the trial, build 21, `219906aae`.** QA CLEAN on that commit; after it only documents. The money of one full day is right: day close DR-0070 518,660 with 31 bills equal to QA's own sum, shift difference 0, the owner app and the Food cost equal; a delivery carried over the day close and closed above the buyer details' amount. One PR lane to `main`, one full CI, merge commit. A branch database step: cloud 0048 only; no hub migration, no event.

**After QA CLEAN, one line of code, by the lead for the red CI of PR #766:** `audit/Filters.tsx`, the Activity log's date panel keeps the focus when the hub names the business day, so Escape closes it (unit test failed first). The other two red tests were test setups only: the golden day after a dine-in file in the same process, and the upright head measured while "Reconnecting…".

**Not run by QA in the browser, covered by tests only:** the buyer form filled in with a name and an ID number, at a rider's settle and elsewhere (QA types no identity numbers, also no made-up ones; in step 2 a browser test does it at a rider's settle, `12-delivery-settle-buyer`: the details go once, with their own bill only, and are in no event and on no page afterwards); P9-56 on another counter and after a refused close; the date on the kitchen ticket (no kitchen printer there); the tax remark TI-1. The void of food already started was not repeated on this build. **Open, not holding step 1:** P9-82, repaired by the lead with step 2.

| Phase | State |
|---|---|
| 1. S-1a screen design | DONE, on `main` |
| 2. S-1b safe entry | DONE, on `main` |
| 3. S-2, S-3, S-9 any item counted and received | DONE, on `main` |
| 4. S-4 day close reminds about the count | DONE, on `main` |
| 5. S-5, S-7 bill total, late amount, wrong rate | DONE, on `main` |
| 6. S-6 the delivery's rate against the set price | DONE, on `main`; with D-9 (E5-21) |
| 7. N-3 suppliers and khata | the owner's decisions are in `docs/stories/14-suppliers-khata-g1-decisions.md` (every name, date and amount in it is invented); spec 14 v0.3 READY after two review rounds; pictures 35 – 47 approved by the owner 2026-12-28 (`docs/design/08e/phase-7/`); DONE, on `main` (7A and 7B) |
| S-8 the shortage on the owner's phone | spec 16 v0.2 READY; pictures 65 and 66 approved by the owner 2026-12-29; DONE, on `main` |
| 8A orders to suppliers | spec 15 v0.3 READY after two review rounds; pictures 48 to 62 approved by the owner 2026-12-28; DONE, on `main` |
| 8B goods against the order, petty cash joined | same spec, O-18 to O-37; pictures 56, 63, 64 approved 2026-12-29; DONE, on `main` (PR #756, `ffcbbe522`) |
| 8C and 9 | spec 15 v0.4 §3.7 and spec 17 v0.4; DONE, on `main` (PR #761, `776b1a9b3`, 2026-12-30) |
| Urdu for every staff text | about 950 texts, built on `claude/08e-staff-urdu`; READY FOR QA with the small batch after 9 |
| 10, 11 | only stories, spec, review and pictures; no code before the trial |

## Phases 8C and 9: for the common QA round

- **Tested before the handover** (with 8B and PR #755 in it): client 6,338, domain, events and the hub's billing, suppliers, purchase, inventory and owner view 2,006, browser 60. After that came only the fix below, with the alerts' 446 tests.
- **For QA to see too** (01d v1.3.48 IB-1, on `main`; seen by no QA yet): a request that is answered at the very moment it reaches a manager's phone leaves no card there. And the 14 px lines of My shift and Petty cash (05 v1.0.58 QA6).
- **Migrations:** cloud `0046_keep_days`, `0047_forms` (0043 and 0044 until 02q came to `main`, `4f0004eab`). The kit needs a **fresh cloud database once**, between two of QA's scenarios; the fixer moves QA's rows into it, so nothing is lost.
- **02q (table QR) is in the lane and stays switched off.** Owner, 2026-12-30: `main` goes in with the next build for QA, not at the end; **QA's last full round runs on a build that has 02q in it, with QR ordering switched off.** While it is off nothing about it shows to the staff.
- **Minor bugs go in one batch of 4 or 5, one build** (owner 2026-12-30). The next decision is D-13.

## Phases 8C and 9: the kit and the bugs (written by the fixer)

**KIT READY for Phases 8C and 9, 2026-12-30, commit `8b441c01c`** (`c3605ebb0` with P9-01's fix). QA's read-only folder stands on the same commit.

| What | Result |
|---|---|
| The update on QA's own 8B data, no reset: the new cloud with 8B's hubs, then the new hubs | sheets, Live stock, costs, balances and statements, shifts, Z, petty cash, orders and the staff tablets' reads: all the same. The new cloud alone changed nothing. Of the hub's day documents only those that were built again changed; the newest one has the keys `forms`, `buying`, `stock` |
| New data, 28 Jan to 28 Feb 2027, by the hub's own commands and the owner's API | nine items compared, limits, 12 sale days; five forms today, one deleted and one changed since, three past days |
| The fixer's own paper against the owner app's reads | 188 of 188 |
| A first look by taps | the card, the list, a closing form, a lost answer and a lost request, the Order tablet without forms, "Order one thing now". Not looked at by the fixer: the owner app's new pages, Urdu, the other sizes |

The kit keeps a device cut for 8 seconds after a lost form command: the page reads the truth again within a blink, and nobody would see "No answer from the hub".

No bug marked "looks" was left open from 8A or 8B: all of P8B-01 to P8B-48 and 8A's are CLOSED.

| Bug | Class | State | What |
|---|---|---|---|
| P9-01 | A, 8C (O-46, the lead's ruling `5448c1db5`; found by the fixer) | CLOSED `8b441c01c` | "Money in stock": an item used only by a dish without a complete recipe was called "Not used in the last 14 days" and stood in the sum with all of it. Its use is not known now: under "No limit set", out of the sum; "At most" goes on |
| P9-02 | A, 8C (O-3, the lead's ruling `d8b8c83d5`) | CLOSED `1b4f332c7` | "At most" alone was refused with "Fill in both, or neither." The line says now that 0 is allowed at "At least" and what it does. 0 saves; the order then comes only with nothing there and nothing on the way |
| P9-03 | A, 9 (C-24, t-69, the lead's ruling `2efc8edd8`) | REOPENED once, CLOSED `a63fe9237` | A tap without an answer: one option stays marked with Save; a tick stays empty and a "Take back" leaves the answer, and "Not saved. Tap again." stands there only after the hub was read and has it not. Second: an unsaved option stood over the name and time of the saved one; now the hub's own answer is named, without "Take back", and t-69 stands for an option too |
| P9-04 | A, 9 | CLOSED `1b4f332c7` | What is said about a press comes into view: under a field, and at the top of an any-time form after Send and Put right |
| P9-05 | A, 9 (C-24) | CLOSED `1b4f332c7` | "Take back" of a sent form with the answer lost: the message stayed although the page knew the truth |
| P9-06 | A, 9 (§8.1), looks | CLOSED `a63fe9237` | An option that is too long says it at itself, in red; before, the line stood under the last one |
| P9-07 | A, 8C (O-48), looks | CLOSED `a63fe9237` | After "one thing now" was sent, the link "Order one thing now" opened Inventory; it opens the list now, read again |
| P9-08 | A, 9 (C-20, §5, t-41) | CLOSED `a63fe9237` | "Put right" left open over Start day went out with the new day and came back as a bare code. It belongs to the day of the entry; t-41 stands on top and Send is off. The same for "Take back" |
| P9-09 | A, 9 (C-1, t-22) | CLOSED `a63fe9237` | The 21st form said "check the fields"; it says "20 forms is the most." |
| P9-10 | A, 9 (picture 80), looks | CLOSED `a63fe9237` | The field sheet hung on the scrolled page; it stands on the screen |
| P9-11 | A, 9 (C-31) | CLOSED `a63fe9237` | Another branch while a day was open said "Someone removed this."; the open day is let go and the newest one of that branch opens. The tablet's forms pages name the second day of a date: "Day 1 Mar (2)" |
| P9-12 | A, 9 (§8.1) | CLOSED `a63fe9237` | "Discard your changes" although nothing was changed; and it counted all fields, not the changed ones |
| P9-13 | A, 5 (01a S11), looks; found by the fixer | CLOSED `a63fe9237` | The "Add" sheet of the stock table hung on the page as P9-10 did |
| P9-14 | A, texts (17 §8.3, the lead's ruling 2026-12-30) | CLOSED `a63fe9237` | One Urdu word for a piece everywhere, and the units of the Stock page in Urdu |
| P9-15 | A, 9 (C-20, t-38) | CLOSED `a63fe9237` | A "Put right" that was sent said nothing; it says "Sent" in view, also when its answer was lost and it is found again |
| P9-16 | A, 9 (C-33, §6, the lead's ruling `162207eb5`) | CLOSED on build 4 (`9603441ea`) | "As the branch last reported" was the last push of anything; it is the time of the answers shown |
| P9-17 | A, 9 and older pages (§8.3), looks | CLOSED on build 4 (`781577dbd`) | Urdu letters were cut in one-line boxes while they were typed: the box cuts what is higher than its line. The line is 48 px now, on the forms, the khata, the orders, the stock pages and the owner app. Measured in the kit's Chromium: no ink is lost any more |
| P9-18 | A, older page, Urdu | CLOSED on build 4 | "Full 1 kg" was torn in the Urdu line of a stock item: the number at one end, the unit at the other. A weight is one piece with its unit now, also in the "Add" sheet |
| P9-19 | A, older page, looks | CLOSED on build 4 | The head of the Stock page at 390, in both languages: the day and the menu version lay over each other and pushed "More" off the screen. They stand under the title now |
| P9-20 | A, 9 and 8C (§8.1; 15 S-13, S-14), MAJOR | CLOSED on build 4 | At 800 px the owner app's menu leaves 472 px, and two columns broke the names inside words. Up to 1000 px there is one column, and a day of "Last 14 days" opens on a page of its own as on the phone. The fixer found the same on "Suppliers compared"; Money in stock got the same rule. All 23 owner pages were looked at at 800 in both languages: no other broken word |
| P9-21 | A, older page and the pages of 8C and 9 | CLOSED on build 5 | The second tap of a quick double tap on Save fell on the button that stood there on the next page. For 0.7 s after a Save that brings another page its buttons take no tap; the page still scrolls |
| P9-22 | A, older pages (Manager tools at 390), MAJOR | CLOSED on build 5 | The report of a closed day and the Activity log could not be read on a phone. By layout only, at 760 px and below (the lead's ruling); the Urdu line height of the Manager tools cards up to 1000 px (the lead, 2026-12-30) |
| P9-23 | A, 9 (C-26), looks | CLOSED on build 5 | Wrapped Urdu lines of "Close the day" ran into each other on a phone |
| P9-24 | A, 8A (O-9, O-17), MAJOR | CLOSED on build 5 | A double tap on Print could make the order without a paper: the second tap fell on "Finished", and the print was sent only after the text had been read. It goes out with the hub's answer now, once, also when the page is left. A paper that did not print is said, by a toast on another page; no printer set up is no longer called "Sent to the printer" |
| P9-25 | older page (05, My shift) | built, READY-TO-RETEST in the Urdu round | Half English in the Urdu app. The lead: missing Urdu on older pages is a task of its own, right after 8C and 9 (`urdu-staff-texts.md`) |
| P9-26 | A, 9 (C-9, t-51), looks | CLOSED on build 6 | A form that was changed and then deleted while it was filled still said "send again" above "no longer used" |
| P9-27 | A, 9 (C-9, t-51), looks | CLOSED on build 7 | The same when nothing of the form was sent that day: the page said "There is no such form for this day" |
| P9-28 | A, 8C (O-48), looks | CLOSED on build 8 | "One thing now": "Keep 20 pieces" counted, but the button did not look chosen |
| P9-29 | older page (05, My shift at 390, English), looks | built after 9, CLOSED on build 10 | "Supplier: …" runs under its amount, and "Cash / 2 payments" under "amount shows after you count"; the amounts can be read and are right |
| P9-30 | older page (05, Today so far), a wrong number | CLOSED on build 8 | "Petty cash · 1" stood there for two payments: the report's rows are a category and a kind, not payments. The lead's ruling: the amount alone, also for "Petty cash in". The money was right. After 9: the true count (an additive field in the report and in `ZReportIssued`, a version of 05) |
| P9-31 | older page (01b, People), wording | built, READY-TO-RETEST: the box says "Nothing from the role" | The box "What Bilal can do" says "Nothing allowed yet" for a store keeper: the stock rights come from the tablet's Inventory screen (08 S1b-1), and the box counts only what the role gives |
| P9-32 | A, 9 (C-26, picture 88), looks | CLOSED on build 8 | The line of the closing forms on "Close the day" was white with an amber mark; the whole line is amber now |
| P9-33 | A, 9 (§8.1), wording | built after 9, CLOSED on build 10 | Owner app: after a save, another form is opened and left with "Discard changes": the old "Saved" stands above the list again. The data is right. Now it ends when a form is opened |
| P9-34 | older page (owner app, Billing at 390, Urdu), looks | built after 9, CLOSED on build 10 | The add button for bank / Raast stands about 2 px over the edge of its card |
| P9-35 | older page (05, Petty cash of My shift at 390 and 800), a manager could not use it on a phone | CLOSED on build 11 | The form kept its desk width of 920 px in the bottom sheet, so the amount or a button stood off the screen. It is as wide as the screen now, two categories in a row on a phone, and its middle scrolls. The Cash desk's own form at 390 stays: a counter is never a phone (the lead) |
| P9-36 | older page (05, My shift at 1280) | CLOSED, as the spec says | Petty cash 1,250.50 is written 1,251: 05 v1.0.54 R5-17, whole rupees on the desk's screens. The stored amount is right |
| P9-37 | older page (hub admin, Food cost at 390; found by the lead), looks | CLOSED on build 11 | The date broke into three lines and stood over its card. The whole page had the fault (the printers' five columns on a phone): amounts on each other in "one day" too. Repaired for this page; Printers and Fiscal use the same columns and are not looked at |
| P9-38 | older page (hub admin, Food cost) | CLOSED on build 12 | In Urdu the head of an opened day turned its date around (06-03-2027 for 2027-03-06), which can be read as another day; and at 800 the names of the totals stood in a column of 100 px. A failing check of both first (`hub-food-cost`) |
| P9-39 | A, Urdu | MAJOR, build 14 | Activity log: "invoice credited" read as money given back; now "a credit note was made" |
| P9-40 | A, Urdu | MAJOR, build 14 | "Wants to pay: card" and "Paid by card" had the same Urdu (QR ordering, switched off) |
| P9-41 | A, Urdu | MAJOR, build 14 | A request's answer stood at the end of its card and was cut off, so a no looked like a yes; in Urdu the answer now comes first |
| P9-42 | A, Urdu | MAJOR, build 14 | The discount card showed its two amounts in the wrong order; the same rule now for every line of words with numbers in it (`num--line`). The reason is the Urdu word the cashier tapped |
| P9-43 | A, older than 08e, both languages | MAJOR, built by the lead, on the lane: for QA. The owner approved pictures 106 to 109 (`docs/design/08e/desk-buyer/`) on 2026-12-31 | A bill above the buyer limit cannot be closed at the cash desk: it has no way to give the buyer's details. Build 14 only says the limit as an amount. The lead builds it. Does not hold up the Urdu round (lead) |
| P9-44 | A, older than 08e, both languages | MAJOR, build 18: for QA | "Not printed" lies on the counter's page, the Send button too, as long as the printer is off. Not the mouse (QA looked with the pointer away): `followCheckBill` shows it anew at every read, every 2 s. Say it once per check bill, and again only for a different state |
| P9-45 | A, older than 08e, both languages | MAJOR, build 18: for QA | The delivery board on a counter of 1280 px: "ready to go" is 14 px wide, as a kiosk always takes the 1920 layout. Below about 1,600 px take `dl--l`; look at 1568 x 711 too |
| P9-46 | A, Urdu | MAJOR, build 14 | A delivery's "bring Rs 200" change read as "take Rs 200 back" |
| P9-47 | A, Urdu, 08e's page | MAJOR, build 14 | Food cost: the figures stood away from their heads, so a sales amount was read as a menu cost |
| P9-48 | A, older than 08e, both languages by the code | MAJOR, build 18: for QA | Hub admin, Live stock at 800 x 1280: Add and the on/off switch are cut off. Look at it in English too |
| P9-49 | A, Urdu | MAJOR, build 14 | The Cash difference request: counted and expected changed places on the manager's card; the same cause and repair as P9-42 |
| P9-50 | A, Urdu | MINOR, builds 15, 16 and 18: for QA; what is left is under "Later" | One entry for all looks: a count at the wrong dish, times and signs turned round, lines over each other or cut, English names left. Each count and its dish, each time and signed amount is one piece now (`piece`, `itemText`); Urdu-only line rules in `staff-02-additions.css`, measured on 64 screens; the names the system puts in at the start (Cash, Card, Supplies) read in Urdu, the owner's own as typed |
| P9-51 | A, Urdu | MINOR, builds 15, 16 and 18: for QA | One entry for all odd words: QA's better words in `ur.ts` and the desk's table; `void` is ووئڈ everywhere |
| P9-52 | A, older, both languages | MINOR, build 15 | The Not received sheet of To verify was wider than a phone. Browser check first (`05-manager-qa26`, "QA P9-52") |
| P9-53 | A, Urdu | MAJOR, build 15 | A rider's debt read with the words of what we owe. Now "ان کے ذمے"; test first |
| P9-54 | A, older, both languages | MINOR, build 18: for QA | A pop-up alert makes room on the wrong side and the page jumps |
| P9-55 | A, older, both languages | MINOR, build 18: for QA | Delivery board on a phone: the row on top is wider than the screen |
| P9-56 | A, older, both languages | MINOR, repaired by the lead, on the lane: for QA | The desk's "taken" line and the change stay after the payment is removed |
| P9-57 | A, older, both languages | MAJOR, build 18: for QA. Spec 02b v1.0.75, 03b v1.0.54, 05 v1.0.114 TR-1 | Two takeaways with the same token on one date share one card, at the counter and on the Pass. `root_order_id` on both hub answers, spec first (02b v1.0.75, 03b v1.0.54) |
| P9-58 | A, Urdu | MAJOR, build 16 | A rider's paid-back debt read as still owed. Now "واجب رقم واپس ملی"; test first |
| P9-59 | A, older, both languages | MINOR, build 18: for QA | Activity log's Actions filter on a phone: its buttons are below the screen |
| P9-60 | A, Urdu | MAJOR, build 16 | Day report: "2 bills · 2,990" read as 22,990. A value with a word in it is one piece now; the minus of a cash difference too |
| P9-61 | A, older, both languages | MAJOR, build 16 | Cancel this table's order: of a dish with count 2 only one was taken off, the other stayed, cooking and billed. The sheet sent the first of the lines that the row stands for; now every one (04 §8). Test first, and a browser test on the hub (`05-manager-qa26`) |
| P9-62 | A, older, both languages | MINOR, build 18: for QA. Spec 02b v1.0.75 NO-1 | New order at the Store offers Parking, which that device's profile does not have: Next jumps to Inventory and no order starts |
| P9-63 | A, older | MAJOR, build 17, closed | Live stock on a phone: in Urdu the longer Add button left the count 36 px, so 125 read as 12. The count keeps the room of four digits; where that does not fit beside Add, Add stands under it (Urdu at 390, both languages at 360; English at 390 as before). Test first (`02b-tk-d7`) |
| P9-64 | A, Urdu | MAJOR, build 19: for QA | On the Pass and the kitchen screen a carried token's number and day touched: "2" and "7 March" read as 27. A dot and a space between them now; the ready call the same (`token-label.ts`). Browser test first |
| P9-65 | A, older, both languages | MAJOR, CLOSED `456fa91ea`. Spec 02b, 03b TR-1; 03c v1.0.45 CD-1 | The ready call named no day, so today's and the carried token 2 looked alike. Lead's ruling: the day stands beside the number wherever the counter names a carried token: the call, its reminder, the alerts list, the order view, adding to it and its button, the pay panel's head, the word after Hand over, and one line on the token slip. No new field, no new event |
| P9-66 | A, older, both languages | MAJOR, build 19: for QA. Spec 05 v1.0.114 TR-1 | Desk search: "3" and Enter opened the carried bill, not today's. Lead's ruling: with two open bills of one number Enter opens neither, both stand first with their dates; "3 · 7 Mar" opens that one |
| P9-67 | A, older, both languages | MAJOR, build 19: for QA. Spec 03b TR-1 | A Pass or kitchen screen that stays signed in over the day close showed the old tokens without a date. The hub sends the held lines again in the commit that opens the day |
| P9-68 | A, looks | MINOR, 1, 3, 4, 9 CLOSED `3d492cbfb`; the rest under "After the trial" | One batch: a long wait over the amount (Urdu); "Buyer details skipped" blue in the takeaway panel too; the waiting row names its bill; one Urdu word for the customer in the Activity log |
| P9-69 | A, older, both languages, found by the fixer | MAJOR, build 19: for QA. Spec 02b v1.0.75 DL-1 | A token's drawer that was open while another device added to the token went on with the old bill ("Paid · Rs 650" with Rs 250 due), and it heard no discount. It follows the rail's reads now. The hub never took the old amount (`BILL_DUE_CHANGED`), so no bill was closed with money missing |
| P9-70 | A, both languages, QA on build 19 | MAJOR, CLOSED `456fa91ea`. Spec 02b v1.0.75 TR-1 | A carried token whose first order was handed over, with an addition made today left, lost its date at the counter and stood beside today's token of the same number. The hub gave the date by each order's own time; it goes by the token's first order now, a delivery's addition too |
| P9-65, the rest | A, older, both languages | MAJOR, build 20: for QA. Spec 03b v1.0.54 TR-1 | The managers' alerts list: "not started" and the request to give an unpaid order name the carried token with its day too |
| P9-71 | A, both languages, QA on build 19 | MAJOR, CLOSED `456fa91ea`. Spec 05 v1.0.114 TR-1 | Desk list at 1280: the chip of a carried delivery held the whole name and Rs 13,430 stood as "3,430". The chip is the number with its day under it now. Browser test first |
| P9-72 | A, looks | MINOR, points 1, 2, 3 and 11 and the QR button CLOSED `456fa91ea`; 4 to 10 under "After the trial" | Found bills above the suppliers; the open bill's name whole; "2 · 8 Mar" in English on an Urdu desk; the order view says what is due after a discount; QR inside the pay column on a five-figure bill |
| P9-73 | A, older, both languages | MAJOR, CLOSED `456fa91ea`. Spec 03b v1.0.54 PN-1 | Pass at 1280: a row with a clock or late timer cut the dish's name and its count. The name wraps, the count is whole. Browser test first |
| P9-74 | A, older, both languages | MAJOR, CLOSED `456fa91ea`. Spec 03b v1.0.54 PN-2 | Pass at 1280: a request in the band had no Open. Browser test first |
| P9-75 | A, money | MAJOR, CLOSED `219906aae`. Spec 05 v1.0.114 BD-5 | Settling a rider with a delivery above the buyer details' amount was refused with no form and no Skip, and with a raw "{threshold}". The desk's own form now, delivery by delivery; the counted money stays |
| P9-76 | A, money | MAJOR, CLOSED `219906aae`. BD-5 | At 800 and 390 the buyer form opened behind the takeaway pay panel. Found with it by the lead's check: on the desk at 800 and 390 the form could open half or wholly outside the screen when the focus had moved the page |
| P9-77 | A, looks and words | MINOR: under "After the trial" | A batch of ten |
| P9-78 | A, money | MAJOR, CLOSED `219906aae`. BD-6 | Delivery, Pay first: the pay panel ran off the page, "To pay" read "Rs 1" for Rs 1,040 |
| P9-79 | A, money | MAJOR, (1) CLOSED `219906aae`, BD-6; (2) after the trial (D-13) | (1) "Change split" by amount counted from person 1's share and was always refused. (2) a typed share may come out Rs 1 off on a long bill; the sum is right |
| P9-80 | A, money shown | MINOR, CLOSED `219906aae`. BD-6 | Card total and "Still to pay" of six figures lost their last digit under the desk's list |
| P9-81 | A, money shown | MAJOR, CLOSED `219906aae`. BD-6 | "Load the bag" at 1280: the order's tile read "Rs 88," for Rs 88,260 |
| P9-82 | A, money shown; found by QA on build 21 | CLOSED `3756790ac`. Spec 05 v1.0.117 SB-1 | New delivery, Pay first, phone 390, Urdu: the bar at the bottom shows "Rs 89" for Rs 890. At 800 and 390 the bar's total also left out the delivery charge and the tax; now it is the cart's. The pay panel after it shows the whole amount |

Build 19, 2026-12-31: P9-64 to P9-67 and the cheap part of P9-68, each with a test that failed first (P9-68's three looks: only the waiting row has one). P9-69 the same way. In it: `main` with PR #764. Checks on the merged code: typecheck; lint; unit tests of the client, the packages and the hub's touched parts 11,004 passed, 1 skipped (before the merge the whole client and hub: 13,770); browser, one worker: tablet 65 (before the merge 196), counter 272 passed, 2 failed. Of those two, `05-desk-qa6-screens` (the sleeping tab) passed when run again once; `02b-tk-late` fails about every second time on this server, also without P9-69's change, as in build 18. No test loosened. No CI ran.

Build 20, 2026-12-31: P9-65 (rest), P9-70, P9-71, P9-73, P9-74 and P9-72's points 1, 2, 3 and 11 with the QR button; the tests written first and seen to fail, except points 1 and 2. In it: `main` with PR #765. Its LF-11 and the lane's own P9-44 mended the same fault in two ways and met in the merge (a notice over the order panel at 1000 × 528, found by LF-11's test): LF-11 stays, the lane's rule is out, both tests pass. Checks: typecheck; lint; before the merge the whole client 6,661 and the hub's touched parts 2,216 (1 skipped), browser tablet 42 of 42, counter 258 passed and 2 failed; on the merged code the client 6,661, the hub's orders, engine and QR load 1,000, and the browser files of the changed screens. The one red file is `02b-tk-late`: both languages in the first run, English only when run again; it goes red now and then on this server, also without these changes, and was 12 of 12 at the lead's. No test loosened. No CI ran.

Build 21, 2026-12-31: P9-75, P9-76, P9-78, P9-79 (1), P9-80 and P9-81; the pages and their styles only, no hub code. Each browser fault but P9-79 (1) was seen red first. Checks: typecheck; lint; the whole client 6,666; the hub's delivery 212; browser, one worker: counter 330 passed, none failed (`02b-tk-late` too), tablet delivery files 4 passed. New browser files: `05-buyer-places` (a bill above the buyer details' amount at every place that closes one), `12-delivery-settle-buyer`, `12-delivery-pay-panel`, `12-amounts-whole` (five and six figures). Not covered: the desk held upright. No test loosened. No CI ran.

## The last scope before the trial (owner, 2026-12-31, word for word, from the lead's chat)

- "Build 20 is the last build of this small round. After it, repair a new finding only if an amount or stock is wrong, an order or data is lost, a wrong dish or a missed allergy can happen, or staff cannot finish their job. Everything else goes on an "After the trial" list. Then QA CLEAN, one PR, full CI, and merge into main. The rider app waits for this."
- "STEP 1: finish build 21 with the five bugs you named. QA tests them, what is open from build 20, and the money of one full day. Then QA CLEAN, one PR, full CI, merge into main."
- "The rule for a new bug from now on: repair it only if an amount or stock is wrong, an order or data is lost, a wrong dish or a missed allergy can happen, or staff cannot finish their job. Everything else is one line on the "After the trial" list, with no repair and no new round. No new feature, no wording or looks round, no batch and no whole chicken."
- **D-13** (P9-79 (2)): "D-13: trial ke baad theek karein". A typed share of a split by amount may come out Rs 1 off; the sum is always right. QA's case: 2 people, 152,460, typed 151,810, booked 151,809 and 651. The lead tried 36,000 made-up cash bills of at most 30 lines, without a discount: never more than Rs 1; none with 2 or 3 people, about 5 in 100 long bills with 4 people, more with 8.

## After the trial (one line each)

- D-13, above: a share Rs 1 off the typed amount.
- Held upright (800) with four screens or more, while the hub is reconnecting: the table's name in the red head is squeezed into lines.
- Cash desk held upright (800) or on a phone: amounts and Final bill cut at the side; needs its own layout.
- P9-77, all ten points: the Pass in Urdu at 1280 breaks words beside a late timer; "Hand over 1 of 2" runs out of its button in English; "1 of 2 handed to customer" names no day; the table order's head with 7 tabs; the desk's list low in Urdu at 1280; the words of a refused split of a delivery still in the kitchen; the Paid tab does not find "2 8 Mar"; the "not started" alert of a delivery names no order; the card slip's box on a phone in Close the day; Esc in the buyer form after a double tap.
- With the "drawer above the limit" card on the desk, the open bill's list of dishes has no room at 1280; the total and the pay column are right.
- In the buyer form on a phone the Urdu word of Skip runs over its button.
- P9-68, points 2, 5 to 8 and 10 to 18; P9-72, points 4 to 10.
- The receipt of an addition to a carried token says "TOKEN 2 - PAID" without a day; the person's button in the Pass's top bar runs out of the window at 1280 with three screens or more; "Pay later · being made" is cut in the desk's list at 1280.
- P9-72 (2), what is left: the word order of the Urdu title of a carried token.
- Pay panel at 1280: "Give change" can be below the fold; "Customer gave Rs 160,000" runs over its border, readable. Mixed payment: the Enter chip is cut.
- A long "Ready by" time names no day. Close the day, paid food not made: a dish added today to a carried token stands without its day.
- The Pass on the store tablet: at 390 in Urdu a blank first screen; a filter tapped after scrolling shows an empty page until one scrolls up. The card of a carried delivery at 390 and 800: lines over each other.
- Hub admin's sign-in at 800: names out of their cards.
- The sheet "This order isn't sent" on a new delivery: "{n} items · amount" is the items only, without the delivery charge. No money is taken there.
- Close the day on the phone names wallet money still to verify "from DR-0069"; the paper says DR-0070, which is right. The amounts are the same.
- Cash desk at 1280 with two suppliers to pay on top: "To pay" shows no whole bill until one scrolls.
- The rest is under "Later" at the end of this file.

Kitchen round, QA's list on build 29 (`840649cf5`), 2027-01-01. From the kitchen report, not repaired in the round:

- The owner's own (2027-01-01): **take back after a wrong hand-over**, no time limit while the bill is open, with the name in the activity log. Today food handed over for the wrong table cannot be taken back, neither in the app nor by the hub.
- The owner's own: a strip "Late: F2, G4" that jumps to the card.
- The owner's own: kitchen alerts as one thin line.
- The owner's own, if small, and it is not (2027-01-02): the words "when the place is free" on a next dish that comes while its place is still taken. It needs the places each dish takes, on two screens and in two languages, its own rule beside "Press Start", and a QA round.
- Decided by the owner (causes a, 2027-01-02): Done pressed late, the next dish keeps coming at its time although the place is still taken. Stays.
- Decided by the owner (causes b): the batch tandoor stays as it is; the restaurant uses "slot". (causes c): no extra button, 2 taps for 30 roti and 6 for 90.
- Batch tandoor: 31 roti go in as 1 and then 30; different breads go in one load after another (14 min, slot 5).
- Start never pressed: new dishes still come, 4 dishes on 2 places after 15 min (KR4-4 keeps it so).
- 5 seekh of one order on 3 places: the first 3 stand ready 10 min until the last 2 are done.
- Three orders of the same karahi on one place are cooked one after another, never together.
- Pass with 40 orders: 8 whole cards at 1280 and also at 1920, 4 upright; late orders do not come to the top.
- Pass held upright shows no clock.
- Pass, "Who takes it?" on a card in the second row: the names lie under the lower edge at 1280.
- Kitchen screen at 1280: only 4 of 8 cards in sight; several alerts cover "Next".
- Ready time on a dine-in card is the dish's own plan, not the time told to the guest.
- After a reload, Pass and waiter tablet must sign in again.

Seen in the kitchen round and left:

- A takeaway token's order note is not shown in the waiter's token view.
- A kitchen screen left on overnight still shows orders the hub gave up after 12 hours; Done says "This order is no longer in the kitchen", a reload clears them.
- When a dish goes early because a place is free, the bread of its order can show a start time that is too late ("start 5:25"); the bread itself came in time (5:17).
- A restart of the hub in its maintenance hour makes one more nightly backup (harmless).
- CI only: `windows installer`, check `backup-no-stick`, is red when it runs between 04:00 and 05:00 UTC (PR #770, 2027-01-02 04:17): the runner's clock is in the test hub's `maintenance_hour` 4, so the nightly backup runs at the restart, as it should, and the check takes it for a second boot backup.
- Pass in Urdu: "1 of 2 done" beside a dish's Latin name stands in the wrong order.
- Pass upright (800): the "All 16" button covers "Pass / Gulberg".
- Store tablet at 1280: the Pass's header runs off the screen; clock, inbox and user menu are not seen.
- One card with two dishes started apart: the ring counts the first, "Done already?" the second.
- A station's alert goes only to its first paired screen; with an old paired screen left over, the screen in use shows no alert (its cards are red).
- Dish started late: the bread of the same order on another station does not wait for it (engine plan).
- Alert "5 x Naan not started" although 4 of them were cooking.
- Floor tile and delivery board keep the old promised time when a dish is started late. (On build 28 QA saw the tile take the new time at Start; the delivery board is open.)
- A counter drink promised for 3:54 counts as late from 3:51.
- A table's age read 8 min live and 15 min after a reload.
- Pass takes a station's new setting only after a reload.
- Waiter's sheet: the green "Serve, n at the Pass" only scrolls to rows already in view, so the tap looks dead.
- Pass: one dish of a card served, the card gets lower and the cards under it move up (KR3-16 (5), by spec).
- Pass: a table's card that comes back with a dish made again is taller than before and pushes the card under it down (KR3-16 (5), by spec).
- Kitchen screen: with many alerts the "waiting for the Karahi" line under "Later" has no room and is not shown.
- Pass: an older card can stand below the fold while a newer one has the visible place; the first card on an empty Pass may stand in place 3.
- Pass, upright: empty gaps between cards.
- Pass: the orange late row covers the card's lower edge.
- Pass: "Ready by2:43 PM" without a space, and cut with the Takeaway filter on; "Seekh kebab (4 pcs)" squeezed; the message band cuts long text.
- Waiter's floor map in Urdu: a button in two lines touches the line above it.
- A row not yet sent shows a clock sign beside a time of day.
- Close the day: the wallet rows run together.
- Not tested: an order from a guest's phone (QR ordering is off in the kit).

Build 18, the small round before the trial, 2026-12-31: P9-43 and P9-56 (the lead's), P9-44, P9-45, P9-48, P9-54, P9-55, P9-57, P9-59, P9-62, the rest of P9-50 and P9-51, each of the fixer's with a test that failed first. Cloud migration 0048. Checks: typecheck; lint; the related tests 15,533; browser: the tablet 241 of 241 with one worker, the golden day 51 of 51. The counter's files ran with two workers first: 317 passed, 42 failed; those again with one worker: all but `02b-tk-late` (both languages). That file fails as often on the lane before this round (5 of 6 runs on `9186a6f20`, 6 of 6 now, on this server): it moves the page's clock forward and the page takes the hub's time again. No test loosened; one expected name in `05-golden-day` follows 05 v1.0.114 TR-1 (a carried token says its date). In one run the golden day's slip toast (R10-9) was not seen; the runs before and after it passed. No CI ran.

Build 17, 2026-12-31: P9-63 only, a layout rule of the kit's `bundle.css`, with a failing browser test first. Checks: typecheck; lint; the client's admin, forms and component tests 262; browser `02b-tk-d7`, tablet and kiosk, 12. No CI ran.

Build 16, 2026-12-31: P9-58, P9-60, P9-61, the rest of P9-50 and P9-51. P9-58 and P9-61 with a failing test first. Also in it, tests only: the lead's two repairs of the desk's sign-in wait (`05-desk-qa19`, `05-desk-pc-close-blocked`), no assertion changed. Checks: typecheck; lint; the whole client suite 6,618; the ui-kit's 25; browser, one worker: the counter's desk files 101, tablet 61 (manager tools, delivery, tables, orders, takeaway, the Pass) and `05-manager-qa26` 7. Left for the small PR: on a phone the Pass's red strip shows few words, in English too; "1" with a plural noun on Live stock. After this build only a MAJOR goes into the lane (lead); QA's last round runs on the final build.

Build 15, the Urdu round's small ones in one batch, 2026-12-31, with `main` in it (`08ec46bb6`, PR #762): P9-50 to P9-53. P9-52 and P9-53 with a failing test first. Checks: typecheck; lint; the whole client suite 6,610; the ui-kit's 25; browser, one worker as CI does: tablet 72 (manager tools, delivery, tables, orders, takeaway, the Pass), the desk 27 on the counter, Food cost 8. With two workers on one hub some files failed at sign-in (`02b-order`, `02a-tables`); with one worker they pass. Not measured for lines over each other: delivery's pages, the hub admin, the kitchen screen; QA looks there. The day and month in a head stay "21 Oct", as the approved pictures have it.

Build 14, the Urdu round's MAJOR ones, 2026-12-31, with `main` in it (`ff350cb37`, PR #760, UP-1): failing tests first; typecheck; lint; the whole client suite 6,595; the hub's engine 338; browser: the desk 23 on the counter, delivery 4, Food cost 8. One of the desk's (`05-desk-qa19`, My shift at 390 in English) failed once in the common run, while QA's Chrome worked on the same server, and passed run again alone, unchanged; its cause was not found. Also in it, from the lead: three texts, and a large "Customer gave" stays in one line. P9-50 to P9-52 (looks, English left, odd words) are one batch, build 15.

Checks: failing tests first (domain and cloud); typecheck; lint; 104 tests of purchase, stock money, ordering and the page. Open decisions: none, the next is D-13.

Build 2 (`1b4f332c7`, P9-02 to P9-05): failing tests first; typecheck; lint; the forms' tests 35, the limits form, the order rule and the hub's order read 69; the texts in both languages; browser files 08, 15 and 17 on the tablet, 52 passed.

**Build 3, tested commit `a63fe9237`, 2026-12-30: with 02q in it** (the lead's merge; his word: the whole hub suite 7,052 passed, 2 skipped). Table QR ordering stays off. P9-03 (second) and P9-06 to P9-15. Typecheck; lint; the whole client suite 6,569; browser files 08, 15 and 17, 52 passed; the cloud's forms, stock money, ordering and table QR 112. Four cloud files failed at first, only because this server's test database still had the old number 0043; on a new one they pass. The kit's cloud databases were made anew with migrations up to 0047: 74 tables each, row by row the same. The update a live cloud will see (0042 to 0047) was tried on a copy of the 8B data: 73 tables the same; the hub's 0057 and 0058 on a copy: no row of an old table changed. QA's last full round runs on this build or a later one.

**Build 4, 2026-12-30** (P9-16 to P9-20): failing tests first; typecheck; lint; the whole client suite 6,577, after it only two lines of CSS with 52 tests; the cloud's forms 18; browser files 08, 14, 15 and 17, 63 passed; the owner app's own browser files, four sizes in both languages, 288 passed.

**Build 5, 2026-12-30** (P9-21 to P9-24): failing tests first; typecheck; lint; the client suite 6,585; browser files 08, 14, 15, 17 and t1 day close on the tablet 54 passed, 05 (QA19, QA6 phone) on the kiosk 12 passed; the owner app's own browser files 288 passed.

**Build 6, 2026-12-30** (P9-26, and `main` with PR #759, 03a v1.2.27): typecheck; lint; the engine 790; the hub's guest, print, kitchen, Pass, orders and forms tests 1,458; the browser files of the kitchen screen and the Pass 56 passed, of the forms 8. The kit's data stays, QR ordering stays off. Nothing else comes from `main` without the lead's word.

**Build 7, 2026-12-30** (P9-27): typecheck; lint; the client suite 6,587; browser files of the forms 8. From here a minor bug of looks or wording that stops nobody goes on the list "after 9" and is not built.

**Build 8, 2026-12-30** (P9-28, P9-30, P9-32): failing tests first; typecheck; lint; the client suite 6,588, one of them put right after it (it still asked for the count that is gone) and its folders run again; browser: the golden day, 05 QA19 and the phone guard on the kiosk 63 passed, the orders 5, the forms 4. **QA's last full round runs on this build, from scenario 1** (the lead: the round is full and on the very build that is merged).

**Known limit of P9-24, accepted by the lead:** a printer that is failing already, with papers waiting ahead of this one, does not try this one, so only the printer alert says it, as with the kitchen tickets.

**QA CLEAN, 2026-12-30, Phases 8C and 9, on build 8, `d0e5f14e1`.** The last full round, scenarios 1 to 30, ran on this very build, from scenario 1, with 02q and PR #759 in it and table QR switched off (nothing of it was seen by the staff), with the short kitchen path. No blocker, no major, nothing wrong in money, stock or numbers. All P9 bugs of class A are closed, except the ones on the list below; no decision is open. QA says exactly: pictures 76, 86, 87, 89 and the limit form of 75 were laid beside the page on earlier builds, not again on build 8; the states of 76, 86, 87 and 89 were used on build 8 and nothing wrong was noticed.

| DONE (08e-loop §1) | Proof |
|---|---|
| 1. Spec READY | 15 v0.4 and 17 v0.4, the lead's; reviews in `docs/reviews/` |
| 2. TDD, one task per commit | every fix of this round had a failing test or check first and cites its row |
| 3. Local checks green | builds 1 to 8 above. **No CI has run on the lane;** the whole hub suite did not run again after build 3 (7,052, the lead), since then the hub got PR #759 (its guest, print, kitchen, Pass, orders and forms tests 1,458 on build 6) and no code of ours |
| 4. Chrome QA clean | above |
| 5. The lead's review | the lead's to write |
| 6. Merged to `main`, all checks green | the lead's PR |

**After the round, found by the CI of PR #761 (the lead, 2026-12-30):** `05-manager-qa26.spec.ts`, Urdu, 390: at one scroll place the middle of the card "To verify" stood in the last pixel above the tab bar (753.1 of 754). The Urdu lines of P9-22's cards were 1.9 of their size, so a card ended inside a pixel; they are 36 and 28 px now. The test is as it was. It moves these cards by 1 to 2 px, only in Urdu and up to 1000 px wide; QA looks at that one page again in the kit, the full round is not repeated for it.

New migrations of 8C and 9: cloud `0046_keep_days`, `0047_forms`; the round changed none.

**After 9, looks and wording, in this order:** P9-33 first (an old "Saved" comes back in the owner app; the fix and its test are ready, not in the build); P9-31 (the words are the lead's); P9-29; P9-34; and from P9-30 the true number of petty cash payments. P9-25 belongs to the Urdu task.

**The batch "after 9", 2026-12-30, on the lane after PR #761 (`776b1a9b3`):** P9-33, P9-29, P9-34, the lead's word. Each had a failing test first: P9-33 a test of the page; P9-29 a browser check of My shift at 390 with long names and amounts (`05-desk-qa19`; the advance's row had the same fault and is repaired with it); P9-34 a new file of the owner app's audit (`billing-methods`). Checks: typecheck; lint; 6,588 tests of the ui-kit, `apps/client/test`, the owner app, billing and desk; the owner app's audit 296; `05-desk-qa19` and `05-desk-qa6*` on the kiosk 29. No text, no event, no migration changed; `ur.ts` is untouched. Not started: P9-31 and the petty cash count.

**P9-35 and P9-37, 2026-12-31, before the Urdu push (the lead's word):** CSS only, failing checks first: P9-35 in `05-desk-qa19`, P9-37 in a new file of the audit (`hub-food-cost`, four sizes, both languages). Checks: typecheck; lint; 6,588 tests; the owner app's audit 304; `03b-admin`, `05-qa28-hub-admin`, `05-desk-qa19`, `05-desk-qa6-phone` on the kiosk 17, 4 skipped by their own rule.

## Phase 8B: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY, pictures approved | done 2026-12-29 | `docs/specs/15_*` O-18 to O-37; `docs/design/08e/phase-8/` 56 to 64 |
| 2 | Built with TDD | done | domain, events, hub, cloud and client tests of `purchase`, `suppliers`, `inventory`; browser `15-` |
| 3 | Local checks (no CI on a lane push) | done 2026-12-30 | before the last five fixes of 8A came in: typecheck; hub folders suppliers, purchase, inventory, owner view, alerts 1,129; client folders 2,740; cloud 1,281; browser 08, 14, 15 53; golden day 51. With them: client typecheck, the purchase tests 87, events 593, domain 698 (its last third still runs, see the next push). The full CI runs at the merge PR |
| 4 | Chrome QA clean | done 2026-12-30 | tested commit `b9141d691`; P8B-01 to P8B-48; which part on which build stands in "QA CLEAN" |
| 5 | Lead review | done 2026-12-30 | below |
| 6 | Merged to `main` | done 2026-12-30 | PR #756, merge commit `ffcbbe522`; all checks green on `71bcd52d1` |

New migrations: hub `0055`, `0056_petty_joins`, cloud `0042_receive_prefilled`. The cloud goes out before the hubs.

**Lead's review, 2026-12-30, `2f03c7e88..b9141d691`:** the code of every QA fix read. No new migration, event, command, right or error code. Three fixes touch a rule: a join of petty cash is measured bill by bill (P8B-16, O-32), a written amount is put away when the item moved after it (P8B-43, O-6), and a line that has arrived takes no goods while another waits (P8B-45, O-21); all three are in the spec. No test skipped. The FULL round was not repeated after `a6a225a71`: accepted, since only P8B-44 to 48 came after it, QA saw each of them and the main path again, and the full CI runs on the PR. **Not checked:** paper on a real 58 mm printer, and nothing on the restaurant's hardware.

## Phase 8A: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY, pictures approved | done 2026-12-28 | `docs/specs/15_*` O-1 to O-17, Foundation v1.24 (stream type `purchase`); `docs/design/08e/phase-8/` 48 to 55 |
| 2 | Built with TDD | done | domain, events, hub, cloud and client tests of `purchase`; browser `15-purchase-orders` |
| 3 | Local checks (no CI on a lane push) | done 2026-12-29 | with 8B on top, up to 7B's D-11: typecheck; hub 1,127; domain and events 1,613; client 2,693; cloud 1,281; browser 08, 14 and 15 52; golden day 51. With all of S-8: typecheck; owner app, words and app 984 |
| 4 | Chrome QA clean | done 2026-12-30 | tested commit `c8fb3c5a6`; P8A-01 to P8A-34 below; D-12 answered and built |
| 5 | Lead review | done 2026-12-30 | below |
| 6 | Merged to `main` | done 2026-12-30 | PR #754, 23 checks green, merge commit `0892cbc72` |

New migrations: hub `0054_purchase_orders`, cloud `0041_ordering`. The cloud goes out before the hubs. Not checked before QA: a real hub and cloud together; the order on a real 58 mm printer.

**Lead's review, 2026-12-30, `9b1bd7d19..c8fb3c5a6`:** all 19 fix commits read. No new migration, event, command, right or error code. The hub changes in two places only: `order-needs` says `need_about` for what a dish with an incomplete recipe uses (O-6), and the printed order names the day of the version it replaces (O-17). Neither moves stock, cost or money. No test skipped, no assertion loosened: the emptied box of plates now follows O-4 and has its own test, a yesterday's draft keeps only the order without an answer (P8A-32), and the receive-only person's test follows O-36. Merged into 8B, 8C and 9; there the purchase tests pass. **Not checked:** the order on a real 58 mm printer, and nothing on the restaurant's hardware.

**Owner, 2026-12-30:** (1) units in Urdu are کلو، گرام، لیٹر on every page, also where an older approved picture shows kg, g or L; (2) one word for a recipe everywhere, ریسیپی, also where an older picture or text has ترکیب. Built on `claude/08e-lists-9` (`apps/client/src/i18n/units.ts`), goes with the common round of 8C and 9; no figure changes. Until then the lane keeps the old words: no bug in the round of 8B. (3) Pictures 91 to 101 are approved, cut parts are costed by market price, goods beyond the recipe in a batch get a line of their own on the owner's phone, prepared goods thrown away or eaten by staff in rupees wait for the end of the trial. Phases 10 and 11 stay on paper until the trial is over.

## Phase 8B: the kit and the bugs (written by the fixer)

**KIT READY, 2026-12-30 03:12 PKT.** Commit in the kit: `2f03c7e88`. No CI on the lane, local checks only; CI runs at the merge PR.

- **The update, on QA's own 8A data (35 days, 23 closed sheets), without a reset, the new cloud first with the old hubs still running, then the hubs.** The sheets, Live stock, costs, balances, bills, X and every order read the same before and after. New are only 8B's own fields (0, none or empty), its empty tables of `0055` and `0056`, and `receive_prefilled` = off of `0042`. In the hub's tables the row counts of moves, receipts, bills and order lines are the same; those tables gained columns.
- **My paper against the hub,** on this kit: ten deliveries and five joins as commands, 54 of 54 numbers agree (stock, balance, rest, day, drawer). Then reset.
- **Seeded start:** Thu 28 Jan 2027, 12:45, day open; orders 1 to 28. An order holds 20 items at most (O-9), so "25 items" are orders 21 and 22 of one supplier.
- Phases 1 to 8A and S-8 are readable; 8B's lists are empty. 8A's end is saved.

**First fixes** (each with a failing test first; typecheck, lint, 602 client tests, browser files 15 and 08-inventory 42 green):

| Bug | Class | What it was | Commit |
|---|---|---|---|
| P8B-04 MAJOR | A | "Did not come" told the ordered weight before anything was weighed (O-18a); now "Yoghurt: did not come, comes tomorrow". The branch setting on: with its weight, as before | `53f36ffd0` |
| P8B-08 | A | the question about the rest showed "{qty}" | `53f36ffd0` |
| P8B-01 | A | the grey rate of an order's bill was called last time's | `47c5751c5` |
| P8B-02 | A | goods of an order written on another tablet: its row went, the day beside it stayed old; both are read now. Goods without an order still show on focus only (08 §6, no live message) | `ac6935710` |
| P8B-03 | A | English "kg" in the Urdu boxes of pictures 63 and 64 | `34bd1b1cf` |
| P8B-06, P8B-10 | A | an order finished by receiving had no sum in the list; a line closed short did not say what came of it | `4f77ac219` |
| P8B-07 | A | the first tap on "Write the bill now" or "Save" was lost, the page moved under it | `99556cf74` |
| P8B-09 | A | a bill written later on Deliveries never said the difference to the order's rate (O-19) | `99556cf74` |
| P8B-11 | A | the supplier's only order, picked in the form, could not be taken away again | `99556cf74` |

**P8B-05 (reported as MAJOR), no change made:** "Pay later" became "Pay from the counter" when the bill total was typed. This is 14 P-19: "Pay from the counter (preset for daily)", and it needs an amount, so it is chosen when the amount is there. Ali Vegetables and Sunrise Bakery are daily suppliers; Bismillah Meat, where it stayed, is weekly. It is the amount, not Tab. **FOR THE LEAD:** the rule is built as written, but the person sees a choice move by itself, to one that takes money out of the drawer. If that is not wanted, 14 P-19 has to change. **Lead, 2026-12-30:** it stays. The choice only marks the bill for the counter; the drawer changes when the cashier pays it. A choice the person made by hand is never changed by the amount. P8B-05 is closed without a change.

QA has closed P8B-01 to P8B-11 on `d3e722c3e`.

**Second build** (each with a failing test first; typecheck, lint, 708 client and supplier tests, browser files 14, 15 and 08-inventory 53 green):

| Bug | Class | What it was | Commit |
|---|---|---|---|
| P8B-16 MAJOR | A | petty cash could be joined without a question to a delivery the counter had paid in full, when the supplier was owed for other bills | `2c606de91` |
| P8B-12, P8B-13 | A | an item switched off was told with its weight and "comes tomorrow"; on a phone the bill opened below the screen | `bd451f3f4` |
| P8B-14 | A | raw unit codes ("10 l", "200 piece") beside petty cash, also in Urdu | `fee269413` |
| P8B-15 | A | from the P8B-07 fix: after a tap the cursor stayed in the weight box | `96e429d3b` |
| P8B-17, P8B-18 | A | a red line stayed after "Did not come"; "write it on the supplier's page" where there is no such page (O-26) | `fd51ade08` |
| P8B-19 | A | an open order left out what came of a line closed short, "Finished" counted it | `c4c1ab3b1` |
| P8B-20 | A | a join of an undone delivery stood in the list like a live one | `970cc0105` |

**FOR THE LEAD, P8B-16:** O-32 says "Already paid in full by other money → 14's `SUPPLIER_OVERPAID` question". It was built on the supplier's whole balance (14 P-27); it now looks at the bill itself (14 P-11, `settleBills`), which includes the old case: more than the balance is always more than these bills have open. No new code or field; `advance_minor` is here "how much of it is paid already". So its words on this page changed, from "Rs 840 more than we owe" (not true when others are open) to "Rs 840 of this is already paid. If you join it too, that money counts for their other bills, or stays with them as an advance." Please say in O-32 that it is meant bill by bill, or tell me if it is not. **Lead, 2026-12-30:** it is meant bill by bill; O-32 says so now.

QA has closed P8B-12 to P8B-20 on `d1748d3d0`, and opened P8B-02 again (first re-test failed).

**Third build** (each with a failing test first; typecheck, lint, 1,939 related tests, browser files 14, 15 and 08-inventory 53 green):

| Bug | Class | What it was | Commit |
|---|---|---|---|
| P8B-02 (again) | A | goods of an order written elsewhere while an inner page of Inventory was open: after Back the day was old. The day is read again only when an order moved; the counts of day reads of 08 S1a-9 stand | `57dc8e709` |
| P8B-21 | A | after a good save "not saved yet", when the "money for goods" ticks were tapped in another order than the list; nine billing fields had no name in that question | `14011b56f` |
| P8B-22 | A | the weight could be made smaller than what was bad of it | on the lane, "(P8B-22)" |
| P8B-23 | A | an archived item stood as a raw code beside deliveries, on the statement and in petty cash | on the lane, "(P8B-23)" |
| P8B-24 | A | who may not order was offered "A new day" and "Close the order" | `57dc8e709` |
| P8B-25 | A (looks) | "Last 7 days" was no card (picture 62) | `339a67e88` |
| P8B-26 | A | a join to an "already paid" bill named the bill's amount, not the part joined. The statement's line has a new optional field `joined_minor` | on the lane, "(P8B-26)" |

**FOR THE LEAD, P8B-23, the part that is left:** the hub's config holds no archived item (01a snapshot), so the hub forgets its name. It now takes the name of the last order the item stood on. An archived item that was **never ordered** still shows its code on old deliveries. To close that, the snapshot has to carry the names of archived items: a change of the contract cloud to hub, so not mine to make.

QA has closed P8B-02 and P8B-21 to P8B-26 on `2de54feee`.

**Fourth build:**

| Bug | Class | What it was |
|---|---|---|
| P8B-27 | A | petty cash for goods did not say what was written with it ("Paid to", else the note), so two of one day looked the same. `petty-joins` entries have a new optional field `words`; it stays on the hub, no event and no log has it |
| P8B-28 | A | the opened line "Paid from petty cash" named no bill and no petty cash (14 P-41). It now has the goods, the bill with its day and amount, the petty cash with its words, and "Open the delivery". The statement's line has a new optional field `petty` |
| P8B-29 | A (looks) | "Did not come" on the phone: the reason stood in a narrow column, not on its own line (picture 59) |
| P8B-30 | A | goods received in another unit than the order's rate (pao, rate per kg): "order: 720" under a box in Rs/pao. It says "order: 720 per kg" then |
| P8B-31 | A (looks, older than 8B) | owner app on the phone, Billing: the receipt preview made the page move sideways and its amounts stood off the screen. It scrolls inside its card |
| P8B-32 | A | phone: after "It will not come" for the last open part the order's page was empty. The open order stays on the page when it is finished, here or on another device |
| P8B-33 | A (older, Phase 7) | the English statement as a picture: "(already paid: 600)" behind goods with an Urdu name was turned round, it has its own line now; a delivery without an amount that was undone said "0", it says "(amount to follow)" |
| P8B-34 | A | petty cash and goods: a delivery for two orders named only one. `petty-joins` deliveries have a new optional field `order_nos` |
| P8B-35 | A (words, older, 8A) | Orders opened from "Order goods" said "Inventory" on its way back; it says "Order goods" |

Checks: typecheck, lint, 1,949 related tests, browser files 14, 15 and 08-inventory 53 green. QA has closed P8B-27, 28, 29 and 33 on `941875038`.

**Fifth build**, P8B-34 again (its second part): a delivery that went to another supplier still named the order of the old one, in petty cash and goods and on Deliveries. It fills none of them any more (O-29), so it names none. Hub tests 616, browser files 14 and 15 green.

**Sixth build**, P8B-36 (A, words): the order's page said the day of a delivery twice ("Sunday 31 Jan, 31 Jan, 12:07 PM"); the second date stands only when it was written on another day.

QA has closed P8B-01 to P8B-36.

**Seventh build**, P8B-37 (A, O-21): on the order's page an item that came and was not ordered stood as "Not in the order 20 pieces". It has its name: "Lemons 20 pieces, not in the order", a bad one too. `purchase-order` deliveries have a new optional field `name`.

In the same build, P8B-38 (A, O-23): a double tap on an order in "Which order is this?" also picked the order that lay under the sheet. After the answer the page takes no tap for 0.7 seconds; a browser test taps the second order at once.

And P8B-39 (A, O-24): an item that lacks at most 2 % has arrived, but the form of a second delivery for the same order asked for it again and stopped Save until "Did not come". It is no row of the form any more; if some of it does come, it is added like any other item.

P8B-37, 38 and 39 were found in QA's full round on `941a015b1` (three days, money, stock, sheets, drawer and owner app as on paper; no blocker, no major; left out: scenario 5 with 25 items). They come in one build. Checks: typecheck, lint, 1,953 related tests, browser files 14, 15 and 08-inventory 53 green.

**FOR THE LEAD, noted by QA, not logged as bugs, nothing built:** (1) "Which order is this?" and the correction form take one order only, when a delivery holds the goods of two; the Receive form can pick both. (2) Order goods (8A): an item added with "+ Add an item" is not shown on that page, "Nothing to order" stays on top; it stands only on "See the orders".

QA has closed P8B-01 to P8B-39 (the three on `b560ad365`), then the demo data was reset for the last full round.

**Eighth build**, P8B-40 (A, ruling of the lead in 14 P-16): "Reduce the bill, goods sent back" on a typed bill told to take goods out of the stock that perhaps never came in. After a typed bill the note asks now: "Did these goods come into your stock?"; deliveries and opening bills keep their text. Checks: typecheck, lint, suppliers and i18n tests 205, browser file 14 green. By the lead's word QA looks at it once in Urdu on the phone and finishes the round it is in.

QA has closed P8B-40 on `50c94e07b`.

**Ninth build**, two minor bugs of the last round, both A:
- P8B-42 (O-31): after the question "already paid", a join that was refused because somebody else had joined it jumped to the top of the page, and the reason stood unseen at its end. Closing a dialog gave the focus back and the browser scrolled to it. Now it gives the focus back without scrolling. **This is the dialog every staff page shares** (`features/alerts/ui.tsx`), one line; no other behaviour of it changes.
- P8B-41 (O-24, looks only): on the tablet a short reason ("It came", "Not needed any more") beside a long item name stays on one line and the name breaks. It was first meant for the common round; it went along because this build was needed anyway.

Checks: 3,488 tests of every file that uses the dialog, 54 browser tests (`15-`, `08-inventory`, `14-`), typecheck and lint green. Both tests failed without the fix.

QA has closed both on `469c1970b`.

**Tenth build**, P8B-43 (**MAJOR**, O-6; in 8A's page, so it is on `main` too): an amount written under "Look and write" went on counting for the rest of the day, also after goods came or the item was counted. 3 kg written, 40 kg came, and the page still said "order 57 kg". Now a delivery, a transfer in, waste or a count of that item after the writing puts the written amount away, with what was typed by hand to order of it: a new count stands by itself, else the box is empty and the person looks once more. Each item of the read `order-needs` says when it last changed (`changed_seq`, one more fixed statement, by the index). No event, command, migration or stored field is new.
- **For the lead:** O-6 does not say how long a written amount holds. QA offered two answers: add the 40 kg to the 3 kg, or put the 3 kg away. I built the second: what was used since the writing is not known, and it is never a wrong number. Please add it to O-6, or say if you want the first. **Lead: the second is right; it is in 15 v0.3 O-6 now, no code to change.**

Checks: 1,958 related tests, 43 browser tests (`15-`, `08-inventory`), typecheck and lint green. The page's test failed without the fix.

QA has closed P8B-43. **The FULL round on `a6a225a71` is through: no blocker, no major, four minor bugs.**

**Eleventh build**, those four in one, all A; money and stock were right in each:

| Bug | Row | What it was |
|---|---|---|
| P8B-44 | O-26 | a delivery with bad goods whose answer was lost: the card said 6 kg and the hub's figure 5 kg. The line of the entry now says "5 kg (1 kg bad, sent back)" |
| P8B-45 | O-21, O-24 | two picked orders, one lacking at most 2 %: the new goods first filled those 200 g, so the other order stayed open though all of it came. A line that has arrived takes nothing while another picked order waits; `fillOrders` is one rule for the form and the hub. Fills already written stay as they are in their events |
| P8B-46 | O-25 | an item switched off while the receive form was open or kept: its row was asked for but had no box, so the form could not be saved. The row goes, the others are saved; a weight that stood in it is named as not saved (one new sentence, `po.recv.off_typed`, EN and UR) |
| P8B-47 | O-22 | an order's page left open while somebody closes the rest: the yellow box named all that was ordered, now only what did not come |

- **For the lead:** O-21 says "oldest due first, each up to its rest". P8B-45 adds: a line that has arrived by O-24 only takes goods when no other picked line of the item waits. Please add it to O-21, or say if you want it otherwise. The new Urdu sentence of P8B-46 needs your look. **Lead: both are right. The rule is in 15 v0.3 O-21 now; the sentence stays as it is. No code to change.**

Checks: 1,862 related tests (and all of `packages/domain`), 54 browser tests (`15-`, `08-inventory`, `14-`), typecheck and lint green. The tests of 45, 46 and 47 failed without the fix.

QA has closed all four on `70ff9302c` and has seen there the 25 items and the main path in a normal tab.

**Twelfth build**, P8B-48 (A, O-26, looks only; made by the fix of P8B-44): in the Urdu card "Not confirmed yet" the bad weight stood before the item's name. "(1 kg bad, sent back)" now stands after the item in the line's own direction; the card and the "Saved" line are the only places that change. Checks: 428 tests of the pages, 43 browser tests (`15-`, `08-inventory`), typecheck and lint green.

**QA CLEAN, 2026-12-30, on `b9141d691`.** P8B-01 to P8B-48 are closed, no decision is open. What was seen on which build:

| Build | Seen by QA |
|---|---|
| `a6a225a71` | the FULL round |
| `70ff9302c` | P8B-44 to 47; scenarios 1, 2, 4, 5, 7, 9, 10, 11, 14, 16 (papers C, E and K, with 25 items); the main path in a normal tab |
| `b9141d691` | P8B-48 |

The FULL round was not repeated after `a6a225a71`. What changed since then is the code of P8B-44 to 48 only, each with its own tests; the biggest of them is `fillOrders` (P8B-45: which picked order the goods go to), which form and hub share. No CI has run on the lane: the full CI runs at the merge PR.

**After QA, from the CI of PR #756** (kiosk 4/6, `05-desk-qa6-phone`): an old fault of My shift, not of 8B. The small lines under a way of paying, who took it and an advance were 13 px, now 14 px (`pulse-05-additions.css` only). Failed first with payments in the shift, then green. QA has not looked at it.

Not a bug, noted by QA: when the switched-off item is the only one of an order, the red text after Save ("Check the values and try again") does not say why; the grey line above it does.

## Phase 8A: the kit and the bugs (written by the fixer)

**KIT READY, 2026-12-29 22:05 PKT.** Commit in the kit: `9b1bd7d19` (the code of `733d102de`; only this file differs). No CI on the lane, local checks only; CI runs at the merge PR.

- **The update, on QA's own S-8 data, without a reset.** The new cloud first, with the old hubs still running, then the hubs. The older sheets, stock, costs, shifts, day closes and khata read the same before and after. New are only the empty tables of `0054` and `0041`, the new right in the roles, and the approval, which is off.
- **A real hub and cloud together** (not checked before QA): what the owner app sets (limits, safety, count day, suppliers with packs and days, the approval) reaches the hub, and the orders are made by the hub's own commands.
- **The sum.** The fixer's own paper for the seeded day, for all 7 choices of "Buy for how long?": 1066 of 1066 figures the same as the hub's answer. The first run gave 7 differences; all 7 were left out on the paper (a deal's karahi, a papad), not in the app.
- **By taps, one time, Store tablet at phone size and the owner app:** the questions of orders 4 and 7, choose a supplier, copy on plain http, a double tap makes one order, print, the lists, the paper of order 5 in English and Urdu on 80 mm and on 58 mm (there it is always English: that paper takes no picture, as 14 P-42), the item page in both languages. No page error. Not looked at by the fixer: approve and decline, change an order, the branch settings page, a lost answer.
- **Seeded start** after a reset: Wed 20 Jan 2027, 12:45, 14 closed days with sales, nine orders. "Seeded data" on the kit page has the sums.

**First fixes, commit `c0fc30c9d`** (local checks: typecheck; lint; the tests of purchase, suppliers and inventory in hub and client, all of domain and events, the words: 2,221; browser `15-purchase-orders`). P8A-01 to P8A-14 are fixed and wait for QA's second look; each had a failing test first.

| Bug | Class | What it was |
|---|---|---|
| P8A-01 MAJOR | A | what a dish with a gap in its recipe needs is "about", and asked for when never counted (O-6); `order-needs` says `need_about` per item |
| P8A-02 MAJOR | A | a number of plates that cannot be read is named and refused, never 0 (O-4) |
| P8A-04 MAJOR | A | each Urdu line for WhatsApp is held right to left, amount and unit together (O-17) |
| P8A-03, 05 to 14 MINOR | A | the day beside a time; the language of each card; the list's row; the chosen order in view; what has no rate; the last rate; the way back; "on the way" adds up; who wrote, who told, what changed |

QA closed P8A-02, 03 and 05 to 14 on `a77e45d79`; 01 and 04 were opened again (once each).

**Second fixes, commit `47605d4aa`** (local checks: typecheck; lint; 1,373 client tests of purchase, suppliers, inventory, owner app and words; browser `15-purchase-orders`). They wait for QA's second look; each had a failing test first.

| Bug | Class | What it was |
|---|---|---|
| P8A-01 MAJOR, again | A | 0 written where the need is not known: "Order ?", not "Enough" (O-6) |
| P8A-04, again, now MINOR | A | the paper on the screen in Urdu: name, money and time each keep to themselves (O-17) |
| P8A-15, 16 MINOR | A | owner app's item: the page goes to where a refused save is said; "Load again" at the limits reads the whole item, unless something else is typed there |
| P8A-17 MINOR | A | Urdu units on the order pages, the unit once between two limits, the Urdu stop |
| P8A-18 MINOR | A | without `order-stock` no order button is shown (O-36) |
| P8A-19 MINOR | A | "Change the order" can be sent only when something changed; one that still waits may be sent as it is (O-10, O-11) |

For the lead: one older test was changed, not loosened. "None written = nothing needed" (`model.test.ts`) took an emptied box for 0, against O-4; it now writes 0, and the emptied box has its own test. Who declined an order (asked in P8A-14) is not on the page: O-10 has no field for it, the audit log has it.

QA closed P8A-01, 04 and 15 to 19 on `ef6faa02b` / `4a8cb0e0d`. **P8A-20 MINOR, no change:** the close says 11 items not counted where the count page says 2 of 14, after an item was made "Every day" during the day. That is E4-2 of 08 v1.4.9, accepted as P4-01.

**Third fixes, commit `44a1f9c66`** (local checks: typecheck; lint; 519 client tests; browser `15-purchase-orders`), waiting for QA's second look; each had a failing test first.

| Bug | Class | What it was |
|---|---|---|
| P8A-22 MAJOR | A | an order changed by somebody else while it was open: after the refusal, "Change the order" and the approver's page say who, when and what; what was typed stays; an order with a closed line says it cannot be changed any more (O-11) |
| P8A-21 MINOR | A | the line "Order 23: comes today" opens order 23 (O-12) |
| P8A-23 MINOR | A | a last day picked before the day moved on: the page opens with the day it proposes (O-4) |

QA closed P8A-20 to 23 on `cbadd4622`. **P8A-24 MINOR**, fixed in `2baab2f8d` (failing test first): an item put away in the owner app is named when an order with it is sent, with the way on, never the code (O-9, O-11).

**P8A-25 MINOR**, fixed in `97b5a8057` (failing test first): the red line "above the limit" goes when the amount, the rate or the day is changed (O-10, O-11).

**P8A-26 MINOR**, fixed in `f4b265738` (failing test first; 521 client tests; browser `15-purchase-orders` and `08-inventory*`): the units of the count rows are Urdu, as in picture 54.

QA closed P8A-24 to 26 on `905b4d5fa` / `8c9e43dc0`. **Fixed in `330a69e5e`** (failing tests first; 524 client tests; browser `15-purchase-orders`), waiting for QA's second look:

- **P8A-27 MAJOR:** after "It came" the next order moved under the finger, and a second tap finished it too. Now the buttons of the lines at the top, and of an opened order, are off for one second after the lines moved or a window over them was saved (O-12, O-13).
- **P8A-28 MINOR:** the red line at "See the orders" says what is in the way now, and goes with it (O-12).

QA closed P8A-27 and 28 on `951b3c3b3`. **P8A-29 MINOR**, fixed in `fabd7f023` (failing test first): while the answer to a change is unknown, its amounts and rates are held like the day, because "Try again" sends the same (O-11, O-16).

QA closed P8A-29 on `000a54f65`. P8A-30 MINOR (plates that were changed are still called "like last Sunday", O-4) is fixed here with a failing test first; it goes in with the next build, after QA's round (08e-loop §3.2).

QA's full round on `000a54f65` was clean; P8A-30 went in with `ac260cf38`. In the full round on that build QA found **P8A-31 MAJOR**, an old fault of 8A: with a last day picked yesterday, "Order goods" opened with that day and jumped to tomorrow at the first tap, so numbers typed for a week counted for one day. Fixed in `2f4316438` (failing test first): what was begun on another day is put away before anything of it is shown, and the page opens with the day it proposes (O-4). An order that waits for an answer still stays. QA goes on with its full round on the new build.

QA's round on `9cb8080e1` is through: P8A-30 and P8A-31 CLOSED, no new blocker or major, three minor bugs, put in together (each with a failing test first): **P8A-32** an order with no answer goes through the night alone, nothing else typed yesterday counts today (`a285beea0`); **P8A-33** a weekly item counted today for the first time is not called "Never counted." (`4cc8e69d6`); **P8A-34** an order that cannot be changed any more offers no "+ Add an item" and no boxes (`da5005b78`). Local: typecheck, lint, 529 client tests, browser files 15 (4) and 08-inventory (30) green. QA's last full round is on the build with these three. No decision open.

**QA CLEAN, 2026-12-30 02:50 PKT, on `c8fb3c5a6`.** The last full round was done on this build with no new bug. Four checks QA had first left out on it (one item over two suppliers, a new supplier from the sheet, "Never allow", the item page in the owner app) were then done on it too: right. P8A-01 to P8A-34 are all CLOSED. D-12 is answered and built; no decision is open. Not done: a real 58 mm printer. CI has not run on this lane since the phase began: it runs at the merge PR.

**Phase 8B is prepared beside it** (first on `d71bee90c`, now on `08f5342cd`, which has all of 8A; the 54 numbers agree there too; detached, own ports and data; nothing pushed to its branch):

- The update rehearsed on 8A's data with an open day: sheets, Live stock, balances, open bill, shift, drawer, X, petty cash and every order are the same before and after; the only differences are 8B's new fields (0, none or empty) and `receive_prefilled` = off. Cloud before hub works too. The Z of closed days was compared as stored rows.
- The data of its STEP 1 is built by a script that can run again. Ten deliveries and five joins were worked out on paper and then sent as commands: 54 of 54 numbers agree (stock, balance, rest, day, drawer).
- The kit shows "next phase": the seeded data and the empty checklist (27 scenarios).
- An order holds 20 items at most (O-9), so the "order of 25 items" of the prompt is two orders of one supplier, 20 + 5.

**FOR THE LEAD, 8B:** (item 1 is fixed by the lead on the 8B branch, `92b4e5495`, and seen on the screen; nothing open)

1. **Receive tells the ordered weight of items that have no row (O-18a).** A delivery holds 20 items. Pick two orders of one supplier with 25 items: 20 empty rows stand there, and before anything is written the line below says "White chickpeas 10 kg, Daal mash 5 kg, White vinegar 5 L, Soy sauce 2 L, Tomato ketchup 10 L left, comes tomorrow." So the ordered weight is shown before the weight is written, and goods that may lie at the door are said to come tomorrow (and Save moves them there). `withOrders` cuts at 20 (`order-goods.ts`), `leftOf` counts what has no row as not come. "20 items at most in one entry. Save, then start another one." does stand below it. Seen on the screen, tablet 1280x800, English.

**Later (no bug of 8A, noted by QA):** with the hub off, the order pages say "maybe not saved, check the connection" though nothing was being saved, and the tabs show (0).

**Later (lead, a question):** today's entries, Receive, Close and the sheets still show kg, g and L in Urdu, as their approved pictures do (3, 12 to 18). Picture 54 is newer and has them in Urdu. One rule for all pages is the owner's or the lead's word; it is a change of four words in `ur.ts` and `unitLabel`.

**D-12, ANSWERED by the owner 2026-12-29, in the lead's chat:** "bata kar poochein. Dikhaye "20 kg parson aa raha hai, kal ke liye nahi gina". Khud na ghataye, manager chahe to order kam kar de." So: it is said beside the item, the sum does not change, no question that needs an answer; whoever orders lowers the amount by hand. The rule is in **O-7** of spec 15. Built in `a6340e3a1` (tablet only, failing test first; 514 client tests and browser `15-purchase-orders`); QA tests it. Two readings for the lead: the rest of the open day is no day of its own, so today's rest and tomorrow say "not counted for tomorrow"; on an item's own page the line stands also when it is enough, because there it replaces "Comes after you need it". The next decision is D-13. Not on a real 58 mm printer.


## Phase S-8: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY, pictures approved | done 2026-12-29 | `docs/specs/16_Stock_Shortage_Spec_v0.2.md` K-1 to K-10; `docs/design/08e/phase-s8/` |
| 2 | Built with TDD | done | K-T1 to K-T8: domain `owner-view/shortage`, hub `owner-view/shortage`, cloud `stock-shortage`, client `StockShortage` |
| 3 | Local checks (no CI on a lane push) | done, with all of 7B in it | typecheck; lint of the changed files; hub 633; domain and events 1,571; client 1,319; cloud 1,256; the built page and the home row drawn in three sizes and both languages and looked at |
| 4 | Chrome QA clean | done 2026-12-29 on `0f947b938` | 4 bugs found and closed (2 MAJOR, 2 MINOR); PS8-02 is old and under "Later" |
| 5 | Lead review | done 2026-12-29 | every push since `e409db7a4` read against K-1 to K-10; only the page, its words and its tests changed; no test loosened; the new words are in the spec (K-4, K-5c) |
| 6 | Merged to `main` | done 2026-12-29 21:20 PKT | PR #753, merge commit `236de02f0`, all checks green |

No new migration, no new event. The cloud goes out before the hubs: an older cloud refuses a day that carries the shortage. Not checked before QA: a real hub and cloud together.

## Phase S-8: the kit and the bugs (written by the fixer)

**KIT READY for Phase S-8, 2026-12-29, commit `af93e934f`** (the code of `e409db7a4`). QA's read-only folder stands on the same commit.

| What | Result |
|---|---|
| The update on Phase 7B's data, no reset, cloud first, then the hub | sheets, stock, costs, shifts, Z, khata, the staff tablets' reads: all the same; in the owner's day documents only the key `shortage` was added |
| A real hub and cloud together (not checked before) | the cloud took every day; the two days with a sheet came first, then the days without one, one a minute: 6 days in 5 minutes |
| New days, by real counts and sales | the fixer's own paper against the sheet and the owner app: 91 of 91, to the paisa |
| A sheet closed late (4 Jan) | on the phone after 35 s, 99 of 99 |
| By taps, three sizes, English | 17 of 17; no page error. Urdu is for QA |
| Phase 7B's khata on this code | 381 of 381 |

For the lead, two things of the kit, no bugs:
- "Count daily" is a mark of the item, the same for every branch, so "a branch without items to count every day" (K-5b) can only be a restaurant where nothing is marked. The kit has a second restaurant for it.
- After a start of the hub, the branch reads "not closed when the branch last reported" for up to a minute, until its first report (07's rule).

| Bug | Class | Severity | State | What |
|---|---|---|---|---|
| PS8-01 | A | MAJOR | CLOSED `2019d603b` | An open page and an open home stayed "not closed" after a sheet was closed late: both read once. They read again every minute while seen (K-6, K-8). 22 tests of the page, 838 of the owner app; on the real cloud both changed by themselves after 60 s |
| PS8-02 | A, old | MINOR | open, for "Later" | After a session that ended by itself and a new sign in as the same person, the branches show "…E9Q6" until a reload (the names are read again only when the person changes, `App.tsx` `WithBranchNames`). In the app since before Phase 3 |
| PS8-03 | A | MINOR | CLOSED `2e903ffdb` | Where nothing is counted every day the page did not say where to set it (K-5b). It names the switch and links to Stock items |
| PS8-04 | A | MAJOR | CLOSED `2e903ffdb` | "There was no count the night before" on a day whose night before was fully counted, only its sheet not closed: it accused the staff of something untrue. Now "The sheet before this one was not closed, so there was no opening count." Picture 65's words of the first sheet stay for a branch's very first day; with older days before it "First sheet: there was no opening count." Two more reasons were untrue in the same way (`opening_incomplete`, `cooked_excluded`) and say what the tablet's sheet says |
| PS8-05 | A | MINOR | CLOSED `0f947b938` | In Urdu 1 piece, and amounts under 100 g or ml, had the unit in English |

**Tested commit in the kit:** `0f947b938`. **QA CLEAN** on it.

**Checks of the fixes:** each with a failing test first; typecheck; lint; the owner app's and the words' tests 938 of 938; every fix looked at in the kit. The fixes touch only the page, its words and its tests (`apps/client`): no hub, cloud, event or migration.

**For the lead's eye:** the words of the reasons changed from the built ones (PS8-04), and three sentences are new (`ss.first_sheet_later`, `ss.sheet_before`, `ss.set_up`). Picture 65's sentence of the first sheet stays only where no older day stands on the page.
 **Open decisions:** none. The next one is D-12.

## Phase 7B: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY, picture approved | done 2026-12-28 | `docs/specs/14_Suppliers_Khata_Spec_v0.3.md` P-35 to P-38; `docs/design/08e/phase-7/47-settle-*` |
| 2 | Built with TDD | done | hub, domain, events, cloud and client `suppliers` tests; an "Agreed up to" of long ago stands with its year, like every day of the khata (P7-22) |
| 3 | Local checks (no CI on a lane push) | done on `cb88b54ce` | typecheck; lint of the changed files; hub `suppliers`, `alerts`, `inventory`, domain and events 1,551; client 2,116; cloud 106; browser `14-khata` and `08-inventory` a to d 41 of 41 (tablet landscape) |
| 4 | Chrome QA clean | done 2026-12-29 on `dad1d80fd` | P7B-01 to P7B-09 all CLOSED (1 MAJOR, there since 7A; 8 MINOR), D-11 answered and built (P-39); the last full round on `e32e8a907`, then the last two bugs and the flows next to them on `dad1d80fd` |
| 5 | Lead review | done 2026-12-29 | every push since `5e35e8b21` read against P-35 to P-42; no test loosened, no event, table or migration changed by the fixes |
| 6 | Merged to `main` | done 2026-12-29 18:21 PKT | PR #752, merge commit `726dc2d2a`, all checks green |

No new migration. The cloud goes out before the hubs: a cloud of 7A refuses an "agreed" line. Not checked before QA: print on real paper; the owner app against a real hub and cloud together.

## Phase 7B: the kit and the bugs (written by the fixer)

- **KIT READY, 2026-12-29, tested commit `5e35e8b21`** (the code of `cb88b54ce`; after it only this file changed). QA's folder is on the same commit. New bugs are P7B-01, …, new decisions start at D-11.
- **The update on 7A's data** (`239f35c78` to `5e35e8b21`, the cloud first, then the hubs; no migration), on the data QA had left. Compared before and after: each of the 18 suppliers' pages on the tablet and in the owner app (every row, balance, open bill, advance), all 169 lines and 88 bills, 6 shifts, the petty cash, 5 closed Z, stock, cost, sheets and settings: all the same. New are only the fields "agreed" (empty for everyone) and "added after" (no for every row). Nobody was agreed by himself.
- Then one balance was agreed on that data: Rs 1 off was refused, the right one was written, the balance did not move, and the line reached the owner app.
- **The data:** 23 suppliers in Gulberg, five of them new: four months of lines and nothing agreed; one who says Rs 2,200 more, one Rs 5,000 less; two agreed up to 18 Dec, one of them with a bill of an earlier day written since. An advance, exactly 0, a payment that waits and an inactive one with a debt were there. "Seeded data" has what each says and the balance of each of the last 15 days, by the fixer's own adding: 373 of 373 the same on the tablet (rows, heads and open bills in the owner app too).
- The fixer's own round by taps, 15 of 15: both differences put right from "Settle up" and agreed, no counter among the payments there, the advance, exactly 0.

- **QA's first round on `5e35e8b21`, 2026-12-29:** scenarios 1 to 19 and twelve of its own; every figure agrees with QA's paper, shift difference 0, the day report right. No blocker, no major.
- **First push of fixes, 2026-12-29** (class A, all MINOR):
  - P7B-01 A second tap on a form's Save agreed the days, because "Agreed up to" stood where Save had been. Coming back from a form the button now rests for 1.5 s and shows it; "The stock has not changed" stays after the days are agreed (P-36).
  - P7B-03 After a lost answer the fresh page brought the agreed line and took the button away. The page now stands as it was sent until the answer is here, and the next tap sends the same entry (P-28).
  - P7B-04 "Owner or bank paid" starts with the difference when they say less, and with nothing when they say more (it was the whole debt); a bill without an amount up to that day is said; "Agreed up to today already"; the agreed line and its undo show the agreed amount, not Rs 0; Urdu as in picture 47 when something came after. For the lead: the spec has no row for the preset amount; the difference follows from P-36.
  - Checks: typecheck, lint, related tests 5,053 passed, 0 failed, the khata's 11 browser tests.
- Class C: P7B-02, the kit could not lose the answer of "Settle up"; it can now. CLOSED.
- **QA's last full round on `832717339`, 2026-12-29:** P7B-01, 03 and 04 CLOSED, no blocker, no major, every figure right. Two new, MINOR:
- **Second push of fixes, 2026-12-29:**
  - P7B-05 An entry written between two days (one closed, the next not started) said, once the next day had started, that it was written on that later day. The tablet and the push now say the day of its clock time; the block of the day report (P-46) is as before. It was there in 7A too.
  - P7B-06 The Urdu paper said "advance" in English beside each row; the line is Urdu now, and was looked at as the printer draws it.
  - Checks: typecheck, lint, all related tests (hub, client, domain, cloud), the khata's 11 browser tests; the boot budget test failed once beside another run (5.01 s of 5) and passed alone.
- **QA on `d296fca20`, 2026-12-29:** P7B-05 and P7B-06 CLOSED. One new, MAJOR, there since 7A:
- **Third push of fixes, 2026-12-29:**
  - P7B-07 The English paper left out everything typed in Urdu, so a supplier with an Urdu name got a paper without a name. On 80 mm such a paper is now drawn as a picture, as the Urdu one, with those words as typed, on a line of their own; an all-English paper is text as before. The 58 mm paper takes no picture: it says "(Urdu)" where words are left out (**for the lead:** P-42 has no row for this; say if other words are wanted).
  - Checks: typecheck, lint, all related tests (hub, client, domain, cloud), the khata's 11 browser tests.
- **QA on `a1a31078d`, 2026-12-29:** P7B-07 CLOSED; no bug of 7B is open.
- **Fourth push, 2026-12-29: D-11 is built (P-39).** The agreed line and its undo name the amount that was agreed, in both languages, on the tablet, in the owner app, on paper and in the copied text, where the line ends with it. The undo has the amount from the agreed line itself, so lines written before this say it too; no event, table or migration changed. Where the line is too long for the paper, the amount stands on a line of its own. The undo form says the amount and the day once.
  - Checks: typecheck, lint, all related tests (hub, client, domain, cloud: 13,922), the khata's 11 browser tests. `boot-budget.int.test.ts` missed its 5 s by 0.1 s with another run beside it (the second time today, no supplier code in it) and passed alone; **for the lead:** it is a timing assert in the normal gate.
- **P7B-08 (MINOR, QA on `e32e8a907`), one word needed before READY FOR MERGE:** on paper a line "0 ... Rs 12,700" stands under "Agreed up to 28 Dec: Rs 12,200". Option 1 of D-11, as it stood on the kit's Decisions page when the owner said "Ok", reads: "The agreed amount: 'Agreed up to 28 Dec: Rs 12,200', **no 0**, on the screen, **the paper** and in WhatsApp". P-39 says "the columns beside it stay as they are", and it is built so. Which one counts? **(a)** the 0 goes, the balance after it stays (the screen shows it so: both debt columns empty, the balance there), and P-39 says so; **(b)** the paper stays as built. The fixer's advice is (a). Nothing is changed for it until the row says so. **Lead, 2026-12-29: (a).** P-39 says so now.
- **QA's last full round on `e32e8a907`, 2026-12-29:** D-11's amount is right everywhere. Two new, MINOR: P7B-08 and P7B-09.
- **Fifth push, 2026-12-29:**
  - P7B-08 Built as decided: on paper no 0 beside the agreed line or its undo, the balance after it stays; both languages, 80 and 58 mm.
  - P7B-09 After a lost answer to "Agreed up to", when a fresh read had brought the line already, the second tap left the statement on "Loading…". The entry was written once and right. The page now reads the days of now, and says "We owe Rs … now" at once.
  - Checks: typecheck, lint, the khata's 11 browser tests, all related tests (hub, client, domain, cloud), then those of P7B-09's files. One old inventory test (`Entry.test.tsx`, S1b-7) went over its 5 s twice beside other work and passed twice alone; nothing of it changed here.
- **QA CLEAN, 2026-12-29, tested commit `dad1d80fd`:** P7B-08 and P7B-09 CLOSED. Nothing open, no decision open. The kit agrees with the fixer's own paper (381 of 381). Not seen: a real 58 mm printer.
- **D-11, ANSWERED by the owner 2026-12-29, in the lead's chat:** "Ok", to the recommended option 1: the agreed line says the amount, "Agreed up to 28 Dec: Rs 12,200", for the paper and the WhatsApp text that go to the supplier; the same line stands on the screens, so the rows stay the same (P-42). The rule is in **P-39** of spec 14, the test in T-17. **The fixer builds it**, then QA re-tests it and does its last full round. The "(Urdu)" of the 58 mm paper is right as built (P-42), and the amount that "Owner or bank paid" starts with is written down (P-36).
- **Later (no bug of 7B):** in the Activity log an entry made between two days is in neither of them when one business day is picked, only in a range of days; a typed minus sign is dropped without a word in every amount box (-500 becomes 500).

## Phase 7A: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY, pictures approved | done 2026-12-28 | `docs/specs/14_Suppliers_Khata_Spec_v0.3.md`; `docs/design/08e/phase-7/` (35 to 47) |
| 2 | Built with TDD | done; two fresh reviewers (hub and cloud; screens and owner app), every point fixed with a test, except: a bill moved in from another supplier and the change of the day while a form is open, fixed without a test of their own | hub, cloud, domain, events and client `suppliers` tests |
| 3 | Local checks (no CI on a lane push, owner 2026-12-28) | typecheck and lint clean; hub `suppliers`, `billing`, `audit`, `inventory`, `owner-view`, `alerts`, `config`, `db`; domain; events; cloud `suppliers`, `owner-view`; the related client folders; browser files `14-khata`, `08-inventory` a to d (tablet landscape), `05-golden-day` | the full set runs on the merge PRs |
| 4 | Chrome QA clean | done 2026-12-29 on `239f35c78` | P7-01 to P7-32 all CLOSED (4 MAJOR, 28 MINOR), D-10 answered and built (P-47); the last full round on `f9a078a9a`, then the last three bugs and the flows next to them on `239f35c78` |
| 5 | Lead review | done 2026-12-29 | the fixer's four pushes read against spec 14: no test removed, skipped or loosened; a ticked bill keeps what was open on it when it was paid, and what is open less the advance is the balance (random histories); no point open |
| 6 | Merged to `main` | done 2026-12-29 | PR #751, `2c2e96693`, every check green |

Not checked before QA: print on real paper, `test:perf` (pilot PC only), the owner app against a real hub and cloud together. One change against picture 41: one's own payments of the shift stand under "Paid", so that the guests' bills stay in sight.

## Phase 7A: the kit and the bugs (written by the fixer)

- **KIT READY, 2026-12-29, tested commit `ae07264d2`.** New bugs are P7-01, …, new decisions start at D-10.
- **The update on Phase 6's data** (`b3e53ece2` to `ae07264d2`, the cloud first with migration 0040, then the hubs with 0053). Before it the old hub got petty cash in and out, one petty cash request that waited, and two deliveries with a typed name. Compared to the last digit, before and after: every sheet and day, Live stock, today's cost, moves and counts, prices, recipes and settings, 6 shifts, the petty cash, 5 closed Z, the X, the open drawer (Rs 47,650) and every cloud day document: all the same. Nobody owed anything. New: empty supplier tables, two empty columns in petty cash, `manage-suppliers` in the cloud's roles.
- After the update the waiting request was approved (the drawer moved by its amount), and the amount written to an old delivery made no line on anybody's page.
- **A new hub with the old cloud for four minutes:** a new supplier, a delivery and a payment made in that time all reached the owner app after the cloud's update, each once. While the cloud was old, it stored no day document either (its last one stayed the one from before): the order "cloud first" matters.
- **The data:** 18 suppliers in Gulberg and 2 in Johar Town, every kind of `08e-prompt-fixer.md` step 1; the first two days run on the hub of Phase 6 and are then updated, as in a real branch. My own paper, written by hand, against the tablet and the owner app: 182 of 182 the same (each row, balance, open bill, late or not, advance). The drawer holds Rs 60,000.
- **Paper:** the kit has a report printer whose paper stands as a picture on a page; the statement in English and Urdu and three day reports came out, and the day reports agree with my sums.
- **For the lead, a step for the release, no bug of the screens:** in the order "cloud, then hub" the old hub reads the new roles once, skips `manage-suppliers` as an unknown right and keeps the version number, so after its own update it still does not have it (seen on the kit; 01b §5.1c says the same of `hand-over-unpaid`). The Suppliers screen gives the right to everyone who signs in there, so the work goes on. But a "Never allow: Manage suppliers" set between the two updates would be lost in the same way, until the next change of a person or role. For the runbook: after the hub's update save any change under People, and set "Never allow" only after it.
- **From QA at the end of Phase 6, for the lead, no bug of Phase 6:** when the owner answers a price a minute for some minutes, "Branches and settings" says "The hub checks in but hasn't taken the latest changes. Call support if this stays.", though the hub took every one (01b).
- **First push of fixes, 2026-12-29** (QA's findings on `ae07264d2`, all class A):
  - P7-01 An opened line names its delivery (goods, what it was and is now), and an undone one who undid it, when and why, with a button both ways (P-6, P-41, picture 37). MINOR.
  - P7-02 A delivery already paid from petty cash shows its amount, also on the paper, and says so while the amount is to follow; "Open the delivery" shows that delivery, an older one too (P-7b, P-19, P-41). MINOR.
  - P7-03 A supplier's payment that waits is named with supplier, amount and the asker's note on the card, in the pop-up and on the desk, not only "Petty cash" (P-24). MINOR.
  - P7-04 Approving a payment that no longer fits says why, and only Reject stays (P-24). MAJOR.
  - P7-05 Ticked bills are paid as the form shows them (P-11, KR-19). MAJOR.
  - P7-06 "Asked for approval … Nothing is paid before it" goes once the payment is answered (P-24). MINOR.
  - Not from QA: `session-device`, `session-directory` and `approve-pairing-request-v2` (hub) did not know the Suppliers screen (P-43, R-1) and would have stopped the merge PR's gate; they do now, nothing loosened. The cloud's list orders two suppliers of one name the same way on every database.
  - Local checks: typecheck, lint, all related tests, 74 browser tests (`14-khata`, `08-inventory*`, `05-golden-day`, `05-manager-qa*`, desk files), tablet landscape.
- **Second push of fixes, 2026-12-29** (QA's findings on `ae07264d2`, all class A; the kit gets both pushes in one reset):
  - P7-07 A name that is there already, also one not used now, offers the way to that supplier; a number alone is no name (P-3). MINOR.
  - P7-08 "Deliveries without a supplier" says what came and when; only a payment or an advance says which bills it paid (P-14, P-17). MINOR.
  - P7-09 Lowering a delivery with goods already sent back asks first, with the amount, in both ways to do it (P-16). MAJOR.
  - P7-10 A delivery moved to another supplier says where it is now; the answer names whose balance it says (P-10). MINOR.
  - P7-11 A lowered or undone delivery carries the reason written in the inventory, on the tablet and in the owner app (P-33). MAJOR.
  - P7-12 A supplier not used now and with nothing open stays in the list, last (P-3). MINOR.
  - P7-13, P7-14 The owner app's "as of" is in the page's language; the tick and its words stand apart (P-31). MINOR.
  - P7-15 A payment that the drawer refuses says why: no shift, or the drawer is with somebody, by name. MINOR.
  - P7-16, P7-18 My shift and the shift report scroll when they are longer than the screen (05 §6.25). MINOR.
  - P7-17 A delivery an advance has paid says so and sends nobody to the Cash desk; `ReceiveGoods` answers with `open_minor`, optional (P-11, P-19). MINOR.
  - P7-20 What the Cash desk paid is said above the list (P-21). MINOR.
  - P7-21 The owner app's three suppliers' pages read again when the internet is back. MINOR.
  - P7-22 A day 11 months or more away stands with its year, on the screen, in the copied text and on paper (P-39 – P-42); a nearer one is written as in the pictures. The question about an old date is D-10, below. MINOR.
  - P7-23 On a phone Counter, Owner and Bank stand inside their buttons (picture 39). MINOR.
  - P7-24 The owner app on a phone: "Late" and "Not used now" on lines of their own (picture 45). MINOR.
  - P7-25 "Today so far" in Urdu: no letter of the suppliers' rows touches a line or the next words (picture 42). MINOR.
  - P7-26 On a phone the Cash desk's column scrolls, so the suppliers to pay can be reached and paid (P-21, picture 41). MINOR.
  - P7-27 No shift open: the refusal is in the page's language and about money given out (same cause as P7-15). MINOR.
- **Tested by QA on `75dd29480`, 2026-12-29** (both pushes and P-47): **P7-01 to P7-27 all CLOSED**, none reopened, D-10 among them. No decision open. Two new, both class A, MINOR:
- **Tested by QA on `f9a078a9a`, 2026-12-29:** P7-28 and P7-29 CLOSED; the last full round (scenarios 1 to 30 and QA's own) is finished: every figure agrees with QA's paper, the day closed. No decision open. Three new, all class A, MINOR:
- **Under test since 2026-12-29: `239f35c78`** (the fourth push); the kit's data was reset and agrees with the fixer's own paper (182 of 182). QA closed P7-30, P7-31 and P7-32 on it: **QA CLEAN**. Nothing open, no decision open.
- **Fourth push of fixes, 2026-12-29:**
  - P7-30 The reason of a delivery that got its supplier, or came from another one, stands on its line and in the owner's list "Debt lowered", also when its amount comes later. It was kept, but shown nowhere. MINOR.
  - P7-31 A counter payment put right after its shift stands in that list with its reason. MINOR.
  - P7-32 Urdu: "1 amount to follow" ran into the late amount above it. A browser test now measures every line of the list, the supplier's page and an opened line at three sizes; it found two more places (the total, a button of two lines), put right too. MINOR.
  - Checks: typecheck and lint; related tests 5,321 passed, 0 failed; the khata's 10 browser tests.
- **Third push of fixes, 2026-12-29:**
  - P7-28 A supplier's payment names the supplier and the amount in the inbox too: the open request, the answered one, and the answer that comes back to who asked; English and Urdu. MINOR. **For the lead:** the row of `GET /queries/alerts-inbox` (01d §6.7) gains the optional `money` that `requests-to-answer` already has, only on a supplier's payment and its `request_result`, only on a signed-in card. Read then, never stored (P-24); no event, no error code, still 2 statements.
  - P7-29 On a phone the buttons of an opened line stand two in a row, the words inside them (picture 37), both languages. MINOR.
  - Checks: typecheck and lint; related tests 12,047 passed and 78 browser tests on P7-28's first half; after its second half (the open request) and P7-29: the alerts' and staff app's 581 tests and the khata's 9 browser tests. `boot-budget.int.test.ts` failed in the big run beside a second test run once more, alone it passed.
- **P7-19, no code change, closed by QA:** the shift report does not say "of which to suppliers"; P-46 names X, Z and "Today so far" only. If the shift report and its slip should say it too, the spec needs a row.
- **The owner app in general, for the lead (seen with P7-21):** I looked at the suppliers' pages only. Other pages of the owner app that read once may stay on the same red line; not checked.
- **P7-05, words for the lead:** P-11 says a pick is "never above what they are open", but not open when. The code took the whole bill, so older money without a pick that was already on it moved on to a bill nobody had ticked. Now a pick pays at most what its bill had open when the payment was written, and keeps that; the other money is still worked out anew, oldest first. No balance changes, only which bill is open. P-11 could say "open at that moment".
- **No bug, a note:** after "next day" in the kit the owner app's Update dialog still counts its dates from the browser's clock, one day behind the kit's day (class C, the kit cannot move Chrome's clock).
- **D-10 (from P7-22), answered by the owner 2026-12-29, built.** Question: "A bill, a payment or an old bill can carry a date many years back by a slip (2006 for 2026). Should the screen ask once before it saves such a date?" The owner's words: "1, ek dafa poochein. Bill ki tareekh ek saal se purani ho to app poori tareekh saal ke sath dikha kar pooche: "29 December 2006, pakka?". Haan pe save ho jaye." The lead wrote the row P-47 (spec 14); it is in this push, on the three forms it names.
- **From the lead, in this push:** the payment's source is "The owner" in English (`role-names.test.ts`, 01b #55, green). Found with P-47's browser check: in Urdu a typed amount stood at the left of its box, now "Rs 22,000" together at the right edge (picture 39).
- **Local checks of this push:** typecheck and lint; related tests 13,863 passed; 77 browser tests, then the khata's file again with P-47 (8 passed) and the client's tests of the last changes (455 passed). One test failed in the two big runs only, `boot-budget.int.test.ts` (1 M events within 5 s: 5.03 s and 5.8 s with a second test run beside it); alone it passed three times of three. The pushes do not touch the boot.
- **Later (lead, 2026-12-29, no bug of Phase 7A):** the Cash desk on a phone: P7-26 makes its list reachable, but the guest's bill beside it has no phone layout and is cut at the side (05).
- No decision waits for the owner.

## Phase 6: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | two review rounds, fixed; READY | `docs/specs/08_Inventory_Costing_Spec_v1.4.9.md` Part D §3.7, §8.8, row E5-21 |
| 1a | Pictures approved by the owner | approved 2026-12-28; the supplier's name is shown, without a phone number | `docs/design/08e/phase-6/` (30 to 34) |
| 2 | Built with TDD | done: tests #82a – #92; a fresh reviewer found 1 MAJOR (the Update dialog could be closed while it saved) and 1 MINOR (a difference of nothing called "dearer"), both fixed with a test | domain `delivery-price.test.ts`; hub `delivery-prices.int.test.ts`, `permissions.int.test.ts`; cloud `delivery-prices.int.test.ts`; client `DeliveryPrices.test.tsx`, `Bills.test.tsx`. Screens compared with pictures 30 to 34 by the lead, English and Urdu, over made-up data. `delivery-prices.perf.test.ts` is written and not run: `test:perf` is for the pilot PC |
| 3 | CI green | done | `d6a379b48`: `gate` run 52305714290, `lane-e2e` run 52305714339. No browser test drives the owner app in CI: QA is the first to see it with a real hub and cloud together |
| 4 | Chrome QA clean | done 2026-12-28 on `b3e53ece2`: all 27 scenarios and its own; 12 findings, 10 fixed, P6-04 and P6-09 answered with no change | QA's report |
| 5 | Lead review | done 2026-12-28; no test removed or loosened | PR #749 |
| 6 | Merged to `main` | done 2026-12-28 | PR #749, then #750 (`a20b27b78`) |

- **CI of PR #750:** `08-inventory-d.spec.ts:141` (tablet 5/5) failed once: Save stayed off for the 10 s a tap waits. The same commit passed that shard in its other run, the re-run was green, and the file passed 12 of 12 rounds here. Cause not proven: Save is off by itself while a read has no answer (S1a-8) and the next poll is 10 s away. If it comes again, find the lost read first. Two more jobs were cut by slow GitHub machines, no test failed in them.

## Phase 6: the kit and the bugs (written by the fixer)

- **KIT READY, 2026-12-28, tested commit `d6a379b48`** (`gate` 52305714290, `lane-e2e` 52305714339 green). New bugs are P6-01, …, new decisions start at D-10.
- **The update on Phase 5's data** (`eeaea7fb9` to `d6a379b48`, the cloud first with migration 0039, then the hub, no migration): every sheet, day, Live stock quantity, today's cost, move and count of the hub, and the recipes, prices and settings of the cloud are the same. New: the setting at 5 % in all three branches, the empty table of Keep my price, and the list of deliveries in the newest day's document only; the documents of the four older days were not sent again. The owner app had 62 items of Phase 5's deliveries when it was read a minute after the update.
- **The data:** every kind of `08e-prompt-fixer.md` step 1. Gulberg 21 cards and 18 lines of dearer and cheaper; Johar Town has its own hub and tablet (3 cards); DHA is never paired. An owner of one branch only (the product has no screen to make one: the kit does it). Nida has one delivery and one transfer of her own, made before "Receive stock" was denied.
- **Proved by taps in the kit:** 29 of 29: every card and each same-supplier line against the fixer's own sums, no phone number in the owner app, a lost answer of Update (one price, not two), a cut network, the owner without the right, Nida without "Enter the correct amount", a new delivery in the owner app after 47 s.
- **First push of fixes, 2026-12-28, found by the fixer while proving the kit, class A, MINOR:**
  - P6-01 On the phone a name under "What got dearer" stays whole; two long rates stand on two lines (E6-18, picture 30).
  - P6-02 The unit stands once: "Rs 160 → Rs 130/kg" (E6-18, picture 30).
- **CI of `6a0fe7d87` (P6-01, P6-02):** gate green; lane-e2e red: `05-manager-qa23.spec.ts:243` (QA23-12, To verify, tablet 5/5) did not see its second row in 15 s, and kiosk 4/6 hung at the checkout step. Phase 6 does not touch that screen; the same test was green on `d6a379b48` and passed 3 of 3 here: a flaky failure, reported. That commit was not put under test; the next push carries its fixes and runs everything again.
- **Under test: `a0629ccaf`** (2026-12-28 20:07; gate 52317904760 and lane-e2e 52317904709 green), with P6-01, P6-02 and the second push below. QA finished day 2 on `d6a379b48` before the reset. QA closed P6-01, 02, 03, 05, 06, 07 and 08 on it and runs the full round.
- **Third push:** P6-10 The setting's example broke between "5.7" and "%" on the phone (E6-20, picture 34). Class A, MINOR.
  P6-11 A date broke in two in the saved line on the phone; dates and rates are now one piece everywhere (pictures 30 – 32). Class A, MINOR.
  P6-12 "Set the price on the item's page" ran out of its button (E6-7). Class A, MINOR.
- **Second push:** P6-03 What was saved, or not saved, stays in view wherever the page is scrolled (E6-17). Class A, MINOR.
  P6-05 The figures of a sentence are bold and stay in one piece, Cancel in Urdu as drawn (pictures 30 – 32). Class A, MINOR.
  P6-06 A price whose answer was lost was called "Not saved" though it may be saved (E6-8, E6-17). Class A, MINOR.
  P6-07 "Rs 35/piece" was English and scrambled in the Urdu page, now "عدد" as on the tablet (E6-15). Class A, MINOR.
  P6-08 "Open the setting" opened the branch, not its settings page (E6-16, E6-20). Class A, MAJOR.
- **P6-06, words for the lead:** the spec has no text for a lost answer here. The fixer took S1b-8's idea: "No answer yet: Gulberg. It may be saved. Try again."; the choice is held; closing says "No answer came for the price of Chicken. It may be saved. Look at its price before you change it again." E6-17 could name them.
  - **Lead, answered 2026-12-28:** approved as built; the words are now in E6-17.
- **P6-09, no code change, a question for the lead:** an owner of one branch only sees the other branches' rates in the price history of an item's own page (`GET …/stock-items/:id/inventory`, `prices`). That read is 08a's and Phase 6 did not touch it; Phase 6's own `branch_rates` are empty for this owner, as E6-8 says. 08a §12.4 leaves a branch-scoped owner for later. To close it, `prices` (and perhaps `menu_cost`) need a rule in the spec: which rows such an owner gets.
  - **Lead, answered 2026-12-28:** leave it. That read is 08a's, nobody has a one-branch owner today, and Phase 6 added nothing to what it shows. E6-8 says so now; it is one line under "Later", to be settled before the first one-branch owner is made. QA marks it "answered, no change".
- **P6-04, no code change, a question for the lead:** the same Update open in two tabs and saved in both writes two equal rows into the price history; the price in force is one and right. E6-7 says the route is the existing one, "nothing new in it", so the fixer reads it as specified; QA's scenario 11 says "never two prices". If more is meant, the spec needs a row.
  - **Lead, answered 2026-12-28:** the fixer reads it right. Two tabs are two taps; the price in force is one and right, and the history is append-only. E6-7 says so now, and QA's scenario 11 means one price in force, and one row from one dialog. QA marks it "answered, no change".
- No decision open.

## Phase 5: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | rounds 1 (4 MAJOR, 8 MINOR) and 2, the last (4 MAJOR, 7 MINOR), fixed; READY | `docs/specs/08_Inventory_Costing_Spec_v1.4.8.md` Part D §3.6, §8.7 |
| 1a | Pictures approved by the owner | approved 2026-12-28; a change after this is a new decision, not a bug | `docs/design/08e/phase-5/` |
| 2 | Built with TDD | done: tests #72 – #82; a fresh reviewer found no BLOCKER or MAJOR, 5 MINOR, all fixed | domain `bill.test.ts`; hub `bills.int.test.ts`; client `Bills.test.tsx`, `bill.test.ts`; browser `e2e/08-inventory-d.spec.ts` (three sizes, en and ur). Screens compared with pictures 21 to 29 by the lead |
| 3 | CI green | done | `42cd30e63`: `gate` run 52213579279, `lane-e2e` run 52213579227 |
| 4 | Chrome QA clean | done | `eeaea7fb9`: 14 of 14 bugs closed, all minor; D-9 answered, built with Phase 6. Last full round on `ce066b596`; what ran on which commit is under the bugs below |
| 5 | Lead review | done | 2026-12-28, all of `26ab21af8..eeaea7fb9` read: no test skipped or removed; the changed expectations are the message texts, the statement counts and the migration number that E5-1 – E5-20 change; one hub migration, 0052, as the spec says; the fixes P5-01 – P5-14 are client only. What QA did not repeat on the last commit is held by its own tests, green there |
| 6 | Merged to `main` | done | PR #747, then PR #748 (`ff9ca44b0`), every check green |

## Phase 5: the kit and the bugs (written by the fixer)

- **KIT READY, 2026-12-28, tested commit `42cd30e63`** (`gate` 52213579279, `lane-e2e` 52213579227 green). No bug and no decision yet; new bugs are P5-01, …, new decisions start at D-9.
- **The update on Phase 4's data** (`fe914b8da` to `42cd30e63`, migration 0052): every sheet, day, Live stock quantity, cost, last delivery, move and count of the hub and every table of the cloud are the same; only the new fields came. The same on copies of four older databases (up to 17 days, 12 sheets, 34 deliveries, 8 undone), to the last digit. The 3 old deliveries without a price stand under Deliveries, "Amount missing (3)".
- **The data:** 24 deliveries, 8 with an amount missing: every kind of `08e-prompt-fixer.md` step 1. The fixer's own sum of today's cost equals the hub's for 6 items, and for 3 of them also after a late amount.
- **Proved by taps in the kit:** 24 of 24: the row and both tabs, a late amount, a lost answer of it (one entry), a closed sheet that stays, "Sure?" on a rate, the refused delivery with and without the button. 5 of 5: a person who may not receive, and an amount with no day open.
- Kit only (class C, done): "Lose the next answer" did not know the new command; it does now.
- **First push of fixes, 2026-12-28: P5-01 to P5-06, all class A, all MINOR**, a failing test first for each. No decision open.
  - P5-01 "Type the amount or the bill total." goes when any amount, rate or the total is typed (E5-14, E5-17).
  - P5-02 Back and Save from "All" return to "All", as far as it was open; Back at the card one came from, Save at the green line on top (E5-16, E5-17).
  - P5-03 "No rate: Bay leaves." without "The others make ..." when no other item has an amount; one new text, its Urdu to confirm (E5-14).
  - P5-04 The box of a bill total stays while another total is typed, also with one item left (E5-14, E5-18).
  - P5-05 An amount stays in one piece with its "Rs" and its unit, in the saved line and the questions (E5-15, E5-17).
  - P5-06 A long item name is whole beside its rate on 800 x 1280; "Change" goes under it (E5-13).
- **Second push of fixes, 2026-12-28: P5-07 to P5-11, all class A, all MINOR.** No decision open. QA's first full round is done: 11 bugs, none about stock, cost or a closed sheet.
  - P5-07 The correction page and its button have the Urdu words of picture 26, "صحیح مقدار لکھیں" (E5-18).
  - P5-08 A question in Urdu has no needless scrollbar (E5-15).
  - P5-09 Opening Receive shows the last delivery as it is now, also one saved on another device; before, the grey rate could be old and a right bill read as different (E5-11, E5-13, S1b-9).
  - P5-10, P5-11 On the phone "Add amount" stands under the text of Close sheet; its words and those of "Rounded by the seller" and "Take back" are in the middle (E5-19, E5-14; pictures 29, 22b).
- CI of `4727e76dd`: `gate` 52222468278 green; `lane-e2e` 52222468248 cancelled by its 30 min limit, no test failed: on one runner (tablet-landscape 3/5) the checkout of the code took 21 min. Not re-run; the second push runs the whole set again.
- **`aeb59efea` in the kit** (`gate` 52226601684, `lane-e2e` 52226601714 green): the fixer's taps again 24 of 24 and 5 of 5; QA CLOSED P5-01 to P5-11 on it.
- **Third push of fixes, 2026-12-28: P5-12, P5-13 and QA's 26b, class A, MINOR.** No decision open.
  - P5-12 The way back of a delivery's page names the page it goes to: "Deliveries", "Close sheet", else "Inventory" (S1a-7).
  - P5-13 A weight stays in one piece with its unit in every line that names an item: Today's entries, Undo, the cards, Close sheet (S1a-14).
  - 26b "Chicken was not counted on 9 Dec" goes when that item is taken out, as P5-01 (E5-20).
- **`ce066b596` in the kit** (`gate` 52233636121, `lane-e2e` 52233636104 green): QA CLOSED P5-12 and P5-13, 26b passes; **QA's full round is done** (scenarios 1 to 31, own 32 to 54): one new bug, P5-14, and one question, D-9.
- **Fourth push, 2026-12-28: P5-14, class A, MINOR.** The red line and box go when the unit is put right, in Receive, Transfer in, Waste and a correction (S1a-8).
- **QA CLEAN, 2026-12-28, tested commit `eeaea7fb9`.** P5-01 to P5-14 closed, all class A and MINOR; none about stock, cost or a closed sheet.
  - **What ran on which commit:** the full round (scenarios 1 to 31, own 32 to 54) on `ce066b596`. Between it and `eeaea7fb9` one function of product code changed (`valueAt` in `apps/client/src/features/inventory/forms.ts`: when a red line goes). On `eeaea7fb9` QA ran P5-14 in its four forms, a delivery, a correction, a waste and a late amount with a bill total (800 English, 390 Urdu), and the fixer his taps, 24 of 24 and 5 of 5. Not repeated by QA there: rounding, Save anyway, "Sure?", two tablets, lost answers, the refused delivery, closing and the next morning, rights, the pictures.
  - **Known until Phase 6:** a person with "Receive stock: Never" can still correct a delivery through Undo (D-9). E5-21 is written with its tests, not on the lane; it is pushed when Phase 5 is on `main`.
- **Class B: D-9, ANSWERED by the owner 2026-12-28, (a).** Their words: "only a person who may receive stock can correct a delivery's amount or quantity. Undo alone stays as it is today." The rule is **E5-21** in `08_Inventory_Costing_Spec_v1.4.8.md` (S19, test #82a): `ReverseInventoryEntry` with a `replacement` of a delivery or a transfer also needs `receive-stock`, own entry too, else `403 PERMISSION_DENIED { reason: 'may_not_receive' }`; the screen does not show "Enter the correct amount" to that person there. Undo alone and a waste correction do not change. **Moved to Phase 6 by the owner, 2026-12-28, so that Phase 5 does not wait for it.** The fixer has it ready with its tests and pushes it as one commit after Phase 5 is on `main`; Phase 6's QA re-tests it with Nida. Phase 5 is judged on `eeaea7fb9`.

## Phase 4: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | rounds 1 (2 MAJOR, 5 MINOR) and 2, the last (2 MAJOR, 6 MINOR), fixed; READY | `docs/specs/08_Inventory_Costing_Spec_v1.4.7.md` Part D §3.5, §8.6 |
| 1a | Pictures approved by the owner | approved 2026-12-27; a change after this is a new decision, not a bug | `docs/design/08e/phase-4/` |
| 2 | Built with TDD | done: tests #66 – #71 | hub `reminder.int.test.ts`; cloud `branch-settings-engine.int.test.ts`; client `reminder.test.tsx`, `BranchSettings.test.tsx`; browser `e2e/08-inventory-c.spec.ts` (three sizes, en and ur) |
| 2a | Code read by a fresh agent | 0 BLOCKER, 0 MAJOR, 5 MINOR | all fixed: a refused day is asked for once; the reminder reads one day's counts, not every day's; two days on one date are told apart; an open Undo does not cover the count; three missing test cases |
| 3 | CI green | done | `fe914b8da`: `gate` run 52188918696 success, `lane-e2e` run 52188918751 success |
| 4 | Chrome QA clean | done | `fe914b8da`: 9 of 9 bugs closed, all minor. Last full round on `8b5409b37`; what ran on which commit is under the bugs below |
| 5 | Lead review | done | see the Phase 4 notes below |
| 6 | Merged to `main` | done | PR #744 (`c7a64e71a`), PR #746 (`26ab21af8`), PR #745 (`884119ed9`), all checks green |

## Phase 3: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | rounds 1 (5 MAJOR, 6 MINOR) and 2, the last (2 MAJOR, 3 MINOR), all fixed; READY | `docs/specs/08_Inventory_Costing_Spec_v1.4.6.md` Part D §3.4, §8.5 |
| 1a | Pictures approved by the owner | approved 2026-12-27; a change after this is a new decision, not a bug | `docs/design/08e/phase-3/` |
| 2 | Built with TDD | done: tests #51 – #65 | hub `any-item.int.test.ts`, `usage.int.test.ts`; domain `sheet.test.ts`; client `AnyItem.test.tsx`; browser `e2e/08-inventory-b.spec.ts`, `owner-audit/batch-note.spec.ts` (three sizes, en and ur) |
| 2a | Code read by a fresh agent | 0 BLOCKER, 0 MAJOR, 4 MINOR | fixed: `late_count` beside a ticked prepared count, "0 was used", #53's wording; left: a dish of unknown quantity sold after the count is not named the next day (no route makes one) |
| 3 | CI green | done | `056eb137a`: `gate` run 52144549205, `lane-e2e` run 52144549208, both on the first attempt |
| 4 | Chrome QA clean | done | `056eb137a`: 5 of 5 bugs closed (1 major, 4 minor), D-8 answered, built and passed; last full round clean (27 December) |
| 5 | Lead review | done | 2026-12-27, all of `origin/module-02b-tk..44646a72e` read: no test skipped or removed without its rule, every changed expectation is a rule of E3-1 – E3-20 or D-8; one migration, 0051, as the spec says; no command, permission or error code; optional event fields only. The fixer's part (P3-01 – P3-05) read line by line. What QA did not repeat on `056eb137a` has its own tests, green on it: late sales #54, changed recipes #52 and #53, voids and deals in `usage.int.test.ts`; two tablets on one item passed on `e73e30395`, and only the coverage sum changed after it |
| 6 | Merged to `main` | done | PR #742 (`ed48e84c5`), PR #743 (`9eeb3661b`), all checks green |

## Phase 2: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | done: round 1 (1 BLOCKER, 11 MAJOR, 8 MINOR) and round 2, the last (0 BLOCKER, 4 MAJOR, 4 MINOR), all fixed; READY | `docs/specs/08_Inventory_Costing_Spec_v1.4.5.md` Part D §8.4, 05a v1.0.16, 01b v1.23 |
| 1a | Pictures approved by the owner | approved 2026-12-27; a change after this is a new decision, not a bug | `docs/design/08e/phase-2/` |
| 2 | Built with TDD | done: tests #45 – #50 | hub: `expected-day.int.test.ts` and the rights tests; client: `Entry.test.tsx`; browser: `e2e/08-inventory.spec.ts` (17 tests, three sizes, en and ur) |
| 3 | CI green | done | `798ee7a00`: `gate` run 52033694565, `lane-e2e` run 52033694638 |
| 4 | Chrome QA clean | done | `798ee7a00`: 16 of 16 bugs closed, all minor; no owner decision was needed. Last full round, scenarios 1 to 31, clean on `f3f0233e8`; after it only the CSS of one owner page changed (P2-16), checked on `798ee7a00` |
| 5 | Lead review | done | 2026-12-27, all of `151c9a4e3..632ecf7d9` read: no test skipped or removed, one expectation changed to what S1b-8a says (every entry with its person), no event, migration or error code. S1b-8a and S1b-10 now say what P2-04, P2-06, P2-10, P2-12 and P2-13 built |
| 6 | Merged to `main` | done | PR #740 (`95ff18955`), PR #741 (`0c2314a8e`), all checks green |

## Phase 1: DONE list

| # | Needs | State | Proof |
|---|---|---|---|
| 1 | Spec READY | design approved, rounds 1 and 2 fixed | `docs/specs/08_Inventory_Costing_Spec_v1.4.4.md` Part D §8.3 (S1a-1 – S1a-14) |
| 2 | Built with TDD | built, tests #37 – #42 green locally | `InventoryDesign.test.tsx`, `qty.test.ts`, `inventory-kit.test.ts`, `e2e/08-inventory.spec.ts` |
| 3 | CI green (`gate`, `lane-e2e`), `08-` in `SET` | done | `ec803943b`: `gate` run 51858988292, `lane-e2e` run 51858988283; `08-inventory.spec.ts` 6 of 6 in the log |
| 4 | Chrome QA clean | done | `7e5dc49f6`: 37 of 37 bugs closed, D-1 to D-7 answered, built and passed, last full round clean (27 December, 00:05) |
| 5 | Lead review | done | see "Lead's review" below |
| 6 | Merged to `main` | done | PR #738 (`96faf8d71`), PR #739 (`28cfb898f`), all checks green |

## Log

- 2026-12-25: lane at `0a232274c`, level with `origin/module-02b-tk` (`976819034`). `gate` and `lane-e2e` were still running on it when Phase 1 started.
- 2026-12-25: both green on `0a232274c`. Spec review round 1: 0 BLOCKER, 6 MAJOR, 8 MINOR, 1 NIT; fixes after the design is approved. Design pictures shown to the owner.
- Unapproved draft code, not part of this lane: branch `claude/great-mccarthy-7efd2d`.
- 2026-12-25: owner approved the design with changes (Urdu pictures, "Prepared", the difference in words, no role named, Receive for many items). Pictures in `docs/design/08e/`. **A design change after this is a new decision, not a bug.** Spec fixed (all 15 findings of round 1). Round 2 (last): 0 BLOCKER, 3 MAJOR, 6 MINOR, all fixed.
- 2026-12-25: built, screens compared by the lead with `docs/design/08e/` at 1280 × 800, 800 × 1280 and 390 × 844, en and ur. CI green.
- Not in the pictures, by the spec or the app (not bugs): the app's own top bar and alert strip above the page; "Count last night's day"; the item's figures behind a tap on its name; rule 4 "Count only what you keep"; "Count" in the missing-counts box. "Close sheet" shows only on a device with a list of people (05a D-1, unchanged).

- 2026-12-27, Phase 2: every new screen compared by the lead with `docs/design/08e/phase-2/` (cards at three sizes in en and ur; "A new day has started" in en only on the real screen, its Urdu is QA scenario 26; the device form and the roles page in en).
- 2026-12-27: `05-qa28-hub-admin.spec.ts` "deep links" (00 v1.21 HP-4, not Inventory) timed out at 120 s in `lane-e2e` on `142b9be22` and `632ecf7d9`; no assertion failed, and the same code passed on the next run each time. It hangs often enough to need its own look (Later). Again on `4372a8fea` (docs only) and on `e73e30395` (P3-03's second cause, one line of the Close sheet card; 10 of 10 pass on the QA server): 4 times in two days, each time in kiosk 5/6. **Cause, found by the lead:** Chrome sometimes opens a spare connection and sends nothing on it; Node does not count it as idle, so the test's own `hub.close()` waited for it. The three tests of the file now close their browser contexts first; no check or timeout changed. On `5c434cead` another test outside Inventory failed once (`05-desk-qa6-screens.spec.ts`, QA17-1).

## Lead's review (2026-12-27)

- The whole diff from `976819034`: no migration, event, permission or error code change. The one hub change is P1-32's default day (S14), with its tests (#43). No test skipped, no assertion loosened: `InventoryScreen.test.tsx` keeps its 27 tests, `CloseSection.test.tsx` goes from 25 to 29. The one new `test.skip` keeps the browser test on one project; it sets the three sizes itself.
- The three things QA did not repeat on `7e5dc49f6`, checked in a browser on a fresh hub with that code (a throwaway test, not in the repo):
  1. **A receipt of 20 items:** one entry with 20 lines; first and last line right (1.5 kg for Rs 1,050; 20.5 kg for Rs 20,050); the screen says 20 is the most.
  2. **Comps and voids:** a dish with 0.25 kg of an item, 7 sold, 1 comp, 2 voided as waste, 1 voided as a staff meal. The sheet: sold 1.75 kg, comp 0.25, waste 0.5, staff meal 0.25, recipes say 2.75. 10 kg opening and 6.65 counted: "0.6 kg more used than the recipes say, Rs 960".
  3. **The owner's figures:** the hub admin's Food cost for that day agrees with the sheet (sold Rs 2,800, comp Rs 400, waste Rs 800, staff meal Rs 400). The owner app itself takes no figure from the sheet or from receipts, only the menu cost and recipes, and this phase changes no cloud code; its stock item, price and recipe tests pass.

## The server (2026-12-26)

- The kit, the fixer and Chrome QA move from the owner's laptop to a server. Guide `docs/runbooks/qa-server.md`, script `tools/qa-server/setup.sh`, prompts `docs/plans/08e-prompt-fixer.md` and `docs/plans/08e-prompt-qa.md`.
- **KIT READY ON THE SERVER** 2026-12-26, commit under test `51e8c9f5e` (same product code as `e84b74ee9`; `gate` and `lane-e2e` green). No fixer, QA or kit runs on the laptop any more.
- Proof: 34 bugs and D-1 to D-7 as on the laptop before the copy; the fixer's browser proof 23 of 23 (sign-in and receive on `localhost:3001`, the 25 Dec sheet against the seeded numbers, hub stop / start, next day), then a reset; the kit comes up by itself from nothing (`pos-kit` service, 4 s); `pos-qa check`: only SSH can be reached from outside.
- Class C, fixed in the kit: hub and cloud listened on every address (`systemd-run` drops the loopback file, now given to each unit by name); `restart` did not start the kit page and the devices when nothing ran; the laptop's paths and LAN address in the hub's settings; the client build was not in the copy.
- From the laptop, never pushed before: P1-33 and P1-34 (three commits, merged) and the start of P1-32 (finished here).

## QA (fixer fills)

### Phase 4

- **KIT READY, 2026-12-28, tested commit `b402aef16`** (`gate` 52166583673, `lane-e2e` 52166583651 green). Bugs so far: P4-01 to P4-09, all minor, none open without a fix. **Class B:** none open; new decisions start at D-9. Phase 3's lists stay readable in the kit under `/phase-3`.
- **The update on Phase 3's data, before the reset** (17 days, 12 sheets, 69 items with a cost; `056eb137a` to `b402aef16`, cloud migration 0038): the same before and after are every sheet, every day, Live stock, every cost, delivery, waste and count on the hub, and every cloud table except three. Those three changed as the migration says: `branch_engine_settings` has the new column, `warn` on all three branches; `branches.config_version` is one higher; `schema_migrations` has one row more. All 12 old sheets open on the screen, each with its 29 rows. The hub took the new config 60 s after its start; until then it had no key and reminded, as E4-1 says.
- **Data:** 11 items counted daily, one of them Green chutney (prepared, no recipe). 24 and 25 Dec closed, each with its sheet. Today open, 5 counted, 6 not, the cash shift open. One item gives scenario 29's sum: 0.6 kg more used, Rs 960.
- **Each state of the prompt, reached by the fixer in the browser** (only the drawer was counted through the hub): closed with items not counted; closed with all counted and no sheet; two business days on one date (Start day again, without "next-day"); no sheet ever made (a new kit action, `reset-no-sheet`). 15 of 15 checks, and 7 of 7 for who sees what.
- **QA CLEAN, 2026-12-28, tested commit `fe914b8da`** (`gate` 52188918696, `lane-e2e` 52188918751 green). **For the lead's review, what ran on which commit:**
  - `b402aef16`: scenarios 1 to 31 and QA's own 32 to 46.
  - `8b5409b37`: the last full round. It found P4-08.
  - `26459b57c`: P4-08 and the main path (a day closed with 6 not counted, card, count, sheet closed).
  - `fe914b8da`: P4-09, the heads of the Manager tools pages, the checklist row. The day was not closed again on it: between `8b5409b37` and `fe914b8da` only `staff-05-desk-qa22.css` changed in the product, all of it up to 1000 px wide.
  - Not tested: the X and the day report on paper (the kit has no printer). On the screen they have no new line.
  - The only change of behaviour by the fixer is P4-04 (`DayClose.tsx`, `ManagerRoute.tsx`); P4-02 is a wrapper in `reminder.tsx`, the rest is CSS. No test skipped, removed or loosened; nothing stops or delays a close or a start.
- **Lead review, 2026-12-28, on `7e5a3d51c`: pass.** The fixer's diff read line by line; no test skipped, removed or loosened. `08-inventory-b` and `08-inventory-c` run again in the browser, 7 of 7, which closes a day on the last commit (Chrome QA did not repeat that there). Close the day and Manager tools looked at in Urdu: upright tablet, landscape tablet, phone; landscape matches picture 17.
- **CI, `c7a64e71a`:** on one commit two `gate` runs. The PR's run 52193646579 is green, its job `test hub (1/2)` with 313 of 313 files in 8 min 24 s. In the push run 52193640884 the same job was still printing passed tests when it reached the 30 minute limit and was cancelled; no test failed. A slow runner. Seen once; a second time, find the cause.
- Seen once by Chrome QA, not repeated on a second try: after a sideways scroll the page in Urdu did not move down (phone, "Today so far").
- **P4-01 to P4-06 CLOSED by Chrome QA on `a2ede5c45`** (`gate` 52177962118, `lane-e2e` 52177962062 green). **Decisions:** none asked in Phase 4.
- **P4-09, minor, CLOSED by Chrome QA on `fe914b8da`:** "Today so far" ran sideways on a phone. Its cards stand under each other up to 720 px, and the title of a Manager tools page has its own line under the buttons. Older than Phase 4.
- **P4-08, minor, CLOSED by Chrome QA on `26459b57c`** (`gate` 52186011094, `lane-e2e` 52186011184 green)**:** the P4-07 layout left the sales figure on Manager tools too little room on a phone ("Rs 39,300" ran out of its card; my test day had sold nothing, so it did not show). Up to 1000 px a figure now has room for seven digits. On an upright tablet the tools stand two in a row; three were wider than the page (older than Phase 4).
- **P4-07, minor, CLOSED by Chrome QA on `8b5409b37`** (`gate` 52182806076, `lane-e2e` 52182806004 green)**:** on a phone with a shift open, "Close the day…" (Manager tools) and "Close this shift" (the checklist) ran out of their cards. They take a line of their own up to 720 px. Manager tools was wider than the phone as well: there its figures now stand two in a row and its tools one. Older than Phase 4; tablets and the counter unchanged.
- **Fixed (class A, all minor, each with a test seen failing first):**
  - P4-02: a day's date and report number ("28 Dec · DR-0006") broke in two lines on the card. They stay in one piece on the card and both lines.
  - P4-03: Close the day at 800 × 1280: the checklist had 258 px beside the figures. From 721 to 1000 px the figures now stand under it; the phone and 1280 × 800 stay as in picture 17.
  - P4-04: a page that stood on Close the day while another device closed the day kept its old checklist, with no card and no line (E4-9 leaves the line out there because "it has the card"). It now turns into the closed day with its card by itself; a lost read is asked again on reconnect. A close from this page waits for its own answer, as before.
  - P4-05: the red button's text was wider than the phone, in Urdu: it takes two lines. Older than Phase 4.
  - P4-06: the message after "Print again" had no width left at 800 px, on every Manager tools page. It stands in the middle there. Older than Phase 4. The Cash desk's own message at that width was not looked at.
- **P4-01, minor, answered by the lead 2026-12-27: option 1, leave it, no code. The rule is in the spec (E4-2, "Accepted"); QA closes it as accepted. Two rules count the day's items differently.** An item made "Count daily" after the day's first count: the checklist leaves it out ("All 11 items are counted"), the count page has it ("11 of 12 counted", "Not counted").
  - From the code, each page follows its own row. Checklist: E4-2, the frozen set (S2: "an item ticked later that day is not required that day"), `not-counted.ts`. Count page: S1a-3, "M = the A-items and prepared items the hub lists for the day", `InventoryScreen.tsx`; the hub lists what is ticked now. So there is no row the screen breaks.
  - Option 1, my proposal: leave it, one line under "Later". It is rare, a count of the new item is accepted, and the day and its sheet close without it.
  - Option 2: `inventory-day` gains one optional field, the listed items that this day does not need; the page leaves them out of M and says so on the row. That is a new contract field, a new text in English and Urdu, and a changed row on an approved picture, so it needs your rule first.
- **Devices and people:** the Counter now has Manager tools and no Inventory. New: Sana, a manager with "Never allow: Count"; Imran ("Never allow: Close daily sheet") is a manager too, because a person who can open Inventory alone has no page with the reminder.

### Phase 3

- **QA CLEAN, 2026-12-27, tested commit `056eb137a`** (`gate` 52144549205, `lane-e2e` 52144549208 green). KIT READY was on `0340d70ef`. Decisions: none open, D-8 answered.
- **The last full round, on `056eb137a`:** P3-05's five points, a full day (receive, transfer in, waste, Undo with a correction, a comp and a staff meal, count, close, sheet, Food cost), the hub off, a lost answer, old sheets, the rights of each person.
- **Passed on `a2c80b77d` to `e73e30395`, not repeated on `056eb137a`:** the ranges after a late sale, recipe changes, a void as waste, a deal, the "Ready stock" box, two tablets on one item. After `e73e30395` the product changed in one sum only, the coverage (`usage.ts`, `food-cost.ts`); every inventory hub test is green on it.
- **D-8 (P3-05, MAJOR), answered by the owner 2026-12-27; the lead's rule is in the spec (C17, §6.6, test #65). Built by the fixer, five tests seen failing first, 0 statements more. CLOSED by Chrome QA on `056eb137a`: sheet, Food cost, owner app Sales; with a dish without a recipe beside it 94 % (1,900 of 2,020) and the sheet still warns.** Seen by Chrome QA: one order of Rs 1,900 + Rs 150 charge reads 92 %, so all 29 rows are "Unreliable" though every count is right. The owner's exact words:
  > D-8: Keep the delivery charge out of the 95 % calculation. It is not food and can never have a recipe.  
  > Example: food Rs 1,900 with full recipes + Rs 150 charge must read 100 %, not 92 %.  
  > Same rule everywhere this percentage is used: the daily sheet and the Food cost page.  
  > A dish without a recipe still counts against it, as today.  
  > Sales, bill and day-close totals do not change.  
  > Write my words in the kit. The lead adds the rule to the spec (C17), then the fixer builds it, failing test first.  
  - Where the percentage is used, from the code: it is summed once, `usageOf` in `apps/hub/src/inventory/usage.ts`. The daily sheet and the Food cost page read it there; the owner app's Sales takes the Food cost day's number (`owner-view/inputs.ts`).
  - Proposal: a line whose `item_id` is `config.delivery.charge_item.item_id` (E3-11's test) counts neither as covered nor as revenue **in the coverage only**; `revenue_minor`, the food cost percent and every sales total keep it. No food revenue left → 100 %, as revenue 0 today. Food cost's "Why not covered" does not list the charge. No charge item in the config → nothing changes.
  - To rule on: (1) the owner app's percentage over several days weighs each day by `revenue_minor`, which keeps the charge: leave it? A day at 100 % still pulls nothing down. (2) A sheet already closed is immutable and keeps its old percentage and flags; Food cost of an old day is summed anew and changes. (3) If the owner picks another charge item later, old days' charge lines no longer match in Food cost.
  - **Lead: the proposal stands.** (1) Leave it. A single day is exact. Over several days the weight keeps the charge, because `items_meta.revenue_minor` is a contract field of 07 and says the day's revenue; the error is a fraction of a point (a day at 100 % with Rs 10,000 food + Rs 1,000 charge, and one at 90 % with Rs 10,000 food, read 95.2 % for 95.0 %). It is under "Later". (2) Right as it is: a closed sheet never changes, Food cost of an old day does. (3) Cannot happen: 12 CH-1 makes one charge item per tenant and nobody picks another. The charge's own row in Food cost keeps its status, so do not let the changed coverage turn it into "costed" there.
- **P3-03, minor, class A, answered by the lead 2026-12-27, built, CLOSED on `e73e30395`. The Inventory page does not notice that its day was closed on another device.** The question was: S1a-2 and S1a-9 list when the page reads by itself, and this is not in the list.
  - Seen by Chrome QA: the Kitchen tablet has 27 Dec open and all 35 counts saved, the manager closes the day on the Store tablet. The Kitchen page keeps "Close the business day first" with no button, and its count's head has no "closed" (S1a-3 asks for it). It stays so after the Inventory tab, Daily sheets and back, Waste and back; only a new sign-in helped. This is the usual night. Seen again in a normal tab on 28 Dec; saving any count reads the day and brings the button, so it stays only when everything was counted before the close.
  - Why, from the code: with an open day shown, `InventoryScreen.tsx` reads the day on focus and `reconnect` only. `BusinessDayClosed` is heard only while a closed day is shown (P2-06). A form's own read tells the form that no day is open, not the page.
  - Proposal, class A, client only: while the page shows an **open** day, the live bus's `BusinessDayClosed`, from this device or another, reads the shown day **once, by its id**. The shown day stays if that read fails; the page never moves to another day; typed counts, an open form and its kept `command_id` stay. `BusinessDayOpened` with a day shown still reads nothing. Words for S1a-9 and S1a-2, test beside #39's P1-26.
  - **Lead: yes, as proposed.** The rule is in the spec, S1a-9 and S1a-2 (v1.4.6, "Added 2026-12-27, QA P3-03"). Client only, no hub change. Tests beside #39's P1-26, failing first: the event with an open day shown → one read by its id, "closed" in the head and "Close sheet" there; a failed read keeps the shown day; typed counts and an open form stay; with a closed day shown no read of the shown day is added. No picture changes.
  - **P3-04, lead:** the changed last step of P2-06's test is right. It asks for the line E3-15 wants there, so nothing is loosened.
- **Bugs, class A, both minor, CLOSED by Chrome QA on `a2c80b77d`:**
  - P3-01: a number the hub cannot take (too large, or no whole gram) marks its box and names the item: Receive, Transfer in, Waste, Undo's correction, the count, a price (S1a-8, §3.3).
  - P3-02: the last delivery's price never breaks in two lines (E3-16, picture 14).
  - New text, Urdu to confirm: "{name}: this number is too large".
- **Bugs, class A, fixed:**
  - P3-03: built as the lead ruled, both tests seen failing first. Re-test on `608d33e89` passed, then REOPENED once: on a page left open since last night's sheet was closed on it, the head said "closed" but no button came. Second cause, there before this phase: the card kept the last close's answer and hid "Close sheet" for every later day until a new sign-in; now only for its own day (`CloseSection.tsx`). The overnight path is a test. CLOSED by Chrome QA on `e73e30395`.
  - P3-04, minor, CLOSED by Chrome QA on `0bbb6ffe8`: a closed day's count left open while a new day starts says at once that it is an estimate (E3-15, picture 13). It uses what the staff socket already told the page for "Back to today"; no added read. For the review: the last step of P2-06's test in `Entry.test.tsx` now expects the late line in place of "Enter the count of 9 Dec", as E3-15 asks once a new day is open.
- **The update on Phase 2's data, before any reset** (`798ee7a00` → `0340d70ef`, migration 0051): 18 business days, 6 closed sheets, 15 day sets, 31 items with a cost, 85 deliveries and wastes, 218 counts. Compared field by field, from the tables, from every day's and every sheet's answer and from the Live stock page: every quantity, every average cost, every count and every old sheet the same; only the new fields of E3-12 came (`kind`, `count_only`, `next_day_open`, `other_items`; `ignored_ticked` gone). No cost had a reason to change: no set there leaves an item out, and none comes more than 7 opened days after the one before it. Each of the 6 sheets opened on the screen with its 28 rows, without a range and without the new box.
- **The data:** 100 stock items, 64 of them not counted daily (38 old deliveries on 20 Nov and 10 Dec); three count-only prepared items, one for each reason; Papad (Rs 40) and Halwa puri without a recipe, the karahi's "Spice level" option too; 25 Dec with 5 kg roast sold after its count and the rice Estimated.
- **The fixer's own sum** (kit code, nothing read from the hub) against the hub, through the real screens: all 29 rows of the sheet of 25 Dec and all 29 of today's are equal; "Up to 5 kg more used than the recipes say, Rs 3,500" (picture 16's case) and the box as expected. The numbers are in the kit under "Seeded data".

### Phases 1 and 2

### Phase 2

- **QA CLEAN** 2026-12-27 on `798ee7a00`. Chrome QA did not repeat scenarios 1 to 31 on it: they passed on `f3f0233e8`, and the difference is P2-16's CSS, its test and this file.
- **KIT READY** 2026-12-27, first commit under test `2ce41f5d9` (`gate` run 52012370045, `lane-e2e` run 52012370096, both green).
- **Bugs, class A.** P2-01 to P2-05, all minor: CLOSED by Chrome QA on `1a303cbfe` (`gate` and `lane-e2e` green):
  - P2-01: the leftover's "Saved" goes when the Close sheet page is left (S1a-8, #35).
  - P2-02: "Look in the list" names every entry's person, one's own too, and an Undo's list says each entry's kind (S1b-8a, #47).
  - P2-03: hub admin, Edit screen: the Inventory line has no icon, as in picture 10 (S1b-3, #50).
  - P2-04: with no day open, "last night" is the last day only; an older one is named, "the count of 29 Dec" (S1b-10, #48).
  - P2-05: roles editor: "Given by the Inventory screen" ends where the switches end, in the names' size and colour, as in picture 11 (S1b-4, #50).
- P2-06 to P2-11, all minor: CLOSED by Chrome QA on `f88263c45` (`gate` run 52025410932, `lane-e2e` run 52025410913, both green):
  - P2-06: a closed day's count left open says "last night" only while that day is the last one; then it names the date (Dp-21, S1b-10, #48).
  - P2-07: an entry undone on another device goes from the list once the hub says it is undone (S1b-7, S19, #47).
  - P2-08: in Urdu the cards name the entry, not the button's order, as in pictures 6 and 8b (S1b-8, #47). Three Urdu words are drafts, to confirm.
  - P2-09: the time of a card stays on one line. Chrome QA took it back as a bug (picture 8b breaks it too); the one CSS line stays (S1b-8, #47).
  - P2-10: "Count 1 Jan" on the red card brings the first uncounted item of the card into view, ready to type (S1b-10, #48).
  - P2-11: a new send takes the "Saved" of the one before away, never under "Not confirmed yet" (S1b-8, S1a-8, #47).
- P2-12 to P2-15, all minor: CLOSED by Chrome QA on `f3f0233e8` (`gate` run 52027981745, `lane-e2e` run 52027981837, both green):
  - P2-12: "Count last night first" on the red card ends when the page reads that day and another tablet has counted the item (S1b-10, #48). By its letter S1b-10 names two reads of its own; this adds none, the card uses what the page has read.
  - P2-13: "If not, do not enter it. Ask the person who received it.": S1b-8a's "If not, " + S1b-10's advice gave "If not, not sure?", so the question is left out there (#47).
  - P2-14: no scroll bar beside a short Urdu list on the "Look in the list" card, as in picture 8d (S1b-8a, #47).
  - P2-15: the cards write the name, then the amount, in Urdu too, as in picture 8d (S1b-8a, S1a-14, #47). Found with it and fixed: an Urdu item name on a card turned its number round. The entries at the side stay as in the Phase 1 picture.
- Last full round of Chrome QA, scenarios 1 to 31 on `f3f0233e8`: clean. One thing it did not see, picture 11 on the phone; the fixer looked at it at 390 x 844 and found P2-16.
- P2-16, minor: CLOSED by Chrome QA on `798ee7a00` (`gate` run 52033694565, `lane-e2e` run 52033694638, both green). **No bug is open.**
  - P2-16: roles editor on the phone: the name on its own line, "Given by the Inventory screen" under it in the same size, as in picture 11 phone (S1b-4, #50). CSS only.
- For the lead, to look at in the review: P2-12 and P2-13 read S1b-10 and S1b-8a by their meaning, not by their letter; the spec's words may want the same change. New Urdu drafts, to confirm: "اندراج کی واپسی" (Undo entry), "شیٹ کی بندش" (Close sheet), "مال وصول" (Receive), "{date} کی گنتی درج کریں".
- Small wording note of Chrome QA, not a bug: just after the day closed one tablet said "Enter the count of 19 Jan", another "Enter last night's count"; both are true.
- For the lead, seen by Chrome QA outside Inventory: Manager tools, "Close the day" at 800 x 1280 in English, the button's text runs out of the button. Not touched here.
- Kit (class C): the size page has the owner app too, for picture 11 on the phone.
- **Class B (owner decisions).** Open: none. **Class C.** None. New decisions start at D-8. Phase 1's lists stay readable in the kit under `/phase-1`.
- People: Imran is new, with "Never allow: Close daily sheet". Usman's role has none of the five rights. Kitchen tablet: Inventory, everyone signs in. Order tablet: no Inventory.
- `http://localhost:3099/` has "Lose the next answer" for each device: the hub stores the entry, the tablet hears nothing.
- Fixer's proof in headless Chromium, 19 of 19, then a reset: Usman does all on the Kitchen tablet; a receive with its answer lost is on the hub, the tablet shows "Not confirmed yet", and "Try again" leaves exactly one entry; the same with the request lost; "Check" on a count; Imran has no Close sheet; the 25 Dec sheet against the seeded numbers; a form open over the next day says "A new day has started".

### Phase 1

- **QA CLEAN** 2026-12-27, 00:05, on `7e5dc49f6`: the last full round found no new bug. Chrome QA did not repeat three things on this commit; they passed on earlier ones: a receipt of 20 items, comps and voids on the sheet, the owner app's figures.
- Commit under test: `7e5dc49f6` (`gate` run 51990147989, `lane-e2e` run 51990147906, both green).
- **Bugs, class A.** Open: none.
- Class A, closed by Chrome QA: P1-02, P1-04, P1-05, P1-06, P1-07, P1-08, P1-09, P1-10, P1-11, P1-13, P1-14, P1-15, P1-16, P1-17, P1-18, P1-19, P1-20, P1-21, P1-22, P1-23, P1-24, P1-25, P1-26, P1-27, P1-28, P1-29, P1-30, P1-31, P1-32, P1-33, P1-34, P1-35, P1-36, P1-37.
- **Class B (owner decisions).** Open: none. Answered: D-1 to D-7, see "Owner's decisions" below; in the kit too, in the owner's words. All seven are built (S1a-15, #44) and passed by Chrome QA.
- **Class C (setup).** Closed: P1-01 (the kit's size page), P1-12 (the kit can lose the next reply or the next request of a device, `http://localhost:3099/`). Closed too: P1-03, the hub's and cloud's clock stood still while the laptop slept; the kit now restarts both after a wake (not yet seen with a real sleep).

### The kit

- The kit that runs here is the one on **http://127.0.0.1:7777/** (Bugs, Decisions, Messages, Actions, Seeded data, Checklist, Logins with the demo PINs). The older one (branch `lane-05/qa-local-setup`, `http://localhost:3399/kit`) is not running. The 7777 kit was built for the Delivery round, so 08e has its own copy: code `~/pos-qa-kit-08e` (README there), data `~/pos-manual-08e`, both outside the repo. The Delivery round's data and findings are untouched, with a copy in `~/pos-qa-saves/delivery-kit-2026-12-26`. Both kits use the same ports: only one runs at a time.
- Hub and client run from the clean worktree `~/pos-08e-qa` on the tested commit.

| Address | What |
|---|---|
| `http://localhost:3001/qa/device` | Store tablet: Inventory, a list of people (Close sheet works here) |
| `http://localhost:3002/qa/device` | Kitchen tablet: Inventory, everyone signs in (no Close sheet) |
| `http://localhost:3003/qa/device` | Order tablet: no Inventory screen |
| `http://localhost:3004/qa/device` | Hamza's phone: Inventory (390 x 844) |
| `http://localhost:3005/qa/device` | Counter: sells, cash shift open |
| `http://localhost:4000/owner/` | Owner app |
| `http://localhost:3099/` | cut one device from the network |

- `http://localhost:3099/size` shows any device in a frame of exactly 1280 x 800, 800 x 1280 or 390 x 844 (08e-loop §3.1).
- Commands, also as buttons under Actions: `~/pos-qa-kit-08e/kit.sh` `hub-stop`, `hub-start`, `next-day` (close the day first, then Start day), `reset` (about 10 s, back to the seeded start), `restart`; `build <sha>` puts another commit under test. After a reset open each device link again.
- People: Hamza (manager), Bilal (receive / waste / count, no manager role), Usman (none of the rights), Arif (owner).
- Data, all through the owner API and hub commands: 34 stock items (31 "Count daily"), 2 stock items to buy with no price, 15 recipes for two kinds of restaurant. 24 Dec closed with its sheet; 25 Dec closed with no sheet (Yoghurt and Lemons not counted, Tomatoes received after the count); today open. The numbers the 25 Dec sheet must show are under "Seeded data" in the kit.
- Fixer's own proof in headless Chromium, 23 of 23: receive, waste, count of 31, day close, the 25 Dec sheet against the seeded numbers, rights per person and device, hub stop / start with typed text kept, next day.

### Lead's answers (2026-12-26)

- **P1-14, the day after a lost reply: build it, class A.** One day read after a send that got no answer. Rule: spec 08 v1.4.4 S1a-9 and S1a-2, test #39.
- **P1-03, the hub's clock after sleep: no new work.** It is as designed (00 "Branch clock", D48). Spec 10 already covers a real hub PC: the installer turns standby and hibernate off, and the `clock_skew` check restarts the hub at a quiet moment. The kit's restart after a wake stays class C.
- **P1-26, "Start the day first" stays after Start day: build it as you proposed, class A.** Rule: spec 08 v1.4.4 S1a-9 and S1a-2, test #39.
- **For the fixer, with your next batch: a race in `08-inventory.spec.ts`** (`lane-e2e` red on `87a3ddeb1`, a docs-only push; 28 of 28 pass here on a repeat). "leftover phone en" measures right after `setViewportSize`. The shell turns to its phone form in a React render after `matchMedia`, so for a moment the 760 px dialog still stands on a 390 px page, and the text the test waits for is there already. Wait for the size's own form of the dialog (the sheet on phone and portrait) before `layout()`, wherever the size changes with a dialog open. Every check stays as it is.
- The other red on that push, `05-qa28-hub-admin.spec.ts:134` (kiosk), timed out at 120 s; it passed on `dd540e9c0` with the same code. If it is red again on your next push, tell the lead here.
- **P1-29, Undo while the same entry's form still waits for an answer: build it as you proposed, class A.** Rule: spec 08 v1.4.4 S1a-9, test #39.
- **P1-32, last night's count opens a day that refuses every number: build it in Phase 1, in this lane, by the fixer.** It is the one hub change of the phase. Only the default day of `inventory-day` changes (spec 08 v1.4.4 §6.6, S14, test #43). `RecordCount`'s own default stays. Tried by the lead on `e84b74ee9`: in `DAY_ROW`, replace the `LEFT JOIN daily_sheets … IS NULL` of the default with `AND NOT EXISTS (SELECT 1 FROM daily_sheets ls WHERE ls.day_seq >= l.seq)`; 16 of 17 tests in `day-view.int.test.ts` pass, and the one that fails pins the old default (its case with a later sheet follows §6.6 now, and opens that day by its id for its other assertions).

### Owner's decisions (2026-12-26, in the owner's words)

The fixer copies these to the kit's Decisions page. The rule for each is spec 08 v1.4.4 **S1a-15**, test #44.

| # | The owner's words | Built by |
|---|---|---|
| D-1 | "Accept "1,000" as 1000 in quantity, same as in price." | fixer, this phase, screen only |
| D-2 | "Yes, "Large quantity, sure?" must name the item." | fixer, this phase, screen only |
| D-3 | "Yes, the waste reason "Other" must have a note." | fixer, this phase, screen only |
| D-4 | "Yes, past sheets open any time, even before the next day is started." | fixer, this phase, screen only |
| D-5 | "Yes, name transfer in on the "Used =" line." | fixer, this phase, screen only |
| D-6 | "Do not round silently. Refuse 2.5 eggs and say whole pieces only. Half a dozen is fine, it is 6 pieces." | fixer, this phase, screen only |
| D-7 | "Other words: say the last night has no sheet, so there is no opening count. "First sheet" only for the real first one." | fixer, this phase, screen only |

None of D-1 to D-7 needs a hub change. The hub change of this phase is P1-32 alone. Suggested order: P1-32 with D-4 (the same page state), then D-1, D-3 and D-6 (the same form checks), then D-2, D-5 and D-7.

### Fixer's notes for the lead

- The one hub change is P1-32 (`inventory-day.ts`, the default day). No event, permission, migration or error code changed.
- Tests whose expectation changed with the spec: `day-view.int.test.ts` (§6.6, P1-32); in `CloseSection.test.tsx` the words of a refused half piece (D-6) and of `baseline` on a row (D-7).
- P1-37: on the Urdu screen the boxes for words are 62 px high (56 before) and their text is 16 px (18 before); English is as approved.
- D-1: a number whose first comma group begins with 0 ("0,500") is refused too: it is more likely a half than 500.
- `vitest related` with a change in `i18n/en.ts` runs 471 test files (9 minutes on the server).

## Later (one line each, not now)

- **Small round, no page jump at all while an alert card shows on Manager tools (QA's wish at P9-54):** QD-13 (approved) makes room for the card; the card stands in that room now. Another way is a new decision.
- **Small round, looks left of P9-50:** the delivery board: a green button and a D card cut at the edge in the load sheet, time labels close to each other; the drawer label against its amount; "Rs" and its amount on two lines in the safe request at 390; the Pass's red strip at 390; "1" beside a plural word.
- **Small round, words with the hub off (older):** the desk opened with the hub off says "0 · Rs 0"; Suppliers says "may not be saved" though nothing was being saved. **And:** 1,250 kg is refused with "Check the fields" and no limit named.

- **MINOR, older (QA's question, lead 2026-12-31):** closing the day from the hub admin's Live stock does not ask about dishes still in the kitchen; the staff app's Close the day has a tick for them (05 v1.0.76 QA17-19). The hub's own refusals (open shifts, unbilled orders) hold on both.
- Owner app: after a session that ended by itself, signing in again as the same person shows the branches as "…E9Q6" until a reload (PS8-02, old).
- **Release step for 7A (the runbook, before any install):** the cloud first, then the hubs; after a hub's update save any change under People, and set "Never allow: Manage suppliers" only after that (01b §5.1c).
- **01b, from QA of Phase 6:** when the owner answers prices for some minutes, "Branches and settings" says the hub has not taken the latest changes, though it took every one: the words should look at the age of the oldest change not taken.

- "Money trail" and "Closed days" (05, Manager tools) scroll sideways on a phone: tables of many columns at 390 px. They need a phone layout of their own, so a design first. Seen while fixing P4-09; older than 08e. The other Manager tools pages fit at 390 and 800 px.
- Count (after the trial, owner decision): the unit of a count starts on the last unit used on that tablet, so 463 eggs typed on "dozen" are 5,556. The trial plan tells the staff to look at the unit.
- 07 (owner D-8): over several days the owner app weighs each day's recipe percentage by its whole revenue, the delivery charge included; exact for one day, a fraction of a point off over several. Needs a food-only revenue in the day document.
- **Phases 5 and 7** (owner, 2026-12-27): a delivery that was refused because its day ended, and was already in that night's count, must not be entered again. Then its bill is recorded nowhere: 20 kg at Rs 700 is Rs 14,000 missing from cost and khata. There must be a way to record the bill without adding stock.
- 08 (P4-01): an item made "Count daily" in the middle of a day could say "from tomorrow" on the count page instead of counting in "N of M" (needs a field of `inventory-day` and a new text).
- App-wide, its own task (owner, 2026-12-26): on a phone the empty alert band takes about a third of the screen, so Count shows one item at a time. The owner wants the band thin when there is no alert.
- 10: a stop of the hub can take up to 30 s when a browser holds a connection it never used (Node waits for it; the launcher then ends the hub; no data is lost).
- Seen by Chrome QA in Phase 3, no bugs of this phase: the count's unit starts on the last unit used on that tablet, so after eggs were received in dozens a count of 463 typed there means 5,556 (as S1a-5 says); after only an amount in a recipe changed, the next sheet can show one small difference (E3-6).
- Seen by Chrome QA outside Inventory: owner app, Recipes list on a phone: "Version 1" lies over the dish name and price; Stock items list: the "A-item" tag looks like a box to type in; after a fresh sign-in the Dashboard names branches "...VEVJ"; hub admin, Food cost is blank when its sign-in has run out, until a reload.
- Urdu to confirm: "کم از کم 1 کلو کم استعمال ہوا" has "کم" three times, right but slow to read.
- Before the first owner who has only one branch: which rows of `GET …/stock-items/:id/inventory` (`prices`, `menu_cost`) that owner sees; today all of them (08a §12.4, QA P6-09).
- Hub admin: the first page, Screens and phones, Signed in now and Locked are in English; their words are in the hub's own list (`apps/hub/src/lib/strings.ts`). Meant so for now (lead, 2026-12-31).

**The buyer's details, the owner's decision, 2026-12-31, in the lead's chat:** the form is not mandatory; the cashier, the takeaway counter and the order taker may skip it by default, without an approval (an owner can take the right away or let it ask); the amount above which it shows is a setting of the branch, because the government may change it (30,000 or 100,000). Do not ask it again.
