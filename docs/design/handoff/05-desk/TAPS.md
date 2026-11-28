# Tap counts — today vs this design (kiosk 1920×1080)

"Today" is counted from the code on `lane-02b-tk/qa1-final-flat` (`features/billing/*`, see `FEATURES-AUDIT.md`); "after" from the frames. A tap is a touch or click; typing (digits, letters) is counted apart. Counts start with the Cash desk already open (add 1 for the tab from another screen, both before and after).

| # | Journey | Today | After (touch) | After (keyboard) | Saved |
|---|---|---|---|---|---|
| 1 | **Dine-in table pays cash**, customer at the counter: "table 7" | 6 taps + 4 digits (row · Cash · Cash given · Add payment · Close bill · Next bill), 3 screen changes, change only after Add | **4** (row · Cash · Rs 10,000 note · Paid), 0 screen changes; next bill = Enter | `7` ⏎ `C` `10000` ⏎ ⏎ | −2 taps, −3 screens, change visible while counting |
| 2 | **Takeaway pay-at-pickup, card + code** | 6 + ref (row · Card · ref field · Add · Close · Next) | **3** + 6 characters (row · Card · Paid) | `57` ⏎ `K` code ⏎ | −3; the cash queue keeps moving while the machine is out |
| 3 | **Table splits 3 ways, cash + card + cash** | ≈18 + digits + ref (row · Split · Equal · + · Save · 3 × [mode · field · Add · Close] · Next); middle changes in toasts | **12** (row · Split · 3 · Split into 3 · [Cash · note · Paid] · [Card · Paid] · [Cash · note · Paid]) + code | `S` `3` ⏎ then per person `C`/`K` amount ⏎ | −6; every person's change shown, last person takes the remainder |
| 4 | **Discount needing a manager** | cashier ≈4 + digits, then the bill (and often the cashier) waits; manager: inbox item that does nothing (audit) | cashier **4** + digits (Discount · Percent · reason · Ask) and moves on to the next bill; manager **2 + PIN** on own phone (Approve · PIN) | `R` for round-off | 0 idle time; round-off **2** taps with no manager when the owner sets a limit (G-9) |
| 5 | **Shift close with a cash difference** | ≈4 (shift icon · My shift · counted field · Count and close) + **a calculator off-screen**, reason optional | ≈**10** (My shift · 7 note rows · Count done · reason · Close) + digits, no calculator | Tab through rows, digits, ⏎ | more taps, but no off-screen maths and a reason for the owner |
| S | **Start of day** (open shift; day already started by a manager) | Cash desk: no prompt; find My shift (≈2) · float · Open = ≈3 | **2** (Rs 5,000 chip · Open shift) on the desk itself | `5000` ⏎ | −1, and impossible to miss |
| E | **End of day** (1 open shift, 1 difference, 3 unpaid orders) | Manager tools · Close day · Close → blocked → fix (other screen) → back → Close → blocked … ≈ 12+ across 3–4 tries | Manager tools · Close the day… · Close this shift (count) · Carry to tomorrow · reason · Carry · (difference answered on phone) · type CLOSE · Close day ≈ **8** + typing, one screen | — | −4+, no guessing |
| 6 | **Reprint a receipt for a paid bill** | not possible after leaving the bill | **3** (Paid today · row · Print again) | `/` `419` ⏎ `P` | from impossible to 3 |
| 7 | **Ice from the market (petty cash Rs 400)** | ≈6 (person menu · My shift · Petty · kind · category · amount · Save) | **3** + digits (Petty cash · Ice · Take out) | — | −3 |
| 8 | **Rider back with cash for 6 orders** | not possible | **2** + amount (rider · Settle) | — | from impossible to 2 |
| 9 | **Customer pays by wallet on the static QR** (OA-1) | not possible (card machine or cash only) | **3** + reference (row · QR · Paid); the manager ticks it later (1 tap each) | `7` ⏎ `−` ref ⏎ | no card-machine queue for wallet payers |
| 10 | **Customer shows the check bill at the counter** (scan-to-open, O1) | find the row by eye, tap (1) | **0** (scan) | scan | ≈3–5 s per bill in a rush |
| 11 | **Cash drop when the drawer is over the limit** (O13) | not prompted; petty cash at best | **3** + amount (Cash drop · Rs 50,000 chip · Drop) + manager on phone | — | logged, blind count kept |
| 12 | **Add service charge on a dine-in bill** (R2-2) | not possible at the desk (config only); removing it = More → Remove → wait for a manager | **1** (＋ Add service charge) | — | manager not needed; logged |
| 13 | **Customer returns one item from a paid bill** (R2-3) | ≈9 + wait (Paid today row · Reopen · reason · Ask · wait · open bill · remove item · reason · close · give back) | **5** + wait + **1** (row · Return an item · + on the line · reason · Ask · … · Gave back) | — | −3 taps, one approval instead of two steps |
| 14 | **Find a takeaway by phone** (R2-5) | not possible at the desk | type the last 4 digits, ⏎ | `8812` ⏎ | — |
| 15 | **Undo my own cash payment within 2 min** (DG-5) | Remove payment sheet + reason (no rule) | **1** (Undo · 1:22 left) | — | any later / card change asks a manager |

Numpad note (OA-3): journey 1 on a numpad is `7` ⏎ `/` `10000` ⏎ — method first, always.
