# 12r: old faults that are repaired for everyone (SW-5, 12-Q71)

With the rider app switched off the counter works as on `main`, except these lines. Each was wrong on `main` too.

**Approved by the owner, 2026-12-31 21:08 (12-Q73):** "Yes, the repairs list (12r-off-list.md) is OK, the PAISA lines too. When 08e is on main, QA is clean and the full CI is green, merge the rider app into main, switched off. No need to ask me again, unless a new line that changes money comes onto the list." A new line here that is PAISA goes to him before the merge.

**The owner's line (12-Q72, 2026-12-31): a repair makes an existing screen do what its spec already says. Anything new, a changed rule too, goes behind the switch; when in doubt it is new.** So every line here names the section of `main`'s spec that the screen did not follow. To do (fixer, with the switch):

1. Two columns more: "`main`'s spec" and "PAISA" (yes when it can change an amount, a drawer or a bill), and the test's name.
2. The list is not complete: go through the whole difference `origin/main...lane` in the counter, delivery, kitchen, Pass, manager, customers, devices, reports and papers. Every difference that shows with the switch off is a line here or goes behind the switch.
3. Lead's ruling, done: R-41 and R-73 are out (behind the switch). Of **R-38** only what was cut or lay on each other is here.
4. In simple Hinglish, one short line each, for the owner: written, at the end of this file. The lead reads it first.

**With 08e on `main` (rider/with-08e):** 08e repairs a part of R-38 itself (12 v1.6 §8, its P9-45 and P9-55): the tabs on an upright tablet and a phone, and the counter under 1,500 px. That part is then `main`'s and no repair of ours; ours is what is left: one column under 1,100 px, the shared width from 1,100 to 1,500 px, the time labels, the top bar, the menu's colour. No line with money is new.

