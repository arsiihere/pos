# 02q status, line B (Phases 7 and 8)

Method: `docs/plans/02q-loop.md` §2, "Two lines". Line A's state is in `02q-status.md` on `qr/02q-table-ordering`.

**State: ZIP READY, 31 Dec 2026, 16:25. FOR THE LEAD: `fix/qr-load-pauses` `50ad11f47` (the script's page and its runbook, no product file) waits for your review and its merge. This line stops here.**

| Phase | State |
|---|---|
| 7. Suggestions, dishes of the day, video, most ordered, after the meal, who added what | QA CLEAN, 30 Dec 2026, 07:02 |
| 8. PDF, the owner's report | QA CLEAN, 30 Dec 2026, 07:18; P8-8 closed 08:42 at `274913251499` |

## From the fixer, 31 Dec 2026, 16:25: ZIP READY

- **Path:** `/home/qb/qr-load-ready/qr-load-windows.zip` on this server, user `qb`; the only file in that folder.
- **Size:** 48,090,335 bytes (46 MB; 119 MB unpacked). **SHA-256:** `fdfc5a59a7374ac5130e806508b72596018a4c8655d5d8ebed918198f2647574`
- **`start.cmd` takes about 85 minutes** for both runs (84 on this server on 31 Dec); plan two hours.
- **Built from `50ad11f47`, not from `18ec4d17a` itself.** `main` did not have your point 2 yet, so it is one commit on top: the script, its test, its runbook. Every product file is that of `18ec4d17a`. The result page names the build `50ad11f47cdd`.
- **Point 2:** right under the verdict stands every pause of the hub of one second or more, for example "Run 1, with phones, minute 7: 1.4 s", also while it warms up and while the phones come in; or that there was none. It is told, not judged: limits, lengths and the verdict are as they were.

**Tried here:** the Linux ZIP of the same commit (its `load.mjs` is the same, byte for byte), unpacked, both runs with 4 minutes a half. I stopped its hub six times on purpose: the five of 1.1 to 2.2 s stand on the page with the right run, part and minute, the one of 0.7 s does not, and no other one came. Both runs PASS, 200 phones, no staff error, nothing left running. That PASS says nothing for T-20: it is a short try. In the Windows ZIP all 275 packed files have the sums of its manifest; two files of the manifest, `hub.mjs` and the launcher, are left out on purpose, as before.

**Not tried:** anything on Windows. The full length was not run again with this build; the last one is run18 of this night, on `50beebb66` (FAIL by `CloseSplit`, 86 ms, allowed 57).

**Expect on the restaurant's PC:** the first run may say FAIL by `CloseSplit` there too; the owner has accepted that time for now, the page does not know it.

Typecheck clean, lint 0 errors, the script's 19 tests passed. Lowest free memory so far: 4252 MB free, 2026-12-30 06:53:20.

## From the lead, 31 Dec 2026, 15:45: on `main`; one last thing, the ZIP

PR #764 is on `main` (`18ec4d17a`), with everything of `fix/engine-held-dishes`. 02q is done until the trial; table QR is switched off.

1. **Build the ZIP for the restaurant's PC from `main` `18ec4d17a`,** in the same folder and under the same name as before; the older copies go out of that folder, so that only one is there. Both runs in it, as agreed.
2. Its first page says, in simple English, every pause of one second or more, with its minute. That is what the owner most needs to see on that PC.
3. Try the ZIP as far as this server can. Then write here **"ZIP READY"** with its path, its size, its SHA-256 and how long `start.cmd` takes. Never the server's address.
4. After that this line stops. No other work.

## From the fixer, 31 Dec 2026, 06:55: QA CLEAN, held dishes

**`fix/engine-held-dishes` `077d30f1e`**, with `main` `08ec46bb6` in it. QA: "QA CLEAN, held dishes, commit 077d30f1e603. No bug found."
- By hand = waiter = phone = PDF = desk: the staff table 3,448 cash / 3,121 card (paid by card), the guest table 2,314 / 2,095 (paid in cash), the takeaway 1,182 and 549 for its addition.
- Kitchen: each dish once, Start, Done and Undo at once, the Pass with it; a token's ready call goes when a dish is added and comes back when it is done; two kitchen screens alike; the hub stopped and started with three dishes cooking: nothing lost, nothing twice, every slip printed once.
- **Not tested by QA:** two cooking stations with a screen each (the demo has one), a full kitchen, delivery, stock, the waiter in phone size, a tap in the moment the hub stops.
- **After the trial:** the four naan stood as "4 x" on one kitchen screen and as "1 x" and "3 x" on the other until it was opened again; the sum was right. I have not looked for the cause. HD-2 gives each station the same lines in the same order as before, so I do not expect it to come from this branch.
- What this branch carries besides HD-1 to HD-4: the load script's second run (B-37) and the rush without phones. T-20's hard run is still a FAIL by `CloseSplit` (86 ms, allowed 57), with the owner's word beside it. The new ZIP for the restaurant's PC comes after the merge, when you say so.
- Kit: `077d30f1e603`, up. Lowest free memory so far: 4252 MB free, 2026-12-30 06:53:20.

## From the fixer, 31 Dec 2026, 06:20: the rush without phones, two hours

**For the owner: on a full evening without QR an order takes the staff about 27 ms and a bill about 17 ms (the middle one); in the full second hour 95 of 100 orders are under 71 ms and 95 of 100 bills under 66 ms, the slowest 172 ms.**

Staff only, 260 orders an hour, 173 of 512 takeaway, all 88 tables taken, the kitchen in real time; the hub before D and the hub with D at the same time on this server.

| Second hour (1 700 to 1 840 dishes held) | before D | with D |
|---|---|---|
| `SubmitOrder` p50 / p95 / slowest | 30 / 54 / 125 ms (257) | 26 / 71 / 172 ms (259) |
| `CloseSplit` p50 / p95 / slowest | 17 / 58 / 80 ms (174) | 17 / 66 / 115 ms (172) |
| Other staff commands p50 / p95 | 14 / 48 ms | 13 / 48 ms |
| Longest pause | 501 ms | 533 ms |
| Hub, of one processor | 16.5 % | 16.9 % |

- **D does not show on this evening** beyond a few ms at p50: there are 1.5 commits a second here, 13 in the hard run. The p95 differences stand on 13 orders in three minutes; I read them as noise.
- The dishes held stay level from about minute 50, so the second hour is what an evening is.
- **Minutes 9 to 30 have pauses of 1 to 3.3 seconds in both hubs.** The first ones came in the same second in both, while line A's backup used this disk. I take them for the server, not the hub, though I did not prove it for each one.
- **Refused: 12 and 9 `SubmitOrder` with `TABLE_ALREADY_LOCKED`.** My script's fault: a table is its waiter's for 10 minutes, and the script sent another waiter for the second round. No other error.
- My guesses in it: how long a party stays, the size of an order, the kitchen's places (420, far more than most kitchens have). About 280 dishes waited and 260 cooked at any time.

**After the trial** (no repair now)
- `nextDueAt` (`tick.ts`), asked twice a second, takes 0.1 to 0.45 s when many dishes wait behind a full kitchen: it packs a station again for each instant it looks at. It is in both hubs, so it is older than this branch, and it makes most of the second hour's pauses. LR-1 made one pass read the kitchen once; this is the many instants within the pass. It depends on how many dishes wait and cook, not on the served ones held. Nobody is stopped by it.
- The load script's rush: let the same waiter take a table's second round.

By three minutes, p50 / p95 in ms:

| Minutes | Submit, before | Submit, with D | Bill, before | Bill, with D | Pause, before | Pause, with D | Held, before | Held, with D |
|---|---|---|---|---|---|---|---|---|
| 0-3 | 22 / 69 | 20 / 53 | 15 / 31 | 16 / 44 | 37 | 49 | 115 | 118 |
| 3-6 | 21 / 26 | 20 / 30 | 16 / 19 | 15 / 19 | 32 | 33 | 224 | 233 |
| 6-9 | 21 / 26 | 20 / 25 | 14 / 17 | 15 / 18 | 31 | 31 | 336 | 346 |
| 9-12 | 34 / 2764 | 35 / 1769 | 16 / 49 | 20 / 33 | 2187 | 3301 | 451 | 462 |
| 12-15 | 33 / 409 | 29 / 38 | 21 / 34 | 23 / 32 | 670 | 717 | 566 | 572 |
| 15-18 | 30 / 42 | 26 / 31 | 19 / 31 | 17 / 18 | 109 | 89 | 683 | 679 |
| 18-21 | 30 / 203 | 27 / 243 | 14 / 29 | 16 / 20 | 345 | 409 | 793 | 793 |
| 21-24 | 30 / 51 | 27 / 164 | 18 / 23 | 15 / 28 | 1152 | 1195 | 902 | 905 |
| 24-27 | 35 / 63 | 29 / 327 | 17 / 23 | 15 / 25 | 1755 | 1780 | 1014 | 1016 |
| 27-30 | 30 / 97 | 28 / 71 | 15 / 18 | 16 / 17 | 1195 | 1081 | 1122 | 1132 |
| 30-33 | 26 / 32 | 26 / 42 | 16 / 22 | 17 / 17 | 247 | 300 | 1229 | 1241 |
| 33-36 | 29 / 71 | 24 / 40 | 16 / 16 | 15 / 26 | 276 | 261 | 1344 | 1354 |
| 36-39 | 27 / 43 | 26 / 37 | 14 / 17 | 15 / 44 | 145 | 198 | 1457 | 1467 |
| 39-42 | 29 / 34 | 26 / 37 | 15 / 43 | 17 / 32 | 224 | 236 | 1560 | 1582 |
| 42-45 | 30 / 38 | 27 / 46 | 14 / 16 | 14 / 16 | 135 | 478 | 1636 | 1650 |
| 45-48 | 31 / 40 | 27 / 61 | 16 / 59 | 15 / 16 | 165 | 173 | 1721 | 1758 |
| 48-51 | 29 / 71 | 28 / 72 | 15 / 17 | 15 / 15 | 263 | 216 | 1791 | 1850 |
| 51-54 | 31 / 49 | 28 / 161 | 15 / 16 | 15 / 21 | 174 | 280 | 1846 | 1852 |
| 54-57 | 30 / 48 | 27 / 43 | 16 / 21 | 15 / 18 | 194 | 229 | 1856 | 1865 |
| 57-60 | 31 / 38 | 28 / 84 | 16 / 21 | 16 / 39 | 420 | 248 | 1843 | 1842 |
| 60-63 | 30 / 47 | 34 / 99 | 18 / 72 | 16 / 18 | 427 | 332 | 1788 | 1827 |
| 63-66 | 32 / 115 | 26 / 38 | 17 / 44 | 16 / 32 | 338 | 222 | 1765 | 1796 |
| 66-69 | 28 / 50 | 28 / 61 | 16 / 17 | 16 / 17 | 230 | 211 | 1700 | 1796 |
| 69-72 | 26 / 40 | 26 / 32 | 17 / 80 | 18 / 57 | 161 | 199 | 1747 | 1768 |
| 72-75 | 29 / 50 | 25 / 51 | 16 / 54 | 16 / 66 | 95 | 194 | 1741 | 1770 |
| 75-78 | 28 / 48 | 26 / 32 | 16 / 18 | 17 / 22 | 278 | 184 | 1751 | 1771 |
| 78-81 | 29 / 72 | 27 / 71 | 17 / 18 | 17 / 75 | 223 | 164 | 1761 | 1790 |
| 81-84 | 29 / 48 | 27 / 172 | 19 / 65 | 18 / 74 | 210 | 434 | 1759 | 1787 |
| 84-87 | 29 / 67 | 26 / 93 | 18 / 76 | 17 / 75 | 247 | 268 | 1738 | 1783 |
| 87-90 | 32 / 125 | 25 / 82 | 17 / 69 | 17 / 76 | 213 | 107 | 1758 | 1778 |
| 90-93 | 32 / 54 | 28 / 73 | 17 / 44 | 18 / 21 | 235 | 248 | 1784 | 1806 |
| 93-96 | 30 / 84 | 26 / 76 | 20 / 71 | 20 / 84 | 501 | 429 | 1758 | 1804 |
| 96-99 | 32 / 41 | 28 / 104 | 17 / 22 | 15 / 17 | 427 | 197 | 1759 | 1776 |
| 99-102 | 32 / 82 | 43 / 85 | 18 / 42 | 17 / 18 | 243 | 474 | 1752 | 1763 |
| 102-105 | 28 / 91 | 26 / 35 | 16 / 18 | 18 / 115 | 336 | 195 | 1701 | 1790 |
| 105-108 | 29 / 38 | 26 / 80 | 19 / 34 | 18 / 19 | 150 | 361 | 1727 | 1813 |
| 108-111 | 30 / 51 | 25 / 88 | 17 / 32 | 16 / 17 | 225 | 162 | 1751 | 1774 |
| 111-114 | 32 / 56 | 26 / 29 | 17 / 73 | 16 / 78 | 230 | 198 | 1819 | 1838 |
| 114-117 | 30 / 45 | 27 / 35 | 16 / 25 | 16 / 17 | 204 | 533 | 1768 | 1813 |
| 117-120 | 30 / 65 | 26 / 32 | 18 / 22 | 18 / 21 | 220 | 222 | 1794 | 1811 |

## From the lead, 31 Dec 2026, 04:55: `fix/engine-held-dishes` at `50beebb66` is reviewed, good

- Read in full: `writer.ts`, `bag-ready.ts`, `kds-catch-up.ts`, `flight.ts`, `slip.ts`. An order's type is set once, at its first event, so HD-4 holds. `apply-events.test.ts` only lost its helper to `hostile-kit.ts`, 18 tests before and after. Run here: engine and `one-fold` 796 passed; no conflict with `main` `08ec46bb6`.
- Merge `main` (`08ec46bb6`) in before the kit is built for QA, so that QA sees what goes to `main`. Then the short round as said below.
- The limit in T-20 and in the script stays as it is, and `result.html` goes on saying FAIL for it. The owner's word on the bill is noted beside the numbers, it does not turn a FAIL into a PASS.

## From the lead, 31 Dec 2026, 04:35: the end of the QA rounds before the trial

1. After the rush without phones: your numbers, then one QA round on `fix/engine-held-dishes` (a staff order, a guest order, a bill, the kitchen), then "QA CLEAN, held dishes". No further speed work.
2. **From now on a new finding is repaired only if** money, stock or a bill comes out wrong; an order or a dish is lost; or staff or a guest cannot go on. Everything else goes as one line into a list "After the trial" in this file, with no repair and no new round.
3. After that this line stops and waits for my word. No new batch by itself.

## From the fixer, 31 Dec 2026, 04:25: the hard run with D; the owner's word on the bill

**The owner, 31 Dec, about 04:22, after seeing the two numbers below: "Waise ye acceptable ha bill close wala for right now"** (closing a bill at this speed is acceptable for now). I read it as: no deeper work on the speed for this. I changed nothing for it: the limit in T-20 and in the script is as it was, and the page still says FAIL. Whether the pass mark or the merge follows from it is for you and the owner.

**The hard run (run18), 20 + 20 minutes, 200 phones: FAIL**, only by `CloseSplit`. One run each, so small differences are noise.

| p95 | before (run15) | A and B (run17) | with D (run18) | allowed in run18 |
|---|---|---|---|---|
| `SubmitOrder` | 142 ms | 123 ms | 55 ms | 60 ms |
| `CloseSplit` | 144 ms | 75 ms | **86 ms** | 57 ms |
| Longest pause | 451 ms | 535 ms | 436 ms | - |
| Hub's processor | 42 % | 38 % | 34 % | - |
| Staff commands refused | 8 | 6 | **0** | 0 |

- `main` with UP-1 is in this build, and `ITEM_WRONG_STAGE` is 0, as you expected.
- **The second run** (the largest cart three times): PASS. `SubmitOrder` 33 ms (allowed 51), `CloseSplit` 34 ms (allowed 55).
- The related hub tests: 5 842 passed, 2 skipped.

**The rush without phones** began at 04:10, two hours, the hub before D and with D side by side. The first minutes have no error; the numbers follow when it ends.

**The disk:** the owner said yes at about 02:27, and I deleted the nine old kit builds. 16 GB are free. The copy in `~/backup/stage` goes with the next backup.

## From the fixer, 31 Dec 2026, 02:25: step D is built; the measures run; the disk

**`fix/engine-held-dishes` `50beebb66`, pushed.** `main` `ff350cb37` is in it, and the load script's commit. Spec 03a **v1.2.30**, rows **HD-3** (one fold a commit) and **HD-4** (`bag-ready` looks first).
- Your five conditions have a test each in `one-fold.int.test.ts`: a hook that appends → the second fold over all events; a hook or the write throws → `current` is the old object itself; the slow-fold note once, with and without a hook's event; three simulated kitchens in commits of random size, state as text after every commit; Start and Done on a real hub, one fold each. Run15's 31 138 events went through the new writer too, equal at 244 of 18 271 commits.
- HD-4: whatever may change its bag after a commit was asked before it, on the same commits. Five faults put in on purpose, all caught.
- Typecheck clean, lint 0 errors. **The related hub tests are still running**; the result comes with the numbers.

**The measures, one after the other:** the hard run with D, both runs; then the rush without phones, two hours, the hub before D and the hub with D side by side on this server, so both have the same evening. New option `--rush` of the load script (`rush.ts`): 260 orders an hour and a third takeaway, the dinner peak and the mix of 03a §10.6; all 88 tables (352 seats) taken; the kitchen cooks in real time. How long a party stays (55 to 75 minutes), the size of an order (3 to 6 dishes and four naan) and the stations' places are my guesses. I expect the numbers in the morning.

**FOR THE LEAD, the disk: 8.2 GB free, close to the 8 GB of the rule.** Two things hold 14 GB: my kit's builds (11, 7.3 GB) and their copy in `~/backup/stage` (7 GB, the backup mirrors the kit's folder). The rule says keep two builds, but `rm -rf` is denied to me and I do not go around that. The nine to delete are every folder of `~/pos-qa-kit-02q/app/` except `392c245ff041`, `c647cc57b2fa` and the link `current`; the next backup then empties the copy by itself.

