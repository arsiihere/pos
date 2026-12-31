# 12r: old faults that are repaired for everyone (SW-5, 12-Q71)

With the rider app switched off the counter works as on `main`, except these lines. Each was wrong on `main` too.

**The owner's line (12-Q72, 2026-12-31): a repair makes an existing screen do what its spec already says. Anything new, a changed rule too, goes behind the switch; when in doubt it is new.** So every line here names the section of `main`'s spec that the screen did not follow. To do (fixer, with the switch):

1. Two columns more: "`main`'s spec" and "PAISA" (yes when it can change an amount, a drawer or a bill), and the test's name.
2. The list is not complete: go through the whole difference `origin/main...lane` in the counter, delivery, kitchen, Pass, manager, customers, devices, reports and papers. Every difference that shows with the switch off is a line here or goes behind the switch.
3. Lead's ruling on lines below: **R-41 comes out** (the Customers page is new, it is behind the switch). **R-73 goes behind the switch** (a refusal that stays and names the rider is a changed rule, 12 v1.11 R-2). The **R-38** lines "every width": only what was cut or lay on each other is a repair; another arrangement of the bags is new.
4. A last column in simple Hinglish, one short line, for the owner. The lead reads it before he gets it.

| Finding | Where | Before | Now |
|---|---|---|---|
| R-68 | Close the day on a phone or an upright tablet, card slips | The box for the slip's total, Save and "Short" stood outside the screen | The row breaks into lines: the box, then Save with "Short" or "Matches" beside it (`main`'s spec: 05 v1.0.90 QA25-11). Test: `05-desk-qa19` R-68, `05-manager-qa25` |
| R-26 (2) | Cash desk, giving back the money of a paid delivery that came back or was cancelled | "Why?" said `delivery_came_back` | "Why?" says "Delivery came back", or "Delivery cancelled" |
| R-71 | Manager tools (To verify, Money trail, Activity log, Day close, every page) while a notification stands on the screen | The page became 500 px narrower and its buttons moved, though the notification stands at the bottom left | The page keeps its width, no button moves |
| R-38 | Delivery board under 1,100 px or on an upright tablet | The tabs did nothing, "Ready to go" was out of the screen: nobody could be sent | One column at a time, the tab chosen shows it; bags, times and tab words are whole |
| R-38 | Delivery board from 1,100 to 1,500 px (tablet, small counter) | The columns were cut or lay in a corner, the time labels over each other | The three columns share the width; fewer time labels, none over another. |
| R-49 | Delivery board, a card with a long customer name | The name ran out of the card and "3 items" was gone | The name ends in "…", "3 items" is always whole |
| R-54 | Cash desk in Urdu, the message in the pay column | The letters were cut below the line | Whole, one line or two; on a low screen the gaps in the column are 1 px smaller, in Urdu only |
| R-41 | Customers, the search field | "Name, or at least 4 digits of the number", though only the first digits find | "Name, or the first 4 digits of the number or more" |
| R-38 | Delivery board, every width: Ready to go | "Back for 272 min" was cut | The words wrap (the groups' width by the number of bags is behind the switch) |
| R-38 | Delivery board, every width: On the road | A time label half behind the time now, two labels touching, the leaving time behind an order | Such a label is left out; the leaving time stands under the order |
| R-38 | Delivery board on an upright tablet: the top bar | The alerts line lay under the first tab | It stands in the person menu, as on the Pass |
| R-73 (behind the switch since part 3, comes out) | A Send that was refused, or that the hub did not answer | The message went away after 4 seconds; "D230 cannot go: already on the road" did not say with whom | It stays until it is tapped away (another message shows over it for its seconds); "D230 cannot go: it is on the road with Bilal" |
| R-38 | Delivery board, On the road, every width | A delivered order with its tick (or an order carried from an earlier day) lay partly under the next one | Orders stand beside each other; when the line has no room for all of them they stand in a row, as before |
| R-38 | The Pass on a tablet: the person menu | The alerts line was nearly white on white | It has the menu's dark text |
| 12r 3.x (building DP-5) | The settle, an order paid at the door by a wallet whose tax rate is not the cash rate | To check with R-OFF: `main` closes the bill with its cash total, so such an order may be refused | The bill is closed with the total of the method it was paid by. `main`'s spec: 12 v1.7 S-12. **PAISA** |
| R-12 | The delivery's panel, Cancel of an unpaid delivery that came back | The window was empty: the order could not be cancelled | Its dishes are listed, the void takes the order. `main`'s spec: 12 v1.7 D-5. **PAISA**. Test: `12-delivery-c.spec.ts` c3 (switch off) |
| R-39 | Void or remove, two of a dish the kitchen has as two parts | "Off the bill" named the money of one part only | The money of every part. `main`'s spec: 02b STAB-5; to check with R-OFF. **PAISA** |
| R-30 | Cash desk, a paid bill reopened (for example for a wrong payment type) | "Nothing left" and Close only: the wrong payment was not shown and could not be taken off | The payments are listed with Remove, which asks a manager; a refusal is said there. `main`'s spec: 05 v1.0.56 L4. **PAISA** |
| R-33 | To verify and Close the day, "Matched" on one's own payment | Refused with "Only an owner of every branch can change this." | Refused with "Someone else must check your own payment". The rule is the same. `main`'s spec: 05 v1.0.41, VerifyPayment (`own_payment`) |
| R-34 | Today so far (X), the printed paper | The paper left out the riders, what is open of deliveries and the wallets to verify, though the screen had them | The paper has the same lines as the screen. `main`'s spec: 05 v1.0.102 DZ-1. No sum changes |
| 12r DP-12b (building) | A shift already closed, a wallet payment marked "Not received" before the close and answered "Matched" after it | The closed shift's difference changed afterwards. Only from the hub's code, `main`'s screens hide the buttons after an answer; to prove with R-OFF | The closed shift stays; the change is a line "after close". `main`'s spec: 05 v1.0.57 P8 (a closed shift never changes). **PAISA** |
| 12r AU-1 (building) | The activity log, a rider's settle | Nothing in the log: a settle left no row | A row "rider settled" with the rider's name and the amount, old settles too. `main`'s spec: 04 v1.0.15 AU-1. No sum changes. Test: `rider-app-off-evening` |

Behind the switch since part 3b (off = `main`'s screen, so no line above): Close the day's row of a wallet payment with bill, number and rider (R-60), the Money trail's own line "Not received" and the count by the answer that stands (R-35), the activity log's 7 rider app actions in the filter, the order and the rider on its older rows and in its CSV (R-11), the "tapped" time (R-14), Devices and the pairing page without the kind "rider", the Customers page, the counter's own settle behind an open bill (R-57). What a door payment left behind keeps its own words after the switch goes off (SW-4).
