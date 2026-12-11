# 07 · Owner View · Tap counts

**Before** = spec 07 v0.9.1 as written (FEATURES-AUDIT c). **After** = these frames. A tap is one deliberate touch or click. Scrolling and reading are not taps.

Each count starts where the owner lands:
- in the owner app: **Home** with 1 branch, **All branches** with several;
- on the hub page: the Home tab.

Hub desktop counts are for one branch (the hub is one branch).

| # | Journey | Before · phone (1 / 3 br) | After · phone (1 / 3 br) | After · tablet P / L (1 / 3 br) | After · hub desktop | How |
|---|---|---|---|---|---|---|
| J1 | **9 AM: how did yesterday go?** | 2 / 3 | **0–1 / 1–2** | 0–1 / 1–2 | 0–1 | The **Yesterday card** sits on top while today is new or quiet: the answer is readable with 0 taps, and "Open yesterday" (1) gives its full Home. With 3 branches: tap the branch card first, or switch All branches' date chip to yesterday (2 taps for all three). |
| J2 | **1:30 PM: is today normal?** | 0 / 1 | **0 / 1** | 0 / 1 | 0 | The one line: "Rs 207,640 so far · 10% above a usual Friday · 5 things to look at". The KPI names the usual dates. E7 rows list the bills open too long, with their Rs. |
| J3 | **Cashier Rs 2,400 short (E1)** | 1 / 2 | **1 / 2** | 1 / 2 | 1 | The E1 row lands on the shift, marked: expected, counted, the reason (desk words), sign-off waiting. |
| J4 | **Discounts 1.5× usual (E4)** | 2 / 3 | **1 / 2** | 1 / 2 | 1 | The E4 row opens Discounts with who asked / who approved (name order + team median), the reasons and every bill. There is no separate "See bills" step. |
| J5 | **Void after the bill printed (E6)** | 2 / 3, and it can't find the row | **1 / 2** | 1 / 2 | 1 | The E6 row lands on the void row marked "after bill printed" (A2). The row is the end of the drill (ON-4). |
| J6 | **3 branches: compare today, open the weak one** | – / 1 | **– / 1** | – / 1 | n/a | All branches: one line + combined total + cards in your order (no ranking). Each card shows its delta, so the weak one is visible without sorting. |
| J7 | **Last 7 days: method, items, tax** | 2 / 3 | **2 / 3** | 2 / 3 | 2 | Sales tab · "7 days". Per-date bars against usual; by-hour across a range is deferred (ON-4). |
| J8 | **Hub offline / restored** | 0 · hub reset 2 | **0 · hub reset 2** | 0 | reset 2 | Not live shows by itself: banner, dimmed figures, "as of" on every card, nothing zeroed. On the hub: "Reset owner sync…" → confirm. The safe answer is the primary button. |
| | **Total (J1 counted as its 1-tap form)** | **9 / 16** | **6 / 13** | 6 / 13 | 8 incl. reset | |

**Rotation and switches cost 0 taps and lose nothing:** turning the tablet, or switching branch or date, keeps the tab, the range, the open kind and the scroll position (CHANGES §1).

**The car glance:**
- **Time to the answer:** the one line sits in the first ~300 px on a 390×844 phone.
- **Fold:** the one line, **Sales after returns** and **Total leakage** sit above the fold on 390×844. Bills paid and Average bill start at the fold. (On the phone the KPIs are in priority order; the red fold line in every phone PNG shows this.)
- **Patchy 4G:** the last view shows at once with its "as of" time (idea 12).
