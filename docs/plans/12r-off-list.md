# 12r: old faults that are repaired for everyone (SW-5, 12-Q71)

With the rider app switched off the counter works as on `main`, except these lines. Each was wrong on `main` too.

**The owner's line (12-Q72, 2026-12-31): a repair makes an existing screen do what its spec already says. Anything new, a changed rule too, goes behind the switch; when in doubt it is new.** So every line here names the section of `main`'s spec that the screen did not follow. To do (fixer, with the switch):

1. Two columns more: "`main`'s spec" and "PAISA" (yes when it can change an amount, a drawer or a bill), and the test's name.
2. The list is not complete: go through the whole difference `origin/main...lane` in the counter, delivery, kitchen, Pass, manager, customers, devices, reports and papers. Every difference that shows with the switch off is a line here or goes behind the switch.
3. Lead's ruling on lines below: **R-41 comes out** (the Customers page is new, it is behind the switch). **R-73 goes behind the switch** (a refusal that stays and names the rider is a changed rule, 12 v1.10 R-2). The **R-38** lines "every width": only what was cut or lay on each other is a repair; another arrangement of the bags is new.
4. A last column in simple Hinglish, one short line, for the owner. The lead reads it before he gets it.

| Finding | Where | Before | Now |
|---|---|---|---|
| R-68 | Close the day on a phone or an upright tablet, card slips | The box for the slip's total, Save and "Short" stood outside the screen | The row breaks into lines, all of it can be seen and tapped |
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