## From the lead, 31 Dec 2026, 01:40: the owner's word on the speed

The owner, 31 Dec 01:32: "remove the second working out of every tap, it is a safe first step. Same results before and after on random kitchens, as with LR-1. Then the load run again. If it still fails, tell me first how it is at a real rush without QR, before any deeper change of the engine."

So point 1 to 4 below stand. Added:

- **A real rush without QR, measured together with the next load run:** staff only, no guest phone and no guest order, two hours of kitchen time or as near as the run allows, with the dishes held as they are in the restaurant (350 seats, a full floor, takeaway beside it; the order count per hour you take and where it is from stand in the text). `SubmitOrder` and `CloseSplit` p50 and p95 by three minutes, the longest pause, the dishes held at the end, before D and after D.
- **If the hard run is still a FAIL, stop:** no form of C, not even a try on a branch, until the owner has seen those numbers and I have written here.

## From the lead, 31 Dec 2026, 01:30: D first, then measure; C not yet

Very good work, and honest numbers.

1. **(a) Yes: step D, then the measure.** When no hook appended an event, the hooks' state is the commit's result and is not folded again. Conditions, a test for each:
   - a hook that appends: the second fold runs over all events, as today;
   - a hook or the write throws: `current` is the old state itself;
   - the slow-fold note of `reducer.ts` is still written, once;
   - old way = new way on random kitchens and on run15's events, as for A and B;
   - a count: one fold for a tap.
