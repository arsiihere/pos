# Specs 20, 21, 22: the hostile reviews

Two rounds by two fresh reviewers, 2027-01-01, against the code of `main` at `364c2e8ea`. They read, they ran nothing. Their letters are kept here.

| Spec | Round 1 (v0.1) | Round 2 (v0.2) | v0.3 |
|---|---|---|---|
| 20 Prices | 3 major, 6 minor | 2 minor | answered |
| 21 Type change | 3 blocker, 11 major, 6 minor | 7 major, 2 minor | answered |
| 22 Ready food | 1 blocker, 8 major, 3 minor | 5 major, 2 minor | answered |

There was no third round: the answers to round 2 are the reviewers' own smallest fixes, and only the lead has read v0.3 since. Each major of round 2 becomes a failing test first in the build.

## The findings that changed a rule

| Finding | Answer |
|---|---|
| 20: saving for several branches wiped their own prices unseen | one save is one branch; "Copy to another branch" opens a draft there (P-2) |
| 20: the "prices changed" message compared two different totals | only the dishes of the round are compared (P-12) |
| 20: rounding fixed to two decimals | the currency's own unit (P-6) |
| 21 B1, N1: moved dishes lose the record of their order | `added_order_id`, `added_order_item_id` |
| 21 B2: cost of a remade dish wrong after a move | the chain of remakes moves as a whole |
| 21 B3, N2, N3: an emptied order looks alive in 59 files | it sets today's `cancelled_at`; the places that show or refuse a cancellation are listed |
| 21 M2, N4: eat, then "takeaway", saves the service charge | "Are these still in the kitchen?", checked by the hub (R-4) |
| 21 M7, N6: a reprint shows the old table | tickets are printed by the dish's present order |
| 21 M8, N5: delivery charge after a part leaves | worked out again, never falls because dishes leave (R-9) |
| 22.1, 22.2, A: undo and throw away left promises without food | promises are given back, the dishes planned again (K-5, K-13) |
| 22.5, B, C: food for 9 PM took pieces at 7 PM | "not for later" (K-8), one test in both places |
| 22.8, D: flour counted before the close looked missing, promised pieces counted twice | free pieces of the box are used flour at every moment (C-3) |
| 22.9, E: two dishes share one count | the switch only for a dish without a prepared item (K-2) |

Not followed: dropping "2 of 5" for a row that is one line (zone counter). The owner asked for it.

## Spec 23 v0.1, one hostile review (2027-01-02): 2 BLOCKER, 10 MAJOR, 3 MINOR, all taken in v0.2

| # | Found | Answer |
|---|---|---|
| 1 B | A dish's own value equal to the default was left out and lost to its category | E-5, §3 snapshot |
| 2 B | A new hub with an old snapshot fell from 140 to 125; no `config_version` in the migration | E-12 |
| 3 | The counters do not know the dish | E-11a |
| 4 | A second copy of "2 minutes" in `not-started-tick.ts` | E-11 |
| 5 | Two kinds of late alert; "off" not said for the pair | E-10 |
| 6 | A changed limit closed alerts as "done" | E-13 |
| 7 | The waiter's tile did not follow a new limit | E-13 |
| 8 | `dish_late_pct` still writable through the branch `PATCH` | E-12 |
| 9 | `hub_ready` does not exist yet | E-7 |
| 10 | Rights, version and lock of the save | E-9, §3 |
| 11 | Who writes the row for a new size | E-4 |
| 12 | `ready.*` in two places; 21 said the late times come with it | §3, 21 §5 |
| 13 – 15 | no cascade, one audit insert; "Press Start" off; less in B1 | §3, E-10, §2 |

## Spec 22 v0.4, one hostile review (2027-01-02): 4 BLOCKER, 10 MAJOR, 3 MINOR, all taken in v0.5

| # | Found | Answer |
|---|---|---|
| 1 B | `StockSet` as the first add of a new day wiped what was kept overnight | §4 Events: `StockSet` only for a box never counted |
| 2 B | "From the table" had no way into the box, and counted the food twice | §4 `source: 'returned'`, C-4 |
| 3 B | Another unit or switching off made food in the box vanish | K-2a "a box never changes under its food" |
| 4 B | The flour sum needed past states that nobody keeps | C-3: from the stock events |
| 5, 6, 11 | Batches were guessed: stopped, still good, food too old at the pickup | §4 "Batches are named", K-8 |
| 7 | "From the next day on" was not what the code does | K-2, `BusinessDayOpened.ready` |
| 8, 9 | Weighed dishes: three closed doors, and a count between order and weight | §4 Weighed dishes, C-3 |
| 10 | Sizes and changed recipes made flour out of nothing | C-1, C-3a: recipe of the batch |
| 12 | The close took Wednesday's cake away on Monday; "waste" missed given back pieces | K-15, §4 Close |
| 13 | "Sold out" could be got round with a note | K-9, K-8 |
| 14 | Cancelled in the middle of cooking: twice in the box | K-14 "when it is done" |
| 15 – 17 | last limit, the answers at the close, the tablets' mirror | K-12a, K-15, §4 Tablets |

## Spec 21 v0.4, one hostile review (2027-01-02): 3 BLOCKER, 9 MAJOR, 3 MINOR, all taken in v0.5

| # | Found | Answer |
|---|---|---|
| 1 B | The request could be answered by nobody: the frame asks the asker's own grant | §4 "The OK": `right_mode: 'roles'` |
| 2 B | An answer may not run the command | §4: `OrderChangeApproved` + before-commit hook |
| 3 B | Address and phone would have gone into the event log | §4: `order_change_drafts` |
| 4, 5 | The yes failed at any Start, and had no way for new numbers | R-23a "At the yes" |
| 6 | Small steps got round the amount | R-23a "Small steps count together" |
| 7 | PIN and device | R-23a "Who" |
| 8 | Served, taken back, then takeaway | R-4: always asked, and named in the log; a second OK was not added: the amount setting covers it |
| 9 | "The guest has it" was stored nowhere | R-4: marked served at once |
| 10 | "One bill" could be got round by "Change type" | R-4, `reason: 'one_bill'` |
| 11, 12 | Which requests block; what ends a request | R-16, R-23a "While it waits" |
| 13 | What a fall is | R-23a "The fall" |
| 14 | A mistake could not be taken back | R-25, `served_as` |
| 15 | "Staff chooses" in the preview; the parts of a deal | R-7, preview |

## Spec 24 v0.1, hostile review (2027-01-02)

20 findings against the code, all taken in v0.2. The heavy ones: a restart from the day-close checkpoint would have lost the dish or doubled the order (`reentry` by `isOrderInEngine`, exited order removed first); `ItemAdded` alone cannot rebuild a row; take back then Remove was a free way off the bill (T-6a); an `auto_done` station would have marked the dish done again; an archived Pass point; delivered cash orders; a queued "Served" after a new sign-in. Cut: several orders in one command, roles for the OK, search and filter. Dishes of an order paid before the food (T-1a): the owner said yes on the same day, v0.3.
