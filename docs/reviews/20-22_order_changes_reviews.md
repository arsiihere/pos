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