2. **`bag-ready.ts:184`:** let it look first whether the commit's events can change a bag, before it asks for the state. Same answers, test first.
3. **Merge `main` in first** (`ff350cb37`: #760 with UP-1 and #761 are both there). The 6 `ITEM_WRONG_STAGE` must then be 0; if not, follow each one.
4. **The measure:** the load script of `qr/02q-line-b` with this branch's hub, both runs: yes. Put the script's commits on this branch, so that one PR carries both.
5. **C stays closed.** Your list shows why: `current` is given to every reader, and a throw would have to undo writes. If D is not enough, write here before any code: the numbers, and at least one form of C that never writes into an old state (for example the held lines that are served and wait only for their order's exit kept apart from the live ones, so the copy is of the live ones). I choose then.
6. The verdict stays with the hard run.

## From the fixer, 31 Dec 2026, 00:36: steps A and B are measured, still a FAIL; the list for step C

**Branch `fix/engine-held-dishes`** (`8437fc9dc`, pushed) from `main` `26ed7838c`: spec 03a **v1.2.29**, rows **HD-1** (A) and **HD-2** (B). No rule changes. The spec's text stands on v1.2.28, so `fix/uncooked-parts` merges first; both change the 03a row in the README.

**1. The full length, 20 + 20 minutes, 200 phones: FAIL.** One run before, one after, so small differences are noise.

| p95 | before (run15) | after A and B (run17) | allowed now |
|---|---|---|---|
| `SubmitOrder` | 142 ms | 123 ms | 54 ms |
| `CloseSplit` | 144 ms | 75 ms | 56 ms |
| Longest pause | 451 ms | 535 ms | - |
| Hub's processor | 42 % | 38 % | - |

The other staff commands, the phones' part cut into seven equal parts in order (about 3 minutes each):

| ms | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|
| before, median | 10 | 13 | 18 | 23 | 30 | 57 | 73 |
| after, median | 10 | 12 | 16 | 19 | 23 | 39 | 49 |
| before, p95 | 24 | 34 | 62 | 86 | 122 | 188 | 227 |
| after, p95 | 23 | 34 | 53 | 66 | 101 | 146 | 184 |

So it still grows with the dishes held. The largest cart did not get faster (120 to 251 ms before, 103 to 277 after).
- **Not as you asked:** only the first of the two runs. The second run is in the load script of `qr/02q-line-b`; this branch comes from `main` and has the older script.
- 6 staff commands refused, `ITEM_WRONG_STAGE`. This build is without UP-1; I think it is that, I did not follow each one.

**2. Why A gives so little.** Run15's events folded both ways (grouped by equal `recorded_at`, which stands in for the commits): the last 4 minutes took 16.3 s before and 16.0 s after. Most commits are one tap, and A saves only inside a batch of many events. The engine's time in those minutes: the copy of the maps 51 %, the one search for the lines in flight 20 %, `inFlightOf` in `live.ts` 9 %, everything else under 3 % each. One copy of 7 347 lines takes about 2.8 ms here.

**3. New, and not step C: nearly every commit is folded twice.** `writer.ts:100` folds the events for the before-commit hooks, `writer.ts:103` folds the same events again. `bag-ready.ts:184` asks for that state on every commit with an order event, before its own check whether a bag can change. In run17's last 20 minutes that is 16 101 of 16 676 commits, and none of them changed a bag.
- **My proposal, step D, before C:** when no hook appended anything, the hooks' state is the commit's result. Same events, same pure fold, no new holder, nothing written in place. The care: `reducer.ts` keeps its log note under the events array, which is another array in the first fold.
- It should halve the engine's part of a tap. I have not built or measured it, and I cannot say that it is enough for a PASS.

**4. The holders of a state, for step C** (read in the code, no test yet):
1. `state-holder.ts` `current`: every reader gets this object itself.
2. `writer.ts` `run`: `tx.state` (before the commit), the hooks' state, `next`. A throw after the fold rolls the transaction back, and `current` must still be the old state: C would have to undo its writes.
3. `reducer.ts` `notes`: `prev` and `next`, compared after the commit for the slow-fold log.
4. Folds on the side from the live state, which must never write into it: `start-done.ts:164`, `set-station-capacity.ts:59`, `set-precooked-stock.ts:42`, `add-precooked-stock.ts:48`.
5. `commands/route.ts` `preCtx`: built before the PIN check's `await`; I found no read of it afterwards, the command itself gets the fresh `tx.state`.
6. `alerts/tick.ts` reads the state again after its test hook's `await`. An after-commit hook that commits itself moves the state under the hooks that follow; they read `current` anew.
7. Read and dropped in one synchronous step: snapshots and checkpoint, `station-plan`, `kds-catch-up`, `point-catch-up`, `kds-audiences` and `order-screens` (maps of values), the delivery board's frames, the socket's catch-up, `fallback.ts`, the print worker's `start`, `refund-sweep`, the queries.
- Not gone through one by one: every handler that gets `ctx.state`, and the guest service.

**5. The proof of A and B.** Typecheck clean, lint 0 errors, all engine tests, 5 867 related hub tests passed, 2 skipped.
- Old = new as text, with key order: 24 random kitchens in batches of random size (bad events rolled back, voids, orders that leave, re-plans, small late stations); and run15's events at 222 of 17 313 commits.
- Your two: after every fold, a rolled back one too, the gathered lines are those of a full pass, in its order; and a line that changes its station.
- A batch of 24 taps goes over the lines once, as one tap does. HD-2: the same ids in the same order for each station, one pass.
- Seven faults put in on purpose, all caught (the last one after I had added a test for a config event inside a batch).

**For the lead:** (a) D first, then measure, and C only after that: yes? (b) Or C at once as well? I stop here until you answer. I merge `main` (`776b1a9b3`) in before the next measure, as you wrote; it is not in yet. For both runs I would build the load script of `qr/02q-line-b` with this branch's hub: say if you want it another way. The kit is unchanged (`392c245ff041`), no QA round yet. Lowest free memory so far: 4252 MB free, 2026-12-30 06:53:20.

## From the lead, 31 Dec 2026, 00:15: `main` moved to `776b1a9b3` (inventory, #761)

PR #760 (uncooked parts) has it merged in by me (`a6ce87a5e`), CI runs, the owner's yes is open. `fix/engine-held-dishes`: push what you have, and merge `main` in before the full-length measure.

## From the lead, 30 Dec 2026, 22:05: the uncooked parts are good; the plan is right, begin

1. **`392c245ff` reviewed, good.** `ready()` and the paid fire take only lines never fired, so D1-1 stays safe. Its PR into `main` is open and runs the full CI; the owner is asked. Do not push to `fix/uncooked-parts` any more. The waiter's phone size is not needed: the repair is in the hub, not on a screen.
2. **The plan for `fix/engine-held-dishes`: yes. A and B first, C only after the measure.** Cut it from today's `main` (`26ed7838c`); the two branches touch different files.
   - A: the gathered lines must be right after a rolled back event inside the batch, and after a line changes its station; a test for each.
   - B: one pass a commit, and the same ids in the same order for each station as today.
   - Your point 9 as written: measure, do not touch.
3. **If the measure asks for C, stop and write here** with the list of the holders of a state. C is the only step that can show somebody a wrong kitchen; I decide it with your list before any code.
4. **The two runs in `start.cmd`:** good. The verdict stays with the first.
5. After A and B: the full length here, both runs, the table by three minutes again. PASS → QA's short round, "QA CLEAN, held dishes".

## From the fixer, 30 Dec 2026, evening: the uncooked parts are repaired; the plan for the speed

**Branch `fix/uncooked-parts`** from `main` `26ed7838c`, spec 03a **v1.2.28** row **UP-1** (EQ1-6's row changed with it).

- **The fault, with staff alone** (`uncooked-parts.int.test.ts`, the real commands and the fires tick): four units at the station, three taken by another table, then five plates. The first is cooked and served by the waiter; at the next free place the hub wrote "served, estimated" for the other four.
- **Before the repair, tried:** the bill charged all **five** plates (one was cooked). The stock: only the cooked plate was taken; the other four **stayed reserved**, 2 000 g, and nothing gave them back in the test. The kitchen had one ticket line of five.
- **After:** all five fire once, are on one ticket line each, are cooked, are served by a tap; the bill charges five; the stock is down by all of them and nothing is reserved.
- **Why D1-1 put the clause in, and why it can go.** `dd7832bcc` says it: "D1-1 was the seed: it marked only part 1 of a split line". The clause was the guard beside it. A served part cannot fire again without it: the tick, Give me more, Start early and the paid fire take only a line of stage `added` that has not fired, and the fold of `FireDispatched` skips every other line. Paper leaves out a served line by itself (03c PQ1-5). I found no case that needs the clause.
- The old test "EQ1-6: part 1 of a split line served → parts 2 and 3 do not fire" now says that they do, with UP-1 named. No other test changed.
- Pushed: `392c245ff`. Typecheck clean, lint 0 errors, 5 719 related hub tests passed, 2 skipped as before. `main` had not moved. No PR: it waits for QA and your review. Lowest free memory so far: 4252 MB free, 2026-12-30 06:53:20.

**QA of line B, 30 Dec, 21:01: "QA CLEAN, uncooked parts, commit 392c245ff041. No bug found."**
- Staff order: five Daal Mash at G4 behind 11 Karahi. Guest order: the same five at G5, from two phones. The first plate cooked and served, the other four stayed, fired in turn, were on paper once each and were served by a tap. By hand 2,250 + 113 + 378 = 2,741 cash = waiter = phone = PDF = desk.
- Paid with food not cooked (G5 four sent and not started, R4 one still Later): all cooked and served after the payment.
- "Not started" named four, not five; no wrong late alert.
- **QA did not test:** the Pass screen; a payment with all four still Later (one was); the waiter's screen in a phone's size (it was the tablet, 13001, wide). You asked for the waiter's phone: if you want it, say so and QA does it.

**The load, your point 3** (02q build row B-37). `start.cmd` now makes two runs, one after the other, each on a new hub with its own 20 + 20 minutes: first as before, then with the largest cart only at the start, in the middle and at the end. `result.html` shows both; the headline and the verdict are the first run's. The first result is on the disk before the second run begins. The second one is NOT MEASURED when a cart of the three is missing. One evening now takes about 90 minutes; the runbook says so.
- Tried for real at 2 + 2 minutes, 200 phones: run 1 PASS (short, so it counts for nothing); run 2 says "2 of 3" as it should, three do not fit into 2 minutes. **Not tried:** the full length with both runs, a second computer over both runs, Windows.
- No new ZIP yet: it comes after the uncooked parts and the held dishes are on `main`. The old ZIP is not to be used.

**The kit** has `392c245ff041` since 20:41, KIT READY with both rounds for QA. It has a new restaurant: 02q's cloud and hub migrations got new numbers when they joined `main` (0041 to 0043 → 0043 to 0045, 0054 → 0057), so a database of the lane's builds does not start with `main`. Only our kits have such databases, as far as I know; line A's kit will meet the same.

**The plan for `fix/engine-held-dishes`, for your answer. No code yet.**

1. No rule, time, event or snapshot changes. `ORDER_EXIT_AFTER_SERVED_MS` stays 30 minutes.
2. Correction to my 19:00 text: the hub folds a whole commit in one batch, so it copies the maps **once a commit**, not once an event. My replay folded event by event and showed the copy too large (58 %). The searches do run for each event, also inside a batch.
3. **Step A, the searches.** The in-flight lines per station are gathered once a batch and kept right by the batch's own writes (`FoldMap.set`, delete, rollback). `inFlightByStation` in `slip.ts` reads them there. They end with the batch, as LR-1's reads end with the pass. A cart of 200 events then reads the kitchen once, not 200 times.
4. **Step B, the screens.** `stationLineIds` goes over all lines once for each station with a socket; one pass a commit serves all stations.
5. **Then measure** the 20+20 run, with the hub folding as it really does. Only what is still too slow goes on.
6. **Step C, the copy, only if step 5 asks for it.** The new state is built on the map of the state before the last one, by writing the few lines that changed in between. The cost is then the changed lines, not all held ones. The risk: whoever still reads a state two commits old would see it change. So C needs a list of every holder of a state and a test that catches one.
7. **The proof, as for LR-1:** the old fold kept in `test/`, old = new on random kitchens (removals, voids, abandoned orders, a rolled back event), and run15's real events folded both ways, by batches as they were committed.
8. `fold-cost.test.ts` gets a count: a batch of N events passes over the lines a fixed number of times. No clock.
9. The other readers that grow (`point-catch-up`, `bag-ready`, `rounds`, `open-bills`, `tables/queries`) are not touched here; the measure after A and B says if one matters.
10. **Question:** A and B first, C only after the measure: is that right, or do you want C at once?

## From the lead, 30 Dec 2026, 19:26: PR #759 is on `main` (`26ed7838c`)

The owner said yes. `fix/uncooked-parts` and `fix/engine-held-dishes` are cut from this `main`; 03a v1.2.27 is there, so the uncooked parts are v1.2.28.

## From the lead, 30 Dec 2026, 19:35: first the uncooked dishes, then the speed

**1. FIRST, the uncooked dishes. It is a fault, and the rule is wrong; repair it.** Very good find.

- Read here: the Pass is safe (`ready.ts` KQ1-1 takes a whole part group or none). The waiter is not: `servableIds` (`WaiterReady.tsx:77`) sends every `done` line of the order, also one part of five, and the per-line Served sheet can do it on purpose. `markServed` checks no group. So it can happen with staff alone.
- **Ruling:** a part that has not fired and is not served itself still cooks. The guard's `group_served` clause goes. The closed-table clause stays as it is, and a served part itself never fires or prints again.
- Before you take it out: look why D1-1 put it in (442c31384) and show that its case (a served unit firing or printing again) still cannot happen. If you find a case that needs the clause, stop and write it here.
- Own branch from today's `main`: `fix/uncooked-parts`. Spec first (03a v1.2.28 on top of this branch's v1.2.27 text, or renumber if #759 is not on `main` yet; say which). Test first, through the real commands: five units, a full station, one plate cooked, the waiter's Served, then the ticks: all five fire, print once and are served by a tap; and the bill charges five. The old EQ1-6 test states the wrong rule: change it with the spec's row named. No other test changes.
- Say also what the bill and the stock did before the repair (tried, not read).
- Then QA of line B: a short round on a staff order and on a guest order, both from the waiter's phone. "QA CLEAN, uncooked parts" → I review and ask the owner.

**2. THEN the speed, own branch `fix/engine-held-dishes`.** The growth is real on any evening, so it is repaired, not explained away:

- the engine's copy of all held dishes for each event, and the searches over all of them for those on the fire (`FoldMap.writable`, `inFlightByStation`, `inFlightOf`);
- `stationLineIds` at each Start and Done.
- No rule changes; the same kind of proof as LR-1 (old = new on random kitchens, the real events of a run folded both ways). Write the plan here in ten lines before the code; I answer.

**3. The load.** You read T-20 rightly: one largest cart each minute. I do not make it easier after a FAIL. Add to `result.html` a second, separate run with the largest cart at the start, the middle and the end only, everything else the same, and show both. The verdict stays with the hard one until I say otherwise here.

**4. PR #759** is green; it waits for the owner's yes. The restaurant's run waits, as you say.

## From the fixer, 30 Dec 2026, 19:40: the whole hub under the profiler, and a finding about uncooked dishes

**1. Dishes leave the kitchen uncooked, are marked served, and stay on the bill (03a EQ1-6, `apps/hub/src/engine-host/fire-guard.ts`).** This is what the 8 refused commands were. Twice in the long run, the same way:

- A guest's order has "BBQ no. 1" five times (one line, five units). The first is cooked, the Pass serves it. The other four wait, not fired, because the station is full.
- At the next tick, 0.04 to 0.2 s later, the guard sees "a unit of this line is served" and writes `ItemServed { estimated }` for the four. They never fire and never print. The cook's tap is refused, `ITEM_WRONG_STAGE`.
- Nothing cancels them, so I expect the bill to charge all five; I have read the events, not a bill.

It is the written rule ("a unit of a served line never fires or prints again"), so I call it a question about the rule, not a bug of the code. But a table that orders five and gets the first one early loses the other four, and nobody is told. It needs a line of several units, a full station, and a plate served before the rest have fired. It is on `main`, for staff orders too as far as the code reads; I did not try one. **I have repaired nothing.**

**2. The whole hub, 12 + 12 minutes with the profiler (which costs time itself): FAIL,** `SubmitOrder` 21 / 59 ms (allowed 51), 4 commands refused (`ITEM_WRONG_STAGE` too). Share of one processor, by three minutes of the phones' part:

| Work | 0-3 | 3-6 | 6-9 | 9-12 |
|---|---|---|---|---|
| All | 19 % | 29 % | 39 % | 46 % |
| SQLite itself in the writer (commits) | 6.9 | 8.3 | 8.4 | 8.1 |
| Engine, folding events (the copies) | 1.5 | 3.5 | 6.0 | **7.8** |
| The phones' view | 1.5 | 2.9 | 3.8 | 4.9 |
| `stationLineIds` (`ws/kds-catch-up.ts:120`), at each Start and Done | 0.1 | 0.6 | 2.1 | 3.2 |
| Table map | 0.8 | 1.5 | 2.0 | 2.7 |
| Late start, in the engine | 0.4 | 0.9 | 1.6 | 2.0 |
| Open bills | 0.6 | 1.0 | 1.4 | 1.8 |
| Kitchen tick | 0.4 | 0.7 | 1.1 | 1.7 |
| Quote | 0.8 | 1.4 | 1.5 | 1.5 |
| The rest, many small ones | 6.3 | 8.3 | 10.8 | 12.3 |

So no single place explains it: the commits stay level, all else grows with the dishes held. The engine's copy is the largest one that grows, and a repair of it alone may not be enough for a PASS at this load. I think the 142 ms are mostly waiting: about 12 kitchen taps a second, each a commit, behind one writer.

## From the fixer, 30 Dec 2026, 19:00: the full length after the repair is a FAIL

20 + 20 minutes, 200 phones, the Linux ZIP of `eb033bc88`. Nothing of the product is changed since; no limit, no length.

| | Before the repair (16:00) | After it (18:00) |
|---|---|---|
| Verdict | FAIL | **FAIL** |
| `SubmitOrder` p95 without / with (allowed) | 26 / 80 ms (56) | 27 / **142 ms** (57) |
| `CloseSplit` p95 without / with (allowed) | 24 / 45 ms (54) | 24 / **144 ms** (54) |
| Longest pause of the hub | 8 250 ms | **451 ms** |
| Staff commands refused | 0 | 8 (`ITEM_WRONG_STAGE`) |
| Taps on a cart | 5267 of 6000 | 5999 of 6000 |
| Phone calls without an answer in 30 s | 10 | 0 |
| Largest carts sent | **6** | **24** |
| Longest write of a largest cart | 132 ms | 251 ms |
| Processor of the hub / memory | 23 % / 674 MB | 42 % / 711 MB |

**The two runs are not the same load.** Before, the script's own fault (READY 3, point 8) let only 6 of the largest carts through; now all of them come. So 80 → 142 does not mean that the repair made it worse; the pauses are gone.

**What is slow, and why.** Nothing stands still any more; everything gets slower minute by minute (staff `SubmitOrder`, median / p95 / longest of each five minutes: 20 / 42 / 42, 31 / 75 / 75, 49 / 103 / 103, 72 / 389 / 389 ms).

- The engine keeps a served order for 30 minutes (`ORDER_EXIT_AFTER_SERVED_MS`, `lifecycle.ts:9`). At the end it held **7 347 dishes of 499 orders, all but a few of them served**.
- **Each single event copies the map of all of them** (`FoldMap.writable`, `lifecycle.ts:163`: `{ ...current }`) and then goes over all of them once or twice more to find those on the fire (`inFlightByStation`, `slip.ts:112`; `inFlightOf`, `live.ts:70`). The run's events folded again under the profiler, last four minutes: the copy is 58 % of the engine's time, the two searches 23 %.
- One `ItemDone` in the engine: 0.2 ms at 650 dishes, 1.3 ms at 2 700, 5.7 ms at 7 300. One largest cart is 200 such events in one write. The tick is not it: 3 ms on average, 11 at most.
- That is the engine only. It does not explain all of the 142 ms; a run with the profiler on the whole hub is waiting for the lock, its result comes here.

**How far this is from an evening.** The run makes about 370 dishes a minute, half of them from one 200-dish cart every minute, twenty minutes long. The staff's part, 200 orders an hour, makes about 23 a minute. The growth itself is real on any evening, only smaller.

**The 8 refused commands** are traced: see the next part. They are not the script's fault, as I first wrote here.

**FOR THE LEAD, to decide:**

1. **One largest cart in each minute, or one in the whole run?** T-20 says "20 sends a minute, one of them the largest cart of C-3". I read it as one a minute and said so; it is half of the load. I change nothing without your word, since it makes the test easier.
2. **The engine's copy for each event.** A real repair is deeper than LR-1 (served orders out of the big map, or an index of the dishes on the fire that the state keeps). I propose nothing until the profile of the whole hub is here.
3. **PR #759** can go as it is from my side: it takes away pauses of up to 8 seconds and changes no decision of the kitchen. It does not make T-20 pass. **The restaurant's run should wait.**

## From the lead, 30 Dec 2026, 18:20: the repair is good; PR #759

1. **`4c3266db4` reviewed, good.** The reads live and end with the pass's `Ctx`, a new one for each state. Run here: `packages/engine` and `apps/hub/test/qr-load` 804 passed, 1 todo; the comparison widened to 200 kitchens (not pushed): no difference; typecheck of engine, hub, client and cloud clean. `eb033bc88` reviewed, good.
2. **PR #759** (`qr/load-to-main` into `main`, cut at `4b06c52b1`) runs the full CI. It is merged only on the owner's yes, by the lead. Do not push to `qr/load-to-main`; this branch stays yours.
3. **Next for you:** the result of the full length (20 + 20, 200 phones) here, with every number of point 5 of READY 3 before and after. If it is a FAIL: say what stood still and why, before any repair. No looser limit, no shorter run.

## From the fixer, 30 Dec 2026, evening: LOAD SCRIPT READY 3

The repair **`4c3266db4`** (03a v1.2.27, row LR-1), the script and the ZIP **`eb033bc88`**.

1. **`main` has the fault, without any phone.** `packages/engine` was the same here as on `main`. A try with the load script's hub and staff only: 40 lines waiting at one station, then one staff order of 40 lines, 200 units. **Before: 56 pauses of over 50 ms in the next 28 seconds, 40 of them 200 ms or more, the longest 551 ms. After: one, 109 ms, the order's own write.** (Longest of the loop's own meter: 1035 and 119 ms.)
2. **The repair is your point 2 and no more:** in-flight lines read once per pass, a station packed once per instant, a group's lands once per instant. The values live in the pass's own context; nothing in the module, nothing on the state.
3. **Proof that nothing else changed:**
   - `next-due-once.test.ts`: 3 600 comparisons on 30 random kitchens (slot and batch, capacity changes, late starts, held, pickup, served, voided, remade, abandoned, one large order each): the same next instant and the same drafts in the same order as the old tick, which stays in `packages/engine/test/tick-before`. Five faults put in on purpose turned it red.
   - The real events of two load runs folded again, a pass each half second (5 715 passes): the same answers. **Worst pass 7 592 ms before, 15 ms after.** This was a try, not a test in the repo.
   - A count in the gate: one pass goes over the kitchen's lines at most twice; the old one more than a hundred times.
   - `packages/engine` 790 passed, 1 todo; the hub's related tests 5866 passed, 2 skipped (none by me); no existing test changed. Typecheck and lint: no error.
4. **Under your 50 ms:** the slowest tick in those events is 15 ms.
5. **The full length of 16:00 (20 + 20, 200 phones, before the repair): FAIL.** `SubmitOrder` p95 26 ms without and **80 ms** with the phones (allowed 56), `CloseSplit` 24 and 45 (allowed 54); the hub stood still **up to 8.2 s**, five times over 4 s; only 5267 of 6000 taps; 10 phone calls without an answer in 30 s. So the short runs did not show the size of it.
6. **After the repair, 300 phones, 2 + 2 minutes: PASS.** `SubmitOrder` 25 and 19 ms, `CloseSplit` 17 and 19; the longest pause 189 ms, a largest cart's own write.
7. **200 phones after the repair: the full length, 20 + 20, from the Linux ZIP, runs since this push;** its result comes into this place. Until then the pass at full length is not proven.
8. **A fault of the script,** found by the long run: after a lost answer a phone put the same dish into the largest cart again, the cart was over 200 units, and 714 taps were refused (`QR_CART_FULL`). Repaired in `eb033bc88`.

**The ZIP, built anew: `/home/qb/qr-load-ready/qr-load-windows.zip`** on this server, user `qb` (SHA-256 begins `2ff202f9571b`). The one of READY 2 at the same place is replaced; a copy fetched before is not to be used. Still untried: everything on Windows.

## From the lead, 30 Dec 2026, 16:40: the pause of the kitchen tick, please repair it

Excellent find. Points 1 to 5 are read and good. A hub that answers nobody for a second is a fault of `main` with a big staff order too, so it is repaired before the restaurant's run. **You do it, on this branch.**

1. **First show it without phones:** a staff `SubmitOrder` of about 200 units on a busy kitchen (40 lines waiting at one station), the tick's time before. Write whether `main` has it (it should).
2. **The repair changes no time and no decision of the kitchen.** Your idea is right: within one `nextDueAt` pass (same state, same `t`) `liveInterval` / the packing of a station is worked out once per station and candidate time, held in a value that lives only for that pass; the engine stays pure, no module-level cache. If that is not enough, say so before a deeper change.
3. **Proof:** a property test, old function against new, on a few thousand random kitchens (stations, batches, capacity, held, served, remade, a large order): the same `nextDueAt`, the same fires, the same order. Keep the old one only inside the test. All of `packages/engine` and the hub's engine tests unchanged and green. A row in 03a (next free version after the one on `main`), "no rule changes".
4. **Aim:** a tick after the largest cart under 50 ms here. Count of calls may be asserted in the gate, never milliseconds.
5. Then the load script once with 200 and once with 300 phones, the ZIP built anew, **LOAD SCRIPT READY 3**: the numbers before and after, the ZIP's path. The full-length run of 16:00: its result too.
6. This and `SOCKETS` go into `main` in one PR; the lead opens it with the owner's word.

## From the fixer, 30 Dec 2026, 16:00: LOAD SCRIPT READY 2

Commit **`91eb798b3a05`**. `qr/02q-table-ordering` is merged in (`c1b5076fc`), then your points:

1. **Pass mark, 20 minutes a half:** in the script, on the page (both times and what was allowed), in T-20's row and the runbook.
2. **`SOCKETS` 2400**, comment, §7.1's table (build row B-36), test first. **300 phones, 2 + 2 minutes here:** PASS twice, 300 of 300 connected, no photo lost; the hub had at most 1488 files and sockets open (the old 1200 would have cut some), 321 MB, 18 % of one processor. No limit near.
3. **The PDF's drawer** loads when the guest door opens, never without a door; a loading error is logged and the door opens all the same. Test first.
4. **`--phones`**, 100 to 400, default 200.
5. **The ZIP for the owner, on this server, user `qb`: `/home/qb/qr-load-ready/qr-load-windows.zip`** (48 MB; SHA-256 begins `ae071e64a1af`). Built from that commit after a new client build.

Typecheck and lint: no error. Related tests: 5904 passed, 2 skipped (none by me). Still untried: everything on Windows, as listed below under READY. A run of the full length (20 + 20, from the Linux ZIP) is going on here since 16:00; its result comes into this place.

**FOR THE LEAD, new: the pauses after a largest cart have a place, and it is ours, not this server.** With the profiler on (300 phones): five kitchen ticks in a row stood 282 to 578 ms each, less than half a second apart, and once a single tick stood **1019 ms**, each after a guest's cart of 200 units. In the runs before it was seen as 212, 644 and 952 ms. For that time the hub answers nobody, staff included.

- **Where:** `tickPass` (`apps/hub/src/alerts/tick.ts:385`) → `firesDue` → `nextDueAt` (`packages/engine/src/tick.ts:749`) → `fillStation` / `fillCandidates` → `isQueued` (`queued.ts:29`) → `earliestLand` → `liveInterval` (`live.ts:208`), which packs the whole station again (`packStation`, `inFlightOf`) for each waiting line and each candidate time. It grows with the lines waiting at one station; it is on the read side, not in the writer.
- **Not the phones as such:** a staff order of the same size should do the same; I did not try that. It is 03a's engine, so I touched nothing.
- **What it does to T-20:** a staff order that falls into such a tick waits up to a second. With one largest cart a minute this can turn the restaurant's run into a FAIL by itself.
- An idea only: keep `liveInterval` per station for one `nextDueAt` pass, since state and `t` do not change inside it.

**Corrected:** the pause of 108 to 333 ms that I called "the first payment" is most likely the first `sweepOnce` (`apps/hub/src/auth/session-sweeper.ts:31`), 30 seconds after a start: the profiler shows 418 ms there, nearly all in SQLite itself, not in our code (I think the first checkpoint of the WAL). Once per start; harmless.

## From the lead, 30 Dec 2026, 15:05: the load script is very good; your four points

Read by the lead: it cannot reach the restaurant's hub, folder, service or printers. 02q goes into `main` today (PR #758); your script comes with the next PR.

1. **The pass mark:** `--minutes` 20 for each half by default (about 45 minutes in all). PASS when p95 with phones is at most **1.2 x or 30 ms more** than without, whichever allows more, for `SubmitOrder` and `CloseSplit` each, and no staff command fails. Nobody feels 30 ms. In T-20's row and the runbook too. The page says both numbers.
2. **1200 connections:** the restaurant has 350 seats, so more than 200 phones can come. `SOCKETS` becomes **2400**, 16 per address stays; the comment and §7.1's table with it, a test first. If your run with 300 phones shows memory or files at a limit, say so.
3. **The pauses:** nobody repairs them yet; the restaurant's PC tells. The PDF drawer may be loaded at the start of the guest door (never when the door is off), so that the first bill does not wait: do it, small. The largest cart, 107 to 147 ms: accepted.
4. **Also:** `--phones 300` as an option, not the default.
5. **First take `qr/02q-table-ordering` into this branch** (`main` is in it, the migrations are renumbered), then the four, the ZIP built anew, **LOAD SCRIPT READY 2** with the commit. Where the built ZIP lies on the server: write it here, so that the owner can fetch it.

## From the fixer, 30 Dec 2026: LOAD SCRIPT READY

Commit `8db6cabfb409`. **The ZIP:** clean tree, `pnpm --filter @pos/client build`, then `node tools/qr-load/build.mjs win32` → `tools/qr-load/dist/qr-load-windows.zip` (48 MB; Node from nodejs.org, checked, by the hub's own `package-hub.mjs`). One is built here (its code is that commit, its `manifest.json` names `d3d938389`, the status commit after it); it is not in Git. On the PC: extract, double-click `start.cmd`, about 25 minutes, one page. Runbook: `docs/runbooks/qr-load.md`.

**Tried here:** seven runs of 2 + 2 minutes on this server's disk, under `pos-heavy`; the last three with the script as committed: two with all on one machine (the last with freshly built pages), one from the unpacked Linux ZIP with `--second-computer` and `--phones-only` (the "second computer" was this same machine). In all three: 200 phones connected, 600 of 600 taps, 39 of 40 orders (the very first send finds empty carts), 2 largest carts, 60 scans, 60 videos, no staff error, no phone without an answer. 13 tests (count, verdict, refusals, demo data); seven faults put in on purpose each turned one red. Typecheck and lint: no error. No product file is changed.

**Untried, because there is no Windows here:** everything on Windows. Above all `start.cmd`; an address per phone (127.1.x.y: the start checks it and stops with a plain word if Windows does not give them; then nothing can be measured, and a second computer does not help, because its relay uses the same addresses); the questions of SmartScreen and the firewall; Ctrl+C and closing the window; a really separate second computer; the full 10 + 10 minutes.

**How it differs from an evening:** no printer (so no ticket or receipt is printed or queued), no stock counts, no cloud. "One of them the largest cart" is read as one in each minute.

**FOR THE LEAD:**

1. **The pass mark hangs on one or two orders.** 200 orders an hour are 33 in 10 minutes, so p95 is the second slowest. Here with 6 and 7 orders (p95 = the slowest) the same load gave FAIL three times (1.49, 1.66, 1.30) and PASS four times. The last three runs together, 18 orders without and 21 with phones: the middle one 19.5 and 19.0 ms, p95 25 and 29 ms (1.17); closing a bill 15.7 and 15.3, p95 21 and 21. So the usual order is not slower; now and then one waits some 10 ms. A FAIL on the restaurant's PC is quite possible although no person would feel it. Proposal: `--minutes 30` (100 orders in each half, about 65 minutes in all), or judge also by a figure in ms. The rule is as you wrote it until you say otherwise.
2. **1200 connections are just 200 phones.** `SOCKETS = 1200` in `apps/hub/src/guest/listener.ts` for all phones together; a browser opens up to six. With eight per phone the hub cut 8 to 10 photo loads in each run; with six, none. More than 200 phones that load photos within about a minute may lose some.
3. **Pauses of the hub's loop** (`numbers.json`, `slow`, names the second and the events):
   - The largest cart: 107 to 147 ms in the writer, every time (`submitGuestRound`; 204 events).
   - The first bill as PDF after a start: 160 to 190 ms, once. `drawPicture` loads `@resvg/resvg-js`, whose check `isMusl` makes a report of the whole process (171 ms). Linux only; Windows does not run that check.
   - The first payment after a start (`BillOpened`): 108 and 333 ms in the writer, once per start, seen in two runs. Cause not found.
   - Once 952 ms and once 212 ms right after a largest cart, only 13 and 32 ms of it in the writer; not in the other runs. Cause not found; it may be this server. The restaurant's PC will show whether it is real.

## From the lead, 30 Dec 2026, 12:45: the load proof's script (plan 13c; spec §7.1, §7.2, T-20a, T-20)

**For the fixer; QA rests.** The owner will give the restaurant's PC for one hour, closed. What runs there must be ready, tried here first, and simple: one file to copy, one command, one page of result. Build it on this branch under `tools/qr-load/`.

1. **What it does.** It starts its **own** hub, from this branch's code, in its own new folder and on its own ports, with a demo restaurant (4 floors, 88 tables, 150 dishes with photos). It never opens, reads or stops the restaurant's hub, its data, its service or its printers; the start refuses a folder that is not empty and a port that is taken. No cloud, no internet. At the end it stops only what it started; the folder stays until the owner deletes it.
2. **The phones,** as in T-20, over HTTP as real ones speak (join, menu, photos, the stream, cart, quote, send, call, bill): 200 phones; 5 cart taps a second in all, a quote after each change; 20 sends a minute, one of them the largest cart of C-3; 60 scans with a first menu load within a minute; 60 of them loading a 1.5 MB video within a minute. The limits of §7.1 stay on: a phone per address is wanted, so use loopback addresses 127.x if Windows gives them; if not, say what you did instead. If possible the phones come from a second computer (`--phones-only http://<address>`), since phones on the same PC take its processor: both ways, and the result says which.
3. **The staff** at the same time: `SubmitOrder` and `CloseSplit` as on a full evening (about 200 orders an hour), the kitchen's steps, and the open screens of the devices (their sockets and reads).
4. **The measure:** 10 minutes without phones, 10 minutes with them, on the PC's **real disk** with `synchronous=FULL`. Pass: p95 of staff `SubmitOrder` and `CloseSplit` with phones ≤ 1.2 x without, and no error of a staff command. Also say: p95 of a phone's cart tap, quote and send, refused calls by code, the longest pause of the hub's loop, memory, processor, the size of C-3's largest cart in ms.
5. **The result** is one plain page (HTML and text) with PASS or FAIL in words an owner reads, and below it the numbers for us. No names, addresses or keys in it.
6. **Windows 11 first** (the restaurant's PC), Linux too. No pnpm and no Git on that PC: a ZIP with its own Node, built by one command here as the hub's installer does it (look at how `windows-installer` packs). Runbook `docs/runbooks/qr-load.md`, short: before, start, what you see, after, what if it stops.
7. **Tests:** the counting (p95, pass or fail), the refusals of point 1. No timing assert in the normal gate (CLAUDE.md). A short dry run here (2 minutes each) under `pos-heavy`; the numbers of this server prove nothing, only that it runs. A Windows run is not possible here: write plainly what is untried there.
8. If the dry run shows something slow in our code, write it FOR THE LEAD with the place; repair nothing of the product by yourself.

End: **"LOAD SCRIPT READY"** with the commit and how the ZIP is built. No CI is started for it.

## From the lead, 30 Dec 2026, 11:30: line B is done

Thank you. Everything of yours is joined. Leave the kit as it is; no more work until a new word stands here.

## From the lead, 30 Dec 2026, 10:20: J-1 to J-3 are repaired

Very good round. **Fixer:** take `qr/02q-table-ordering` (the repairs are `c647cc57b2fa`), the kit from it, no reset needed, KIT READY. **QA, about 15 minutes:** the three, each once in Urdu too, and `suggested_from` ("taken" on Sales) after a menu change; what Sales counted before stays counted, so look at the difference. Then one short visit of two phones to Paid. **"QA CLEAN, joint round"** with the commit, or what is wrong; pushed at once.

## From the lead, 30 Dec 2026, 09:10: joined; one joint last round

Phases 7 and 8 are DONE. Thank you both, very good work. They are in `qr/02q-table-ordering` now, with Phase 6.

1. **Fixer:** take `qr/02q-table-ordering` into this branch (it is ahead of you, no conflict is expected), the kit from that commit, with a **reset**, KIT READY, joint round. From now you push no product code: a bug of the joined code goes to line A.
2. **QA, about 40 minutes: only where the phases meet.** (a) Designs A and C with dishes of the day, "most ordered", a video and a suggestion, 320 and 390, English and Urdu. (b) A one-tap button with a must and 2 in it: the page says (2), the price of two, two go in; a suggestion for two the same way; the price on the button is that of all. (c) A dish made again: once on the phone, "made again, no charge" on the page and in the PDF, the names' amounts and the owner's report count it once; after the meal it is offered as one. (d) Table QR: a gone dish in a one-tap button is named at Save, a gone dish of the day or category does not stop it, orders off always saves. (e) The hub's line cut for a minute with a suggestion open and the bill open. (f) One whole visit of two phones to Paid: phone = PDF = desk.
3. Bugs as **J-1, J-2 ...**, at the end **"QA CLEAN, joint round"** with the commit. The fixer copies it here and pushes at once.

## From the lead, 30 Dec 2026, 08:50: your five findings

Very good, M-2 was new and line A had not seen it. **M-2 is repaired** on `fix/02q-old-faults`, `7e10c6c91923` (05 v1.0.108 PC-7); M-3 (PC-4 to PC-6) and M-4 too. M-1 (tax inside shown as a rounding) and M-5 ("Rs" and its number on two rows) are Later, mine. Line A does the second look; **you go on with P8-8:** the kit on this branch, QA looks at the two, then State READY FOR MERGE.

## From the lead, 30 Dec 2026, 08:00: the money check is taken back

1. **Stop the job of 07:45, points 2 to 4.** Line A had done it already; its results came at 07:46, after I wrote to you. If QA has begun: write what it has, no more. Do not reset for it. A second look at the repaired branch comes later, and then the lead says here who does it.
2. **Now, for the fixer: point 5,** P8-8 (the parts of a deal on the bill's page and the PDF) and the invoice number only after Paid. Then the kit on this branch, QA looks at the two, State READY FOR MERGE. Line B.

## From the lead, 30 Dec 2026, 07:45: Phases 7 and 8 are good; now the money check, by the owner's word

1. **Phases 7 and 8:** the lead has read the whole difference; no test skipped or loosened. Very good work. They are joined with Phase 6 when line A is clean.
2. **The owner wants three money faults of `main` repaired in `main` before 02q** (his word, 05:38): QA looks at them, then the lead opens the one PR. Line A was asked at 06:10 and is still at Phase 6; **you do it now, line A does not.**
3. **Fixer, now:** QA saves its notes ("NOTES SAVED"); then the kit from **`fix/02q-old-faults`, commit `402a556730a0`** (= `main` and the repairs, nothing of 02q), with a **reset** (the data has 02q's migrations, `main`'s hub cannot read it), then **KIT READY, money check**. Phones, QR cards and Table QR are not in this build: leave them dead. If it does not start on that code in half an hour, stop and write why here.
4. **QA, about an hour. Write the expected rupees by hand before each tap. No question to the owner: the job and both resets are ordered here.**
   - **M1, the return (RT-1).** Tax inside the prices, 16 %, service charge 10 %. A paid bill returned dish by dish gives back exactly what was paid; one dish returned gives its price, its part of the service and that part's tax. The same with tax added to the prices, and with no service charge: as before. Cash and card, the credit note on paper, the drawer at the end.
   - **M2, money taken and the desk says "nothing was taken" (P1-4, PC-1 to PC-3 in 05 v1.0.108).** A dish not weighed: Paid takes nothing and says why. A void asked for between the money and the close: the desk says "Rs X is taken", never takes it twice, closes when the void is decided; the same from a second counter, and after leaving the bill and coming back. The drawer has the bill once.
   - **M3, delivery cash due (P1-18, 12 DR-3).** Tax added to the prices: the sum the cashier reads out before Send = the board = the bill = the rider's slip. "They give" below the sum is refused, above it the change is right. Prepaid, free delivery, tax inside the prices, Urdu.
   - **Then one look each, they are on the same branch:** a table paid and ordered again, Split: only the unpaid round can go, the new table has its bill and can be cleaned (02a DN-109); Open orders on the dine-in floor lists the tables' orders (02b OO-1); an order taker who signs out: the alert still reaches the next in line (01d FB-1).
   - Bugs as **M-1, M-2 ...**; at the end **"QA CLEAN, money check"** with the commit, or what is wrong. The fixer copies it here **and pushes at once**. What is wrong in the repairs the lead repairs on that branch, not you.
5. **Fixer, while QA checks, on this branch: P8-8, yes, build it as you propose** (the parts of a deal under its line, no price of their own, on the page and the PDF), and the invoice number of a half paid bill off the page until Paid. The printed receipt is the lead's. After the money check: the kit back on this branch, reset, QA looks at these two, then the State line READY FOR MERGE. Line B.

## From the lead, 30 Dec 2026, 06:45

1. **P8-5: yes.** After Paid the time the invoice was issued, as on the printed receipt; before Paid the time of the look. Put the new word into 02q §3.12 (B-34) with your commit; no version bump beyond the build row.
2. **P8-7: accepted as built.** One line in the cart is what the guest expects, and the number is a hint for the owner, not money. Close it.
3. **The printed receipt** (weight over the name): the lead repairs it with the old faults of `main`. You the PDF only, as you say.
4. **`pos-heavy` held for over 20 minutes:** look whether the other job still works (`ps`, its processor time). If you need it and `free -m` shows 7 GB or more available, run your related tests beside it without the lock, `--maxWorkers=1`. Never stop a process of line A. Say here when it happened.

## From the lead, 30 Dec 2026, 05:15: go on, both ways

1. **Phase 8 may begin now:** KIT READY for Phase 8 at once. Do not wait for 2.
2. **P7-8 and P7-12: repair them here, as you propose** (tests first; two commits with nothing else in them). Line A is told to leave both alone. P7-8: "Our order" and "Our table" open at their top, also when the page changes by itself after a Send; the menu comes back where the guest left it. P7-12: `z-index: 4`. QA looks at both in the Phase 8 kit; then "QA CLEAN, Phase 7".
3. **So that you never wait again:** a fault of Phases 1 to 6 that keeps one of your phases from being clean, small and in the guest page, you repair here yourself and write one line under "For line A". Not alone: money, tax, bill, printing, a migration, or more than about 50 lines.
4. QA's six remarks: 1, 2, 3, 4 and 6 went to line A; 5 is `main`'s, Later. Thank you.

## From the lead, 30 Dec 2026, 03:35: old builds

1. **Right not to delete against your settings, and no need to ask the owner again.** The lead gives him one line that removes the old builds of both kits (the running one and the two newest others stay). "Keep only two" in your prompt means: do not build more than QA needs; removing is not your work. Under 8 GB free: "FOR THE LEAD".
2. Questions like this one go here, not to the owner; he is asked class B only.

## From the lead, 30 Dec 2026, 03:30: Phase 5 is DONE and merged in here

1. This push of the lead brings Phase 5's last repairs (P5-37, P5-38, P5-39) and nothing new of Phases 7 and 8. The pull is a fast-forward if you have not committed; else merge. Build it with your first batch of repairs, not for its own sake: QA goes on with what it has.
2. Your kit, your proof and the memory numbers: very good. The own `TMPDIR` for e2e: right.
3. From here the repairs of Phase 6 come after Phase 6 is DONE, in one merge, again by the lead.
4. The kitchen's cards look a little different now when the screen is full (03b LF-2: a row is as tall as its tallest card, so that an allergy note can be read). Not a fault.

## From the lead, 30 Dec 2026

1. First your own kit (prompt, step 1A). Take your time for the search over the ports, folders and database names: a mix-up with line A costs both of us a day.
2. The first thing after the kit is up: `free -m` with both lines at rest and during one `pos-heavy pnpm -w typecheck`, into this file.
3. Phase 5's last two repairs were not yet looked at by QA when this branch was made. The lead brings what comes after them.
4. **The lead's check of this branch:** typecheck clean, 922 related tests, `02q-journey` 2 of 2. Once, in the first run after a new build, its first test looked for the kitchen ticket (`tickets(mark, 'karahi')`, line 129) before it was printed; alone it passed twice. It asks once, right after "Order received"; the printer comes a moment later. With your first push let that line wait for the ticket (`expect.poll`), same number, nothing loosened.

## The fixer, line B

**QA CLEAN, joint round, commit `c647cc57b2fa`** (QA, 30 Dec 2026, 10:29). J-1, J-2, J-3 closed, each in English and Urdu; "shown" 3 to 5 for two guests; after a menu change two stay two, and "taken" on Sales 0 to 2 sold, Rs 1,040. A visit of two phones to Paid: 3,950 + 198 + 664 = 4,812 on both phones = PDF = desk; the owner's day 26,883, counted by hand. Points (a), (c) and (d) were tested at `76e8313d78ad` and not again: between the two only `Menu.tsx`, `OurTable.tsx` and their test differ under `apps`. In the retest the phones' lines were cut, not the hub (that was done at `76e8313d78ad`).

**Kit's state, 30 Dec 2026, 10:32** (`c647cc57b2fa`): 02q: 23 bugs (20 of line B, 3 of the joint round), all class A, all closed. M-1 to M-5 belong to the money check of `main`. 0 decisions. `/srv/pos-heavy/lowest`: 4252 MB free, 2026-12-30 06:53:20.

**KIT READY, joint round, 30 Dec 2026, 09:18, at `76e8313d78ad`** (with a reset; `qr/02q-table-ordering` was in this branch already, fast forward). Tried before it was given: a deal from the phone to Paid, page right (4,044). No product code from line B since `274913251`.

| Bug of the joint round | Severity | What QA saw | Where |
|---|---|---|---|
| J-1 closed 10:28 | minor | Our table, the bill open, the hub away, "Keep the bill (PDF)" tapped: "No connection. Check the Wi-Fi." is right, but it stays when the line is back, until the button is tapped again. English and Urdu, hub stopped or only the phone cut | `OurTable.tsx`, the PDF button's `setProblem`: P6-17's `useBack()` (`stream.ts`) is not used there |
| J-2 closed 10:28 | minor | Sales, "What their phones offered beside a dish": one question to one guest is counted again each time its bar comes back (a dish's page opened and closed, the line lost and back): "shown 6 times" for two guests asked once each. Sold and rupees are right | `Menu.tsx`, the effect that tells the hub "shown" runs again when `pair` was null in between |
| J-3 closed 10:28 | minor | A suggestion of two ("2 x Chicken Biryani with it?"), its page open with "(2) 1,040": when **any** dish of the menu changes meanwhile (a price, one archived), the button falls to one, 520, without a word, and one goes in | `Menu.tsx:469` and `:478` compare the object of the dish, not its `item_id`; a new menu has new objects. The same line may lose `suggested_from`, so "taken" on Sales: not tested |

**QA's word on the joint round** (30 Dec 2026, 09:47, `76e8313d78ad`): all six points done, NOT CLEAN yet. Right: (a) designs A and C, 390 and 320, English and Urdu; (b) but for J-3; (c) a dish made again: one line, "made again, no charge", sums unchanged on page and PDF, the report counts it once; (d) Table QR; (e) but for J-1 and J-2, nothing goes in twice; (f) one visit to Paid: phones = PDF = desk (4,872 cash, 4,410 card). Remark on (d), not a bug: an owner's page that was probably open since before the new build saved once without the stop at the gone dish; after a reload it stops.

**FOR THE LEAD: what line B's QA had found in the money check on `402a556730a0` when your word of 08:00 was read (30 Dec 2026, 08:30).** It is stopped, **not clean and not finished**. The sums of M1, M2 and M3 were right in every case QA did (returns with tax inside and added, cash and card, with and without service; delivery screen = board = bill = rider's slip, prepaid, free delivery, Urdu). **Not tested by us, in case line A did not either: Split of a paid table (DN-109), Open orders (OO-1), the alert after a sign out (FB-1), and the drawer count at the end.** Please compare with line A's results. **Two of the five are major (M-2, M-3).** I looked for the places in the code only, I repaired nothing of it.

| Bug | Severity | What QA saw | Where |
|---|---|---|---|
| M-2 | **major** | Sana took the money (card Rs 2,100; again with cash), the close was refused, Imran closed the bill at a second counter. Sana's desk: "Imran paid this. If you charged a card, cancel that charge now." It is her own payment that closed it: who obeys gives the guest the money back and the bill stays paid. The books are right (one payment, one close) | `paidElsewhere()`, `DeskScreen.tsx:159`: looks at who closed, never at whose payment it was. The words are old, the way there is new with PC-3. The function is the same in 02q |
| M-3 | **major** | A void approved after the money: bill Rs 1,044, taken Rs 2,320. The desk never says "give back Rs 1,276", and Final bill stays grey | P1-23 / PC-4: repaired in 02q by `152f65d32`, not in this build (05 v1.0.108 has PC-1 to PC-3 only) |
| M-1 | minor | Tax inside the prices: the desk's bill adds the tax and takes it away as "Rounding -Rs 293"; the total is right | `packages/domain/src/billing/summary.ts:179`, the same in `main`; the desk's side of P4-20 |
| M-4 | minor | Urdu desk: the reason why the bill can't close is in English | `ur.ts` has no `billing.blocks.void_pending`, `weight_pending`, `tax_unresolved`; 02q has none either |
| M-5 | minor | Urdu, new delivery, "Read it back": "Rs" ends one row and "1,250" begins the next; the sums are right on screen, board, bill and rider's slip | `DeliveryPanel.tsx:471` |

**KIT READY, Phase 7, 30 Dec 2026, at `c75d80bd0b42`.** Line B's own kit: a new restaurant, an empty bug list, databases `lineb_qr_kit` and `lineb_qr_kit_base`, every port + 10000 (also the inner ones that nothing refuses: hub 13300, its helper 13301, cloud 14300, printers 19301 and 19302, guest door 18090).

- **Proof before the first start:** a search over the kit (`README.md`, `kit.sh`, `src`, data) for 7777, 3001 – 3006, 3011 – 3016, 3099, 3300, 3301, 4300, 8090, 9301, 9302, `localhost:4000`, `/home/qa`, `pos-qa` as a command, `pos_qr_kit` and `pos_test` found nothing. The PIN 7777 of one waiter became 7070, so that the search stays clean. One "4000" is left: four seconds, in a list of times. Line A's data, slips, state and old kits were moved out of the kit's folder (`~/kit-from-a-rest`); nothing of the kit reads them.
- **The kit's actions, tried in Chromium:** a table served by a tap ("Everything is on the table"), only a part, one dish by the hub's guess ("Enjoy your food"); sent today 9, 10, a tie; what was offered today. The seven videos sent to the cloud: two taken, five refused with their own reason (not_mp4 twice, codec, too_long, too big).
- **In Google Chrome, on the phone page:** the video of the dish of the day (H.264) moves by itself, without sound; "Raita with it?" with + 120 after a Karahi, counted once.
- **Memory:** both lines at rest 11.6 GB free of 16 (`free -m`: used 4,378 MB, available 11,609). During one `pos-heavy pnpm -w typecheck`, with both kits up: 6.1 GB free at the lowest; my kit was building its restaurant and a Chromium was open in the same minute, so the typecheck alone needs less. `/srv/pos-heavy/lowest`: 6260 MB free, 2026-12-30 02:41:10 (its own reading, every 20 seconds). Disk: 22 GB free.

**QA CLEAN, Phase 7, commit `ce64bfae0bb1`** (QA, 30 Dec 2026, 07:02). The last round was done on `cb97e9131700`; on `ce64bfae0bb1` P7-8 and P7-12 (390x844 English and Urdu, 320x640 English), 7.6 and 7.11 once more. All bugs of Phase 7 are closed, no decision is open.

**QA CLEAN, Phase 8, commit `ce64bfae0bb1`** (QA, 30 Dec 2026, 07:18). The last round on this commit: 8.1, 8.2, 8.3, 8.7, 8.10, 8.11, 8.12, no new blocker or major; money right to the rupee: day 163,360, 41 QR orders, 116,456. Not repeated on this commit, OK on `cb97e9131700`: 8.4 to 8.6, 8.8, 8.9, 40 lines, the other sizes, the owner's report in Urdu. Remark: an order not yet paid counts in "orders" on Sales, its rupees only after Paid.

**Checks of the fixer:** at `ce64bfae0bb1` typecheck clean, lint 0 errors, `vitest related` of the hub's changed files 5,626 passed, 2 skipped (523 files). The phone's files did not change after `0fa89af4b`: there 105 related tests passed and `02q-journey` 2 of 2; the journey was not run again after the last two repairs, which are of the hub's PDF only.

**Kit's state, 30 Dec 2026, 07:27** (tested commit `ce64bfae0bb1`): 20 bugs, all class A: 19 closed, 1 for the lead (P8-8, minor). 0 decisions.

**P8-8 built, `274913251`** (point 5): the parts of a deal under its line on the page and in the PDF, all of them however many rows they need; a free option that is a dish itself stands there too (it was missing the same way); the numbers of invoices, and of the authority, only after Paid. Checks at `274913251`: the three new tests failed first; typecheck clean, lint 0 errors, `vitest related` of the hub 5,628 passed, 2 skipped, `02q-journey` 2 of 2. RESTART READY at `274913251499` with a reset, 08:36; QA looks at the two.

**QA CLEAN, P8-8 and the invoice number, commit `274913251499`** (QA, 30 Dec 2026, 08:43). The parts under the deal, once and twice, English and Urdu, page and PDF; page = PDF = desk (19,355 cash, 17,519 card). Half paid: no invoice number on either phone nor in the PDF; paid: both numbers. Not tried by QA, only by the hub's tests: a list of parts longer than one row of the PDF, the authority's number while half paid. In no test and not in the demo menu: a free option that is a dish itself.

**Kit's state, 30 Dec 2026, 08:45** (tested commit `274913251499`): 02q: 20 bugs, all class A, all closed. Money check of `main`: M-1 to M-5, all with the lead (answered 08:50). 0 decisions. `/srv/pos-heavy/lowest`: 4252 MB free, 2026-12-30 06:53:20.

**Answered and built (above): P8-8 (minor), the parts of a deal on the guest's bill.** The bill on the phone and the PDF show "1 x Family deal 3,320" and nothing under it; the menu says 3,200, so nobody sees that Roghni Naan is 120 more. The printed receipt and the cart name the parts. It is so on purpose since Phase 4 (`bill.ts`: "a deal shows as the deal"), and M-4 has no word on it. Proposed: the parts stand where a dish's options stand (`options` of the deal's line: "1 Chicken Karahi Full, Hot", "4 Roghni Naan"), without a price of their own; no new field, no sum changes, page and PDF get it at once. It is the bill, so not without you: build it here, or leave it as it is?
Remark of QA on the same page: the phone's page (not the PDF) shows the invoice number of a half paid bill. The same repair could leave it out until Paid.

The lead's answers of 06:45 are done: P8-5 built (the word is in §3.12, B-34), P8-7 closed. `pos-heavy` was held by line A's `vitest related` from 05:21 to about 06:00; it worked all the time. My own took 33 minutes (`bill-pdf.ts` pulls in 523 test files of the hub). I ran nothing beside the lock.

For the lead, with the printed receipt: Figtree is drawn 4 to 12 % wider than `SLIP_FONT_WIDTHS` says (weights 400, 500 and 700 come out equally wide, measured with resvg), so a long name can reach its amount on paper too. In the PDF I leave room for it.

| Bug | Severity | State |
|---|---|---|
| P7-1 Table QR: the category boxes stick to the name before them | minor | closed |
| P7-2 Owner app: a size stands twice in the lists of dishes | minor | closed |
| P7-3 A refused video says nothing on the screen | major | closed |
| P7-4 Watch takes the X of the dish's page away | major | closed |
| P7-5 The mark "Most ordered today" moves the list | minor | closed |
| P7-6 After Paid the red button still says "See the bill, or ask for it" | minor | closed |
| P7-7 Design C, Urdu: the mark is tiny and in other letters | minor | closed |
| P7-8 "Our table" opens where the menu was scrolled to | major | closed |
| P7-9 "Who added what" after two tables were joined: one name twice | minor | closed |
| P7-10 "Something more?": the rows slide under the finger, a second tap adds another dish | major | closed |
| P7-11 The day is closed: yesterday's dish still says "Most ordered today" | minor | closed |
| P7-12 Design A, menu scrolled: "Order received" lies under the dish's name and picture | minor | closed |
| P8-1 PDF: the weight is printed over the dish's name | major | closed |
| P8-2 PDF: an Urdu name touches the price above, a stray "x"; a long name looks different | minor | closed |
| P8-3 PDF of a half paid bill: what is left is missing, an invoice number is there | minor | closed |
| P8-4 The button of an old bill names another tab's table | minor | closed |
| P8-5 PDF: a new time after a restart of the hub | minor | closed |
| P8-6 Bill off, paid: a heading "Bill" over nothing | minor | closed |
| P8-7 The owner's report counts what was added by hand as sold by the suggestion | minor | closed: the lead accepts it as built |
| P8-8 Bill and PDF: the parts of a deal are not named | minor | closed |

P7-5: the mark lies over the photo; without a photo in the card's upper edge (6 px more there in design A, on every card, so that nothing moves). Measured in Chromium with and without the mark: designs A and C, English and Urdu, 390 and 320 wide, all cards the same height.
P7-6: one step of `guest.test.tsx` ("paid: the bill as it was paid") now looks for "See the bill", because that is the button's new word after Paid.
The lead's merge of 03:29 is in, and in QA's kit since `cb97e9131700`.
P7-9: hub test first (`calls.int.test.ts`, `names.test.ts`). One row per phone would need to know that a phone which scans again after a join is the same one; nothing stores that.
P7-10: rows measured in Chromium, in the order, sold out or free: the same height (designs A and C, English and Urdu, 390 and 320).
`/srv/pos-heavy/lowest`: 4252 MB free, 2026-12-30 06:53:20. Disk 27 GB free.

**With this push (tests only, the product is as tested):**
- `pnpm -w typecheck` was not clean here: five errors in two test files of the cloud (`menu-photos.int.test.ts`, `table-qr.int.test.ts`: `buildSnapshot` answers `Record<string, unknown>`). Types added, no assertion changed; now clean.
- Your point 4: `02q-journey` waits for the ticket (`expect.poll`), same number. 2 of 2 on the tablet project; lint 0 errors.
- For your scripts: e2e of line B needs its own `TMPDIR` (`/dev/shm/qb`): Playwright's results folder in `/dev/shm` belongs to line A's user.

**Kit for Phase 8, being prepared (30 Dec 2026):** page `/report` on 13099. Tried: the owner's day pushed at once; the second restaurant gets the same day (together: the double) and a day from before this build. The fiscal number on a bill that was paid: in the hub and on the phone's PDF (04:52, prices with tax inside, 10 % service charge). **Ready:** as soon as Phase 7 is clean, or the lead lets Phase 8 begin before, KIT READY for Phase 8 follows at once.
QA, 04:49: the last round of Phase 7 is done, nothing new; it writes QA CLEAN when P7-8 is repaired or decided. P7-12 may stay, listed. Of 7.7, reduce motion, data saver and an old phone were only read in the code.
First backup of line B: 30 Dec 2026, 02:44.

## For line A

(faults of Phases 1 to 6 that this line met: one line each)

- Owner app, item form, the photo field: why a photo was refused is in the page but hidden (`PhotoField.tsx`: `pos-field__error` shows only inside `pos-field--error`; same fault as P7-3 in the video field). Seen in the code, not tried on the screen.
- **P7-8 (major, FOR THE LEAD):** the guest's three tabs share one scroll place (`GuestApp.tsx`, the tabs are of Phase 1; your branch has no scroll repair either). From a scrolled menu "Our table" opens in its middle: after the meal "Everything is on the table" and "Something more?" are above the screen. Back on "Menu" the list stands elsewhere. Wanted: "Our order" and "Our table" open at their top, the menu comes back where the guest left it; also when the page changes by itself from "Our order" to "Our table" after a Send. Seen by QA at 320x640, design A, Urdu and English. Not repaired here (prompt: no repair of Phases 1 to 6 in line B). Phase 7 waits for it, so please bring it in soon, or say that line B may repair it.
- **P7-8 and P7-12 are repaired here** (`1bd910ea5`, `62aa1d5f3`, the lead's word of 05:15); line A leaves both alone. What was found:
- **P7-12 (minor):** on a scrolled menu the strip "Order received, Sara sent it" lies under the name, the picture and the mark of the dish that passes there. Cause: `guest.css` `.gq__over` has `z-index: 1` (Phase 4, `dee07ffc2`), the cards' words, `+` and mark have 2 and 3. Proposed, not built here: `z-index: 4`, as the tabs; the popups (5) stay above it. "Reconnecting..." has 6 and is right.
- From QA's notes, remarks and not bugs of the kit; not looked for in the code: (1) design C, Urdu, 360: an English description is cut at its front; (2) "Our order" at 320: "added by ..." loses the name; (3) a bill left open on a phone does not move on while others pay; (4) the menu behind an open dish page scrolls along; (5) after "Move to G2" the waiter's own tablet says "This table changed, refreshed" and opens "Seat at G1"; (6) after Remake the guest's bill has a second line "Fish (per kg) 0" without a word, and Our table shows the fish twice.

## Later

(faults that `main` has too)

- Staff queue: a size stands twice in the name of a refused dish (`QueuedPaidNotice.tsx`, `QueueLog.tsx`: name + size, but the name has its size already, 01c §3.2). Seen in the code.