| Finding | Where | Before | Now |
|---|---|---|---|
| R-68 | Close the day on a phone or an upright tablet, card slips | The box for the slip's total, Save and "Short" stood outside the screen | The row breaks into lines: the box, then Save with "Short" or "Matches" beside it (`main`'s spec: 05 v1.0.90 QA25-11). Test: `05-desk-qa19` R-68, `05-manager-qa25` |
| R-26 (2) | Cash desk, giving back the money of a paid delivery that came back or was cancelled | "Why?" said `delivery_came_back` | "Why?" says "Delivery came back", or "Delivery cancelled". `main`'s spec: 12 v1.7 D-6 names the reason, no line says how it is shown. Stays on (12-Q73). Test: `desk-qa24` R-26 |
| R-71 | Manager tools (To verify, Money trail, Activity log, Day close, every page) while a notification stands on the screen | The page became 500 px narrower and its buttons moved, though the notification stands at the bottom left | The page keeps its width, no button moves. `main`'s spec: 05 v1.0.55 QA5-11 ("nothing moves under the finger") |
| R-38 | Delivery board under 1,100 px or on an upright tablet | The tabs did nothing, "Ready to go" was out of the screen: nobody could be sent | One column at a time, the tab chosen shows it; bags, times and tab words are whole. `main`'s spec: 12 v1.7 §8, Delivery board ("tablet landscape and portrait tabs"). Test: `12r-board` |
| R-38 | Delivery board from 1,100 to 1,500 px (tablet, small counter) | The columns were cut or lay in a corner, the time labels over each other | The three columns share the width; fewer time labels, none over another. `main`'s spec: 12 v1.7 §8, Delivery board ("tablet landscape") |
| R-49 | Delivery board, a card with a long customer name | The name ran out of the card and "3 items" was gone | The name ends in "…", "3 items" is always whole. `main`'s spec: 12 v1.7 §8, Delivery board; no line on long names. Stays on (12-Q73). |
| R-54 | Cash desk in Urdu, the message in the pay column | The letters were cut below the line | Whole, one line or two; on a low screen the gaps in the column are 1 px smaller, in Urdu only. `main`'s spec: 05 v1.0.55 QA5-11 (a message's place holds two lines). Test: `05-desk-qa26` |
| R-38 | Delivery board, every width: Ready to go | "Back for 272 min" was cut | The words wrap (the groups' width by the number of bags is behind the switch). `main`'s spec: 12 v1.7 §8, Delivery board; no line on cut words. Stays on (12-Q73). |
| R-38 | Delivery board, every width: On the road | A time label half behind the time now, two labels touching, the leaving time behind an order | Such a label is left out; the leaving time stands under the order. `main`'s spec: 12 v1.7 §8 ("rider lanes with stops and back-by"). Test: `axis.test` |
| R-38 | Delivery board on an upright tablet: the top bar | The alerts line lay under the first tab | It stands in the person menu, as on the Pass. `main`'s spec: 12 v1.7 §8 ("portrait tabs") |
| R-38 | Delivery board, On the road, every width | A delivered order with its tick (or an order carried from an earlier day) lay partly under the next one | Orders stand beside each other; when the line has no room for all of them they stand in a row, as before. `main`'s spec: 12 v1.7 §8 ("rider lanes with stops") |
| R-38 | The Pass on a tablet: the person menu | The alerts line was nearly white on white | It has the menu's dark text. `main`'s spec: no line on the colour. Stays on (12-Q73). |
| R-12 | The delivery's panel, Cancel of an unpaid delivery that came back | The window was empty: the order could not be cancelled | Its dishes are listed, the void takes the order. `main`'s spec: 12 v1.7 D-5. **PAISA**. Test: `12-delivery-c.spec.ts` c3 (switch off) |
| R-39 | Void or remove, two of a dish the kitchen has as two parts | "Off the bill" named the money of one part only: Rs 1,500 for two of Rs 1,500 (its test on `main`'s code) | The money of every part: Rs 3,000. `main`'s spec: 02b STAB-5. **PAISA**. Test: `void-sheet` R-39 |
| R-30 | Cash desk, a paid bill reopened | `main` lists the payments with Remove itself since PR #759. It also said "is removed at once" where a manager is asked, and a refused Remove gave no reason there (our test on `main`'s code) | The hint stands only where it is true; a refused Remove or Close says why in that column. `main`'s spec: 05 v1.0.56 L4. Test: `desk-reopened-paid` |
| R-67 | Riders, a rider's old short: Repay and Write off, when the hub's answer is lost | "Something went wrong", and the next tap went out under a new number: the hub could book the same repayment or write-off twice (our test on `main`'s code) | "No answer from the hub — try again", the amount stands still, and the next tap sends the same move, booked once. `main`'s spec: 12 v1.7 §6.1 #9, #10 (`repayment_id`, `write_off_id`: one number for one move). **PAISA**. Test: `desk-riders` R-67 |
| R-86 | A manager answers a rider's short (phone, inbox, desk) | The card said only "Other": the note the cashier had to write was not shown. On a phone the words of the two approve buttons ran over their edge in Urdu | The note stands on the card, for the people who may answer. The words wrap; "Say no" has its own row. `main`'s spec: 12 v1.7 §8 H4-m15 ("`note_now` shown") and test 29. **PAISA** (no amount changes; the manager decides on money by it). Tests: `rider-app-off` R-86 (switch off), `variance-reason` R-86, `12r-settle` P-13 |
| R-48 (owner, 2027-01-01 02:16: "if a tap can land on the wrong note and change the counted cash, repair it now") | A rider's settle, "Count notes", the window of the switch off | After the first note the window grew ("Why short?", a hint) and its note rows moved: the next tap could count another note | The window keeps its place while she counts, no row moves. `main`'s spec: 05 v1.0.55 QA5-11 ("nothing moves under the finger"). **PAISA** (the counted cash). Test: `12r-counter.spec.ts` R-48, app off, en and ur |
| R-88 | A manager opens a request (phone, inbox, desk) and the read of its note got no answer: no network, or let go at the sign-in | The note stayed away until the app was opened again: the card looked as if there were none. Every kind with a note: a cash difference, a return, a removed payment, petty cash, a rider's short. On a shared device the next person got what the first one had read | The card reads again by itself (after 1, 2, 5, then every 10 seconds, while it is open), and each person reads for themselves. No new words, no other sum. `main`'s spec: 12 v1.7 §8 H4-m15, 05 v1.0.56 L3. **PAISA** (no amount changes; the manager decides on money by it). Tests: `request-facts-again`, `request-facts` R-88 |
| R-33 | To verify and Close the day, "Matched" on one's own payment | Refused with "Only an owner of every branch can change this." | Refused with "Someone else must check your own payment". The rule is the same. `main`'s spec: 05 v1.0.41, VerifyPayment (`own_payment`) |
| R-34 | Today so far (X), the printed paper | The paper left out the riders, what is open of deliveries and the wallets to verify, though the screen had them | The paper has the same lines as the screen. `main`'s spec: 05 v1.0.102 DZ-1. No sum changes |
| BD-5 | Cash desk on a screen as narrow as a phone (480 px and less): a delivery above the buyer's amount in the settle, and the buyer's form in Urdu | "Add buyer" stood out of its box; the Urdu "Skip" ran off the screen | Both are whole. The spec: 05 v1.0.114 BD-5 ("on the screen itself at 390"). No amount. **New after 12-Q73, for the lead.** Test: `12r-settle` BD-5, `05-buyer-places` |
| R-85, second half (owner, 2027-01-01 02:16: "repair … if an amount is wrong or hidden") | The day report, on paper and on the screen of a closed day | A slip total typed Rs 50 short, with a reason, stood nowhere after the close | Three more lines, only on a day with a card difference: slip total, our total, Short or Extra. The spec: 05 v1.0.119 CD-1. An amount is shown, none is changed. |
| 12r AU-1 (building) | The activity log, a rider's settle | Nothing in the log: a settle left no row | A row "rider settled" with the rider's name and the amount, old settles too. `main`'s spec: 04 v1.0.15 AU-1. No sum changes. Test: `rider-app-off-evening` |

Behind the switch since part 3b (off = `main`'s screen, so no line above): Close the day's row of a wallet payment with bill, number and rider (R-60), the Money trail's own line "Not received" and the count by the answer that stands (R-35), the activity log's 7 rider app actions in the filter, the order and the rider on its older rows and in its CSV (R-11), the "tapped" time (R-14), Devices and the pairing page without the kind "rider", the Customers page, the counter's own settle behind an open bill (R-57). What a door payment left behind keeps its own words after the switch goes off (SW-4).

Behind the switch since 2026-12-31, second look at every changed screen: in Repay and Write off a tap selects the whole amount (R-65), and a refusal names whose drawer it is (R-66). The reason of a manager's yes that the hub refuses on a delivery's bill (R-55, R-66): off = the general sentence, as on `main`. Test: `answer.test` SW-3.

Taken off the list after a test on `main`'s code and on ours, switch off: there is no difference.
- **RemoveServiceCharge on a delivery (R-55): no money in it, my line was wrong.** A delivery never carries a service charge, whatever the setting (12 v1.7 BL-7), so there is nothing to remove, and nobody can ask for it. `main` refuses with `SERVICE_CHARGE_NOT_APPLIED`; ours too while it waits, and with `DELIVERY_BILL_FROZEN` once it is out or delivered. Only the code of the refusal differs, and no screen offers the button. A request that is open also keeps the delivery from leaving. The guard itself, on rows put there by hand, asked and approved: `rider-app-off`, two tests.
- A closed shift and a wallet payment "Not received" before the close, "Matched" after it: ours does what `main` does, the shift's figure goes back to 0. Only a door payment keeps the closed shift as it was. So the old fault against 05 v1.0.57 P8 is still there for every other wallet payment; only the hub's code can do it, `main`'s screens hide the buttons after an answer. Not repaired here. Test: `rider-app-off-closed-shift`.
- The settle of an order paid by a wallet with another tax rate than cash: the same bill, the same total (`rider-app-off-evening`, 16 % and 5 %).

The lead's questions of 2026-12-31:
- **The activity log's order and rider on the older delivery rows:** behind the switch at the hub (14f75b354), so off on the screen and in the CSV. The rider app's own rows, and a rider's settle, always name them.
- **The reopened day's rider moves** (`delivery-report.ts`, MOVES): from the code, no difference. Without a door payment there are only the kinds `repaid` and `written_off`, their sums are read as on `main`; the added NOT EXISTS is for moves with an event of their own (covered, lifted, returned), which only door payments write.
- **New keys in answers, only added:** `rider-cash` (trip_id, rider_said, extra_minor, door_payments, phone_has_trip, owed, give_back, came_back.trip_id / bag / cash_due_minor, receivables.kind), `delivery-board` (delivered_at), `audit-log` (carried_by, stands, owed_back_minor, happened_at in detail_json). `rider-app-off-evening` names each one and fails on any other.

## For the owner, in simple Hinglish (the lead reads it first)

Rider app OFF ho, tab bhi yeh purani ghaltiyan theek rahengi. Baqi sab `main` jaisa hai.

**Paise wali lines (PAISA)**
- R-12: Delivery wapas aayi aur paise nahi mile: ab Cancel mein dishes nazar aati hain aur order cancel ho sakta hai. Pehle window khali thi.
- R-39: Ek dish ke 2 hatao: ab dono ke paise dikhte hain (Rs 3,000). Pehle sirf ek ke dikhte thay (Rs 1,500).
- R-48: Rider ke note ginte waqt buttons ab apni jagah se nahi hilte. Pehle pehla note dabane ke baad hil jate thay, aur agla tap ghalat note par lag sakta tha.
- R-85: Agar card machine ki slip aur hamara total alag ho, to din ki report par ab yeh farq likha aata hai (slip, hamara total, kam ya zyada). Pehle din band karne ke baad kahin nahi dikhta tha. Koi raqam nahi badalti.
- R-67: Rider purana udhaar wapas de aur hub ka jawab na aaye: dobara dabane par ab wohi ek entry jati hai. Pehle do baar likhi ja sakti thi.

**Report aur log (koi raqam nahi badalti)**
- R-86: Rider ke paise kam hon aur cashier note likhe: ab manager ko woh note nazar aata hai. Pehle sirf "Other" likha aata tha.
- R-88: Manager request khole aur network ek lamha chala jaye: ab note khud aa jata hai. Pehle app dobara kholni parti thi.
- R-34: "Today so far" ke paper par ab wohi lines hain jo screen par hain: riders, open deliveries, wallet payments.
- AU-1: Rider ka hisaab ho jaye to Activity log mein ab uski line aati hai. Pehle nahi aati thi.

**Sahi message**
- R-30: Paid bill dobara khola aur payment hatana mana ho gaya: ab screen wajah batati hai.
- R-33: Apni hi payment ko "Matched" karo to ab likha aata hai ke koi aur check kare. Rule wohi hai, sirf message sahi hua.
- R-26: Paise wapas karte waqt wajah ab saaf lafzon mein hai: "Delivery came back". Pehle code nazar aata tha.

**Sirf screen ki shakal**
- R-68: Phone par Close the day: card slip ka box aur Save ab screen ke andar hain.
- R-71: Notification aane par manager ke page ke button ab apni jagah se nahi hilte.
- R-57: Cash desk par jo bill abhi band hua ho wo ab wapas screen par nahi aata. Pehle kabhi kabhi, hub ki khabar usi lamhe aane par, aa sakta tha.
- R-38: Tablet par delivery board ab poora nazar aata hai, tabs kaam karte hain, time aur orders ek doosre ke upar nahi aate.
- R-38: Pass ke menu mein alerts ki line ab parhi jati hai. Pehle safed par safed thi.
- R-49: Customer ka naam lamba ho to card se bahar nahi jata, "3 items" poora dikhta hai.
- R-54: Urdu mein cash desk ka message ab neeche se kata hua nahi hai.
