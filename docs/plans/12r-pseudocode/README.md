# 12r Rider App: pseudocode

Between the spec (`docs/specs/12r_Rider_App_Spec_v0.12.md`) and the build plan. If they disagree, the spec wins and this is corrected.

| File | Build steps | What |
|---|---|---|
| [`door-money.mjs`](door-money.mjs) | 2, 3, 5a – 5c | **Runnable.** Every event, fold and command that touches door money, on the spec's own SQL, and random evenings that check it |
| [`01-hub.md`](01-hub.md) | 1 – 9 | The rest of the hub, by file |
| [`02-counter-screens.md`](02-counter-screens.md) | 11 | RiderSettle, returns, manager's card |
| [`03-rider-app.md`](03-rider-app.md) | 12, 13 | Clock, queue, trip, service, screens |
| [`04-tracking-relay-map.md`](04-tracking-relay-map.md) | 15 – 18 | Position, relay, map |

## The runnable part

```
node docs/plans/12r-pseudocode/door-money.mjs 20000        # 20,000 random evenings
node docs/plans/12r-pseudocode/door-money.mjs 0 177        # one evening, step by step
```

It keeps the truth (who paid, ate, holds cash) beside the hub. At the end of each evening:

1. every customer paid one fair price for what he ate, and nothing for what he did not;
2. each rider holds exactly what the books say he still owes;
3. each drawer holds exactly the expected cash;
4. rebuilding every table from the events gives the same rows;
5. every real payment number counts somewhere, and no door payment is left `live`.

**Result (2026-12-29):** the fixed cases are right; 0 wrong in 80,000 evenings on fresh seeds. To see whether it can fail at all, 20 rules were broken on purpose, one at a time: all 20 were caught (8 of the first 14 only after the fixed cases were added). Half the evenings have 2.5 times as many mistakes; none of this is a real-life rate.

**Not in it:** floats, 05's real bill (tax, splits, comps), returned food, the closed-shift lines (only their columns), the picture, two dishonest people together, a cashier who ticks with another order's real number, extra cash nobody can name, two desks at the same second (the hub's writer runs one command at a time). Parts 01 – 04 are text: read against the code, not run.

## Gaps found while writing it (all in spec v0.9)

The five in bold cost somebody money.

| # | Gap in v0.8 | Example | Fix |
|---|---|---|---|
| **P-10** | Extra cash could only go back to the **rider** | Omar pays JazzCash, then cash on the second trip; the cash comes in as "extra". Nobody could give Omar his money | The manager answers whose cash it was |
| **P-12** | A payment marked *not received* still counted as "the order is paid" | The second trip's payment is false, the first trip's is real: it was refunded as "paid twice", Omar ate free and Owais owed Rs 1,740 | *Received under another number*; a false payment covers nothing |
| **P-11** | An earlier trip's payment could be ticked without asking the second rider | Bilal's Rs 1,740 cash for D12 disappears into D13's | The cashier must ask |
| **P-6** | A payment taken off a reopened bill left the rider's charge standing | Owais pays the bill again **and** owes Rs 1,740 | It lifts the charge |
| **P-9** | No link between a settle and its cash payment | The hub cannot tell the rider's cash from cash taken later at the desk | `payment_id` |
| P-8 | One number could be ticked twice in one settle | D12 and D13 on the same JazzCash message | Refused |
| P-1, P-2 | An approval cannot write, only return events with its `alert_id` | "The number moves on approval" would crash | The number stays; the event names the approval |
| P-3 | The manager's answer can only carry `book_as_owed` today | "Whose cash?" could not be sent | Row K-2 |
| P-4 | A command has one permission; #17 needed two | – | #19 `ResolveDoorPayment` |
| P-5 | The Delivered fold ignores a came-back order; one place cancels without `setState` | "It was delivered after all" would do nothing | Named in the fold |
| P-7 | A charge made **and** taken off after a shift closed would show as a minus | Sana's closed shift shows −Rs 1,580 | Both times cleared |
| P-13 | RiderSettle cannot send "0 cash" (already so today) | A rider with no cash cannot be settled | "He has no cash" |
| P-14 | The shift's "written off" would count a rider's payment debt as a short | – | `kind = 'short'` |
| P-15 | The customers projection has no `CustomerArchived` fold | – | Row C-1 |
| P-16 | The phone never learns its tenant and branch | No command could be sent | In the pairing answer |
| P-18 | No id for the new ledger moves | A rebuild would differ | The event's id |
| P-19 | The customer's "too much" after a rider's return asked for the number again | Omar's Rs 200 could not be given back | Not asked again |
| **P-20** | "Received under another number" took the money of an earlier trip without asking about cash | Omar paid Owais by JazzCash, then Bilal Rs 1,740 in cash; Bilal's false JazzCash was ticked. The manager finds Omar's: Bilal keeps the cash (`door-money.mjs 0 12682`) | The manager asks as the cashier does; if he took cash, Not received → Rider, and #17 returns Omar's payment by row 8's question |
| P-17 | The hub forgets a `command_id` after 7 days | A tap sent on day 8 | No change: the state rules answer "same" |
