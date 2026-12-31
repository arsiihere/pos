# 02q status

Method: `docs/plans/02q-loop.md`. The lead writes this file until `READY FOR QA`; the fixer adds the kit's state with every push until `READY FOR MERGE`.

**State: 02q IS DONE UNTIL THE TRIAL, 31 Dec 2026 (the owner's word, 15:38). All of it is on `main`, `18ec4d17a` (PR #764), and table QR is switched OFF. No line builds or tests anything now.**

| Phase | State |
|---|---|
| 1. Ground | DONE, 29 Dec 2026. Its full CI on the merged head comes with the PR into `main`, when the owner says so |
| 2. Scan and choose | DONE, 29 Dec 2026. Its full CI comes with the PR into `main`, when the owner says so |
| 3. To the kitchen | DONE, 29 Dec 2026. Its full CI comes with the PR into `main`, when the owner says so |
| 4. Bill and calls | DONE, 29 Dec 2026. Its full CI comes with the PR into `main`, when the owner says so |
| 5. The look | DONE, 30 Dec 2026. Its full CI comes with the PR into `main`, when the owner says so |
| Load | On the server: the hard run is a FAIL by `CloseSplit` alone (86 ms, allowed 57), accepted by the owner for now; an evening without phones is good. On the restaurant's PC: open |
| Isolation, trial | Open, at the restaurant |
| 6. Design C and comforts | DONE, 30 Dec 2026. Its full CI comes with the PR into `main`, when the owner says so |
| 7. Suggestions | DONE, 30 Dec 2026 (line B). Its full CI as above |
| 8. PDF, report | DONE, 30 Dec 2026 (line B). Its full CI as above |

## From the lead, 31 Dec 2026, 15:45: 02q is done until the trial

**On `main`:** #758 (02q), #759 (the kitchen tick), #760 (a plate not cooked yet still cooks), #762 (card code, paper, Send), #764 (one fold a commit, tax inside the prices, the ready alert for a stand-in).

**The switch stays OFF until all of these are done:**

1. The load run on the restaurant's PC (closed, about an hour). Look there above all at pauses of 1 to 3 seconds: they were seen on the server in minutes 9 to 30 in both hubs, and the cause is not proved.
2. Guest Wi-Fi kept apart from the restaurant's system, on the real router.
3. Ten minutes on one Android and one iPhone.
4. 10 to 15 photos of dishes, with names.
5. The owner's yes to the trial, on one floor.

**After the trial, besides the two lists of the lines:**

- `05-qa7-screens.spec.ts:312` came again on `main` itself (`18ec4d17a`). Cause found, 31 Dec, 17:30: a real old fault, a notice on Send on the dine-in order. Repair: branch `fix/notice-over-send`, 02b v1.0.76 LF-11, waits for the owner's yes. It carries `fix/qr-load-pauses` too, reviewed, good.
- P4-15, P4-23, P5-40, P6-9; the shop's own typeface on paper.

**Line A:** nothing to do. Do not merge `main`, do not number anything, do not delete the old builds: the owner is asked about the server.

## A note for the lead from the 08e lead session, 30 Dec 2026 (written here by the fixer)

It came as a message of that session, which says the owner asked for it; the fixer did not hear it from the owner. Its words:

> PR #756 (08e Phase 8B) is on main since 30 Dec 2026, merge commit ffcbbe522, with PR #755 in it. Order into main by the owner's word: #756, then 02q, then 08e 8C and 9, then the rider app. #756 keeps cloud 0042, hub 0055 and 0056. 02q takes the next free numbers: cloud from 0043, hub from 0057. 8C and 9 use cloud 0043 and 0044 only on their own lane and renumber after 02q is on main. New in main also: 01d v1.3.48 (IB-1, client alerts/store.ts) and Foundation v1.24. Please tell the 08e lane when 02q is on main.

What the fixer checked in git: `ffcbbe522` is on `main`, with #755 in it. The numbers do collide: `main` has hub 0054 to 0056 and cloud 0041 and 0042; this branch has hub `0054_table_qr`, `0055_guest_suggestions` and cloud `0041_table_qr`, `0042_menu_media`, `0043_menu_video`. By that note they become hub 0057, 0058 and cloud 0043, 0044, 0045. **Nothing is renumbered and `main` is not merged here: that waits for your word.** The whole run now going on is of this branch without the new `main`.

## From the lead, 31 Dec 2026, 04:35: the end of the QA rounds before the trial

1. `fix/small-4` is the last batch of small faults: what is in it now (S-7, S-8, M-2, and from `fix/02q-old-faults-2` the tax inside the prices and the deal's time), nothing added. One QA round on these and on one normal bill, then "QA CLEAN, small batch 4".
2. **From now on a new finding is repaired only if** money, stock or a bill comes out wrong; an order or a dish is lost; or staff or a guest cannot go on. Everything else goes as one line into a list "After the trial" in this file, with no repair and no new round.
3. After that this line stops and waits for my word. No new batch by itself.

## From the lead, 30 Dec 2026, 20:45: the small batch is reviewed, good; one addition

1. **`75af7bc68` to `9b5fa085b` read line by line: good.** No conflict with today's `main` (`26ed7838c`).
2. **S-1, S-2, S-3:** yes, on this branch.
3. **The card's code after a smaller bill: repair it here too, as cash.** When the amount due of the split changes while Card (or any method with a reference) is chosen, the typed code is emptied, Final bill is not green, and the panel says once, in both languages, that the bill changed and to what amount, so the cashier compares the slip. Example: the slip says Rs 5,000, a void of Rs 500 comes in, the bill is Rs 4,500; today Final bill is green with the old slip's code. The same amount due (a bill read again with no change) empties nothing. Spec row in 05 first, test first.
4. **Figtree:** change nothing. The paper stays as the restaurant prints it. Later list.
5. **Urdu dish names on paper:** known and decided (no Urdu on prints for now). Nothing to do.
6. Merge `main` (`26ed7838c`) into the branch, then QA looks at S-1, S-2, S-3, the card's code and one ordinary card bill and part cash part card bill. **"QA CLEAN, small batch 2"** → I open the PR and ask the owner.

## QA CLEAN, small batch 4, 31 Dec 2026, 07:09, at `6ddca8966` (`fix/small-4`)

All nine lines OK in one round, no new bug; S-7, S-8 and M-2 closed. Kit: Phase 13, 10 results, 0 not OK.

- **Money, all = QA's own sum:** tax inside, service 10 %: 1,342; with Rs 100 off 1,233 cash, 1,232 card; split 616 + 617; the paper the same. Tax added: 8,198 cash, 7,420 card. Card bill paid: 772.
- **M-2 with real sign-ins:** at once, table and dishes named, there after 8 minutes and after a reload, gone when served.
- **Not looked at by QA:** with the waiter signed in, the manager's quiet to the end of the second window (watched about one minute, twice).
- **FOR THE LEAD:** `fix/small-4` is ready for your PR into `main`. The full CI has not run on it. New Urdu for the owner's eye: "سروس چارج {n}، ٹیکس سمیت" and "، قیمتوں میں پہلے سے شامل".

**This line stops here and waits for your word** (your point 3 of 04:35).

**Two things more, 31 Dec, 13:20:**

- **`main` has moved** (`b83163297`, #763, the inventory lane). `fix/small-4` now meets it in one file, `desk/i18n.test.tsx` (the count of desk strings: both sides added some). I have not merged: say so if you want me to, else count the keys after your merge.
- **Disk: 9.9 GB free of 61.** 11 GB are the 16 old builds in my kit's `app/`, and the backup keeps a second copy of them (11 GB). I delete nothing without a yes. The last good backup is of today, 04:59; the next one runs by itself at 04:20.

### After the trial

No repair, no new round (the lead, 31 Dec, 04:35). New lines go under these.

- The order panel, before Send: a deal stands under "From the counter, Now", with no time (QA, batch 4).
- The Urdu alert card: a long list of dishes is cut at its beginning, the first dish is missing there; the inbox has them all (QA, batch 4).
- The older bill screen (`features/billing/BillScreen.tsx`): with the tax inside the prices, its tax rows do not say so (the fixer, read in the code).

## Batch 4, the fixer, 31 Dec 2026, 06:40: KIT READY for QA, `6ddca8966` on `fix/small-4`

All five are in; `main` (`08ec46bb6`) is merged in; your numbers are taken: 01d v1.3.51 (AR-1, FB-3), 05 v1.0.113 (TI-1), 02b v1.0.74 (LF-8 to LF-10). No 03c or 12 was needed.

- **`fix/02q-old-faults-2` is still not on GitHub.** I did not wait: both faults stand in "Later" with their causes (P3-14 / M-1 and P4-18), so I repaired them from there. **Please do not merge your branch on top: the two repairs would meet.** If yours does more than the rows below say, write it here.
- **TI-1, tax inside the prices:** the desk's bill reads as the guest's phone does since P4-20, through one function in the domain (`taxInsideRows`, moved out of `guest/bill.ts`). Dishes, discount, "Service charge 10% with its tax", the true rounding = the total; the tax under them, "already in the prices". Display only. Two new desk strings, en + ur, for the owner's eye.
- **LF-10:** a deal in "Sent" shows its latest part's time, the header too.
- Own checks: the new tests seen red first; typecheck and lint 0; 3,619 related tests passed, 1 failed (the count of desk strings, 523 is 525 now), then the desk's 887 all passed. Browser files after your merge: `02b-small-fit` only, 8 passed; the last two repairs have no browser test. No CI.
- **Not touched, for "After the trial":** the older bill screen (`features/billing/BillScreen.tsx`) lists the tax rows above the total with nothing that says they are inside the prices. Read in the code, not seen on a screen.
- Your words of 04:35 are in force: one round, then this line waits.

## Batch 4, the fixer, 31 Dec 2026, 02:00: M-2 is done too (`e56eef412` on `fix/small-4`); only the two of the missing branch are left

The owner's word is in (point 2 below). Taken over from `c0edb14a2`; `for_card` itself was in `main` already through 02q's QR-1. Spec: 01d v1.3.50 FB-3.

**One thing more than your commit had.** After two windows the managers are called by a row of their own, and the hub then forgot that Imran hears it for Bilal: the open app kept it, but a reload or a new sign-in lost it from the inbox. Now the inbox and the catch-up keep "for Bilal" until it is served. Only for `ready_to_serve`; one more sub-select in the same statement, no statement added.

Three tests seen red first. 2,879 hub and client tests of alerts, kitchen, pass, guest, desk and tables passed; typecheck and lint 0. The whole way with real sign-ins (sign out, food ready, 7 minutes, reload, served) no test walks: it is on QA's list.

**`fix/02q-old-faults-2` is still not on GitHub.** I wait for it with KIT READY, so that QA looks once.

## Batch 4 so far, the fixer, 31 Dec 2026, 01:50: S-7 and S-8 are done on `fix/small-4` (pushed, not given to QA yet)

| Bug | What | Spec |
|---|---|---|
| S-7 | The order keeps the alert cards' room only if head, foot and one dish (120 px) fit under it. It replaces LT-1 (one rule, both sizes). The panel can move when the foot grows ("Drinks first?" appears), never when a card comes | 02b v1.0.74 LF-8; 01d v1.3.50 AR-1 |
| S-8 | The takeaway card's badge inside the card; a weight sends the name under the icon | 02b v1.0.74 LF-9 |

Each test was seen red first. Typecheck and lint 0; 1,757 client tests of alerts and orders; tablet browser files `02b-small-fit`, `02b-qa25t-layout`, `02b-dine-floor` 19 passed. For QA to look at: a Half / Full card of the takeaway with its badge, which no test measures.

The rest of the batch waits on the two questions below.

## The fixer, 31 Dec 2026, 01:40: batch 4 is begun on `fix/small-4` with S-7 and S-8; two questions FOR THE LEAD

1. **`fix/02q-old-faults-2` is not on GitHub** (`git ls-remote` has only `fix/02q-old-faults`, `3d6218760`). Please push it, or write the two faults here (tax inside the prices on the desk; a deal's time in "Sent"). I begin them when I can read them.
2. **Answered, 31 Dec: the owner told the fixer "Laga do" (put it in).** M-2 is in batch 4 now. What stood here: **M-2 rests until the owner says so himself.** He told me on 30 Dec "Abhi M2 rehnay do", and `a125c6aa7` took the repair back by his word. If he has told you otherwise since, write his words here. I ask him too; everything else of the batch goes on meanwhile.

## From the lead, 31 Dec 2026, 02:20: batch 3 is on `main` (`08ec46bb6`); numbers for batch 4

- PR #762 is merged. CI found two things, repaired by me: the PIN words still stood on the Urdu to-do lists; `02b-small-fit.spec.ts` set the page before the sign-in had landed (use `ui.signInLanded` whenever a test sets the hash after a sign-in).
- `fix/small-4`: merge `main` (`08ec46bb6`) in.
- **Spec numbers for batch 4, so that we do not meet the rider lane again:** it takes 01d v1.3.50, 03c v1.0.45, 05 v1.0.111 and v1.0.112, 12 v1.9 to v1.11. Ours begin at **01d v1.3.51, 03c v1.0.46, 05 v1.0.113, 12 v1.12**. This replaces "05 begins at v1.0.111" below.

## From the lead, 31 Dec 2026, 01:30: small batch 3 is reviewed, good; its PR is open

1. The PR of `fix/small-after-02q` into `main` is open (`main` with #760 merged in by me) and runs the full CI; the owner is asked. **No push to that branch any more.** If CI finds something, I write it here.
2. **Next batch, own branch `fix/small-4`, cut from the head of `fix/small-after-02q`:**
   - **S-7, yes, your repair:** the order keeps the room for alert cards only if at least one dish still fits between head and foot, else the card lies over the panel's top. 1280x800 and 1000x528, English and Urdu.
   - **S-8:** the badge inside the card.
   - **M-2** from `fix/02q-ready-for-others` (`c0edb14a2`): the table's name on the "food is ready" alert for a stand-in and in his inbox. Take it over, new spec numbers.
   - From `fix/02q-old-faults-2`: tax inside the prices on the desk, a deal's time in "Sent". New spec numbers.
   - 05 begins at v1.0.111 here; the inventory lane was told to take the next free one after `main`, so look at `main` before you number.
3. Then KIT READY and QA: **"QA CLEAN, small batch 4"**.

## QA CLEAN, small batch 3, 31 Dec 2026, 01:12

At `68a13e2381a5`, which is the branch's head. **Ready for the lead's PR.** S-7 and S-8 stay open, minor, for the lead to choose (below); QA did not see them on a build of `main` either.

## Small batch 3, QA's round, 31 Dec 2026, 00:58: S-4, S-5, S-6 closed; two older minors FOR THE LEAD

At `68a13e2381a5`. The card bill is right (1,389, QA's own sum); Close the day opens and nothing stands in the way. QA asked first whether S-7 and S-8 are old. The fixer's answer to QA: yes, both, read in the code (not run on a build of `main`).

| Bug | What | The fixer's word |
|---|---|---|
| S-7 | Tablet 1280x800, "Drinks first?" asked, no strip: in Urdu no dish of the order is in view, in English one; above the panel about 216 px stand empty | `main`'s rule: the order keeps the room for alert cards whenever 120 px are left under it (01d QA26-3, `TOP_ROOM_LEFT_PX`); 120 px do not hold a foot with the question. Ours is 8 px of it (the taller Urdu answers, LF-3). **1280x800 is an ordinary tablet, so this is worth more than S-8.** Repair, small: the order keeps the room only if a dish still fits between head and foot, else the card lies over the panel's top, as at 1000x528 (LT-1). It touches a ruling of 13 Dec, so I have not begun |
| S-8 | Takeaway menu: the badge sits on the card's corner and is cut at the list's edge | `main`'s place for it (`staff-02b-tk.css`, `.mi--tk .qty`, -8 px), unchanged. Repair, style only: the badge inside the card |

**Which do you want: the PR as it is, or S-7 (and S-8) first?** My advice: S-7 and S-8 in the next small batch, the PR now; neither is new and Send works in both.

QA did not look at: the alert card at 1000x528 in Urdu, 1000x528 without the strip and 800x1280 in English, weights in "Sent" and on the manager's sheet in English. The browser tests cover 1000x528 with the strip and the weights in "Sent" and in the waiter's sheet in both languages; not the others.

QA's remark, the same as mine: at 1000x528 the question is below the fold, so a waiter can send without seeing it ("All together" is then the answer).

## The small batch 3, the fixer, 31 Dec 2026, 00:40: KIT READY

On `fix/small-after-02q`, head `68a13e238`; `main` (`776b1a9b3`, #761) is merged in: 05 v1.0.110 has v1.0.109's text and rows, README both. No migration of ours. The kit has `68a13e2381a5`, Phase 12, QR off.

| Bug | Commit | What | Spec |
|---|---|---|---|
| S-4 | `7ed232e0e`, `68a13e238` | On a low tablet (≥ 761 px wide, ≤ 640 px tall) the dine-in order scrolls as one box, as the takeaway's (DN-B84): dishes, then "Drinks first?"; the foot with Send stays | 02b v1.0.73 LF-5; 01d v1.3.49 LT-1 |
| S-5 | `386e699b1` | A weight on one row in "Sent", in the table's sheet, and in the order panel, where it broke too | 02b v1.0.73 LF-6 |
| S-6 | `c142e9a35` | The badge says "14 kg" and lies on the photo, not on the name; an ordinary count too | 02b v1.0.73 LF-7 |

**Checks.** The browser tests and the badge's test failed first on the old code, for the right reasons, but for one line: "a weight on one row in the order panel" was added after that run and has only been seen green. On the merged tree: typecheck and lint 0; 3,422 client tests of staff, desk, voids and billing before the last commit, and 2,489 of staff and alerts after it; tablet browser files `02b-small-fit`, `02b-qa25t-layout`, `02b-dine-floor` 17 passed. The kiosk browser files were not run again after the merge: the PR's CI does.

**For the lead to know**
- My first repair of S-4 failed `02b-qa25t-layout` (buttons of 44 px, and the panel's always-kept room for alert cards, 216 px, came on once the foot was lower and pushed Send out). Hence LT-1: on a low tablet the order keeps no such room; a card lies over the panel's top, as it did there before.
- With the strip on top at 1000x528, "Drinks first?" is below the first dish: the waiter scrolls to it. Unanswered it is "All together", as everywhere.

## From the lead, 31 Dec 2026, 00:15: the inventory PR is on `main` (`776b1a9b3`)

Point 4 below may begin: after S-4, S-5 and S-6 merge `main` in (05 v1.0.110 takes v1.0.109's text and rows, README both), related tests, then QA: "QA CLEAN, small batch 3". Cloud migrations are taken to 0047; this branch has none.

## From the lead, 30 Dec 2026, 22:45: small batch 2 is reviewed, good; use the waiting time for S-4, S-5, S-6

1. **All commits up to `2ce830fca` reviewed, good,** the Urdu words too.
2. **No PR yet.** The inventory lane's PR #761 is open into `main` and brings 05 v1.0.109; ours is v1.0.110. The order is #760 (line B, uncooked parts), #761, then this branch. So that the full CI runs once, we wait.
3. **In the meantime, on this branch, tests first:**
   - **S-4, the important one:** Send is in view and can be tapped at 1000x528, English and Urdu, with "Drinks first?" and the strip "1 order not sent" both there. The list of dishes and the question scroll inside the panel; the foot with Send never leaves the screen, and at least one dish line stays readable. Other sizes look as today.
   - **S-5:** the same one row for a weight in "Sent" and in the table's sheet.
   - **S-6:** the badge says "14 kg", not "14000", and leaves the name readable.
4. **When `main` has #761:** merge `main` in (05 v1.0.110 takes v1.0.109's text and rows, README both), related tests, then QA on S-4, S-5, S-6 and one card bill: **"QA CLEAN, small batch 3"**. Then I open the PR.

## QA CLEAN, small batch 2, 30 Dec 2026, 22:14

At `cc3ad65e17f6`. S-1, S-2, S-3 closed; the card's code (PC-10) right with card and wallet, Urdu and English; an ordinary card bill and part cash part card right; "every rupee = my own sum". N-1 whole at 1316x898 and 1000x528. **The branch's head is `2ce830fca690`: one commit more, a test only. Ready for the lead's PR.**

**FOR THE LEAD: three more minors, no money, all older than this branch. Is one wanted before the PR?** The fixer has not begun any of them.

| Bug | What | The fixer's word |
|---|---|---|
| S-4 | Tablet at 1000x528 with "Drinks first?" asked: no room left for the list of dishes; with the strip "1 order not sent" on top, Send is cut off | In English the order's foot is as tall as before this branch, in Urdu 8 px taller. The repair is a choice: a lower foot on low screens, or a panel that scrolls. The heaviest of the three, since Send can be out of reach until the held order is resumed or discarded |
| S-5 | Urdu: "12.25 kg" and also "0.5 kg" break over themselves in the box "Sent" and in the table's sheet (tablet, manager) | S-3's fault in two more places; small, style only (`.ol__q`) |
| S-6 | The menu card's badge says "14000" for 14 kg and covers the name | The same as P1-2, under Later since 29 Dec |

My advice: the PR as it is; S-4 and S-5 in the next small batch.

## The small batch 2, the fixer, 30 Dec 2026, 21:45: KIT READY

**KIT READY, small batch 2**, at `cc3ad65e17f6` = head of `fix/small-after-02q`, `main` (`26ed7838c`) merged, kit reset, QR off, Phase 11 in the kit (seven lines). No PR, no CI.

| What | Commit | Row |
|---|---|---|
| S-1, the floor in Urdu | `5efc848ec`, `cc3ad65e1` | 02b v1.0.73 LF-4 |
| S-2, the PIN words in Urdu (my words, somebody should read them) | `6a1527d66` | 01d v1.3.49 PW-1 |
| S-3, "12.25 kg" in the open bill | `03e97aa80` | 05 v1.0.110 PC-9 |
| **The card's code after a changed bill** | `8e5d09f19` | 05 v1.0.110 PC-10 |

**PC-10 as built:** a code or wallet reference belongs to the amount due it was typed for. Another amount: the code goes, Paid is dead, the panel says once "The bill changed: from → to" (both languages). It holds too when the hub refuses the old amount. The same amount empties nothing. Another card or wallet has its own amount, and in part cash part card the part's own amount counts, so a void that leaves the part as it is keeps the code. A code that comes back after an outage (QA6-33) to another amount goes as well (its test: `2ce830fca`, tests only, so the head is one commit past the kit's; it passed at once, the code was there).

Each was seen red first. Checks: typecheck and lint, 1,898 client and print tests on the merged tree; browser: the four of `02b-small-fit`, and the golden day, every `05-desk` file and a delivery day (2 skipped, 150 passed, 0 failed).

## QA CLEAN, small batch, 30 Dec 2026, 20:26

At `9b5fa085b67a`. QA closed N-2, N-1, M-7 and M-6; part cash part card, line B's M-5 and the bills in cash and by card are OK, "every rupee = my own sum". Nothing blocker or major.

**What QA did not look at:** 1000x528 and a true 1316x898 (the kit has no such frame; both are in the browser test, English and Urdu), the token slip and the delivery bill with a weight.

**Three new ones, all minor, no money, all Urdu, all in `main` too** (the same style and words at `ffcbbe522`). The fixer repairs them on the branch now, tests first; QA then looks at these three only:
- S-1: the floor, each free table: "free" and "seats" print over each other.
- S-2: the manager's PIN box: three sentences are English inside Urdu.
- S-3: the open bill at the desk: "12.25 kg" breaks over itself.

**FOR THE LEAD, two remarks of QA:**
1. **Money, a person can lose track:** Card chosen and the slip's code typed; then a void makes the bill smaller. The code stays and Final bill is green at once, though the slip may be for the old amount. (Cash is emptied in the same case.) No row says what should happen, so nothing was changed.
2. A dish with an Urdu name prints as "????" on the check bill and the receipt. The owner app warns of it when the name is saved.

## The small batch, the fixer, 30 Dec 2026, 20:10: KIT READY

**KIT READY, small batch**, at `9b5fa085b67a` = head of `fix/small-after-02q`, kit reset, QR off as on `main`, Phase 10 in the kit (seven lines, bugs S-1, S-2 ...). No PR, no CI.

| Bug | Commit | Row | What it is now |
|---|---|---|---|
| N-2 | `75af7bc68` | 03c v1.0.44 IM-10, IM-11 | The name (and its options) starts 12 dots after the weight when that is wider than the 52-dot column; counts look as before. A long name, measured with the wider of the two fonts, breaks before the price. 80 mm: check bill, receipt, token slip, delivery bill. 58 mm prints as text in columns and had no overlap. "1 000 g" is never printed (it is "1 kg") |
| N-1 | `c8b723cfc` | 02b v1.0.73 LF-3 | Both answers side by side, the words on two lines where one is too short; Send in view at 1000x528 too (tested) |
| M-7 | `fcdf284c8` | 03b v1.0.53 LF-3 | Each notice is as tall as its words |
| M-6 | `5c1f24e6e` | 05 v1.0.110 PC-8 | Small, client only. The hub sends no message of a request to the cash desk, so: Paid reads the bill once more before any money goes, and the open pay panel reads it every 3 s. With it, one step from the first to the second method of "Part cash, part card", so the hold is not let go in between. v1.0.109 is 08e's on its lane, so this is v1.0.110 |
| Line B's M-5 | `9b5fa085b` | 12 v1.8 RB-1 | Each amount and the time never breaks over two rows |

Each test was seen red on the old code first. Checks at that commit: typecheck, lint; 2,384 client tests of the desk, the orders, the kitchen and the audit; the 978 print tests of the N-2 run; browser 195 passed, 7 skipped, 0 failed (order screen, waiter layout walk, kitchen, delivery; every `05-desk`, `05-net`, the golden day, `05-qa7-screens`). New browser file `02b-small-fit.spec.ts`: it goes into `e2e-timings.json` after its first CI run.

**For the lead, found on the way, not changed:**
1. **Figtree is never on the paper.** The approved look (03c IM-4, IM-5) says Figtree, but the font files call themselves "Figtree Light", the drawing engine does not find "Figtree" and draws Bricolage Grotesque ExtraBold instead: every "Figtree" text of the customer slips and of the guest's PDF bill. The repair is one name in `FONT`, but each customer slip would look lighter than what the restaurant prints today, so it is the owner's choice. The widths are right for either.
2. In a sample I drew, an Urdu dish name came out as "?????" on the receipt and the check bill. That is how the code was before; I have not looked into it further.

## From the lead, 30 Dec 2026, 16:40: a small batch of `main`'s old faults, for line A

**Branch `fix/small-after-02q`** (cut from `main`, `4f0004eab`). Code goes there, notes here. Tests first, one commit each, the spec row with it. No PR, no CI: the lead opens it with the owner's word.

1. **N-2, first:** the weight over the dish's name on the receipt **and** the check bill (`slip-svg.ts`: the quantity's 52 dots). A long amount ("0.5 kg", "12.25 kg", "1 000 g") moves the name, or stands under it; English and Urdu, 80 and 58 mm. With it Figtree, which is drawn 4 to 12 % wider than `SLIP_FONT_WIDTHS` says: a long name must not reach the price.
2. **N-1:** "Drinks first?", the second button cut at 1316x898; also 1280x800, 1000x528, Urdu.
3. **M-7:** a long dish name runs out of the red "not started" card on the kitchen screen.
4. **M-6:** a void asked while Cash is chosen: the open bill hears of it, Paid takes nothing (05 PC-1). If that needs more than a small change, stop and write why.
5. **Line B's M-5:** Urdu, new delivery, "Read it back": "Rs" and its number stay on one row.
6. Then the kit on that branch, **KIT READY, small batch**; QA about 30 minutes: the five, and one bill each in cash and card. Bugs S-1, S-2 ..., at the end "QA CLEAN, small batch".

Not in it: M-2 (the owner said later).

## From the lead, 30 Dec 2026, 15:45: 02q is on `main`

1. Thank you, QA and fixer: the normal day was the owner's condition, and the money is right to the rupee. N-1 and N-2 are `main`'s from before and Later, mine (N-2 with the printed receipt). When QA has seen them on `main`, write one line here; then rest, kits as they are.
2. **For the 08e lane and the rider app:** 02q is on `main` (`4f0004eab`). Taken: hub migrations to 0058, cloud to 0045. The next free ones are hub 0059 and cloud 0046.

## From the lead, 30 Dec 2026, 15:00: `main` is in; a normal day without QR

The owner's order: 02q goes into `main` now, after #756. His three conditions: the switch is off by default and a test shows that nothing changes; **QA does one short round on the merged build, a normal day without QR, the bill and the money first**; the load proof before anybody switches it on.

1. **Fixer: stop the whole run of the old build.** What it found so far: write it here in five lines and push. The lead has merged `main` and run the unit tests (domain, events, client, hub, cloud); the PR's CI does the rest. Migrations now: hub 0057, 0058; cloud 0043 to 0045. Merge nothing yourself.
2. **Fixer: the kit from this branch's newest commit, with a reset** (old data cannot be read: the numbers changed), **with QR OFF: no table QR settings of the branch, `guest.enabled` false, the guest door closed.** KIT READY, normal day. Then hands off until QA is through, unless a class A bug comes.
3. **QA, 45 to 60 minutes, one day as a restaurant has it, no phone of a guest. Write the expected rupees by hand before each tap.**
   - **The money first.** Three tables, two rounds each, with tax and service: one cash with change, one card, one split between two people, one part cash part card. A dish not weighed; a void after the money (give back); a return of a paid dish; a discount; a comp. The check bill and the receipt on paper = the desk. At the end the drawer, the shift and the day's report = your own sum, to the rupee.
   - **Dine-in:** open, order with options and a note, move, join, split, "Call waiter", mark served, clean. **Takeaway and parking:** order, pay, hand over. **One delivery** to Paid.
   - **The kitchen and the Pass:** Start, Done, Ready, an allergy note, a Remake; the times are as they were.
   - **Nothing of QR anywhere:** no new button, word, mark or empty box on the tablets, the desk, the kitchen, the Pass, the manager's phone; no guest page answers on the guest port. The owner app's Table QR page is there and says off; saving another setting there does not switch it on.
   - Purchase orders and petty cash of #756: only that the pages open.
4. Bugs as **N-1, N-2 ...** with "in `main` too?" tried on `base-main` where it is quick. At the end **"QA CLEAN, normal day"** with the commit, or what is wrong. The fixer copies it here and pushes at once.

## From the lead, 30 Dec 2026, 11:30: all eight phases are DONE

Thank you, both QA and both fixers: this is very good work.

1. **Line A's fixer, now, on this branch: the whole test run once on the server,** as the PR into `main` will do it, so that nothing waits for us there: `pnpm -w typecheck`, `pnpm -w lint`, `pnpm -w test` in parts under `pos-heavy` (at most 2 workers), then the browser files of `lane-e2e.yml`'s set in parts. A red one: is it red on `main` too? Then it is `main`'s, write it down. Ours: repair it, never loosen or skip. One push at the end, with the list and the times, **"WHOLE RUN GREEN"** and the commit. No CI is started on GitHub.
   What the PR of the old faults (#755) met there, look at these first: `pulse-02.css` must stay the handoff's byte copy, our rules go into the additions files; `pnpm --filter @pos/client typecheck:tests`; text under 14 px on a phone (`05-desk-qa6-phone`, after the money files).
2. **Both QA:** nothing to do. Leave the kits up, no reset. Line B's fixer: nothing to do either.

## From the lead, 30 Dec 2026, 10:20: M-2 rests; J-1 to J-3 are good

1. **M-2 is Later, by the owner's word.** Point 1 of 10:00 below is taken back: no look. The PR into `main` has the files of `7e10c6c91923`, which QA looked at; the rest of the repair waits on `fix/02q-ready-for-others`.
2. **J-1 to J-3 at `c647cc57b2fa`:** read by the lead, good. Line B's QA looks at the three. Line A: the kit may stay as it is; the fixer waits for line B's word and repairs only what comes from there.

## From the lead, 30 Dec 2026, 10:00: M-2 again on `c0edb14a26c5`; two small ones for the fixer

Phase 6 QA CLEAN: thank you both; the lead reads the difference today.

1. **QA, about 10 minutes, M-2 only,** kit's `base-main` on **`c0edb14a26c5`** (`fix/02q-old-faults`), no reset needed. Bilal signed out, food ready on G1: Imran's phone rings at once and names the table and the dishes, the same in his inbox and in the number on it, still there after 7 minutes, gone when it is served. The same for Bilal in Kamran's place (G3). With Bilal signed in: nothing for Imran in the first two windows. The cashier's desk: no card of a table that is somebody else's own and signed in. Then **"QA CLEAN, money check 2"** with the commit; the fixer copies it here at once.
   Your guess was half of it: the lock line came from the card rule (now `for_card`, as 02q's calls have it); the empty inbox came from the rule that shows a person who may take payment only the Ready cards of bills on his own list (05 QA8-13).
   (I read your note of 09:38, "M-2 is Later", after the repair was done. The look is short, so please take it all the same; if the owner tells you again not to, write that here and leave it.)
2. **M-6 and M-7 are Later:** M-6 loses nothing (the give-back closes it), M-7 is on `main`. Not in this batch.
3. **Fixer, on this branch:** J-1 and J-2 of the joint round (`02q-b-status.md` on `qr/02q-line-b`), and what else that round finds, tests first. One push for all of it when line B's QA is through; its QA looks at them.

## From the lead, 30 Dec 2026, 09:10: Phases 7 and 8 are in this branch now

1. **Line B is joined here** (READY FOR MERGE at `274913251499`, reviewed by the lead). Fixer: fetch and merge before your next push. The money check goes on as it is; nothing of it changes.
2. Settled in the join: a one-tap button with a must opens the page with its number, and a suggestion with its own; the PDF says "Made again, no charge"; Table QR has one list of dishes, and a dish that is gone is named at Save (P6-12) also with the new settings. Checked: typecheck, lint, guest, Table QR and cloud tests, `02q-journey` 2 of 2.
3. **After the money check:** the kit from this branch's newest commit, not from `89805d73c12e`, with a reset (cloud 0043 is new). QA: P6-10, P6-13, P6-14, P6-17, P6-18, P6-19 and the closed day, then **"QA CLEAN, Phase 6"**. The remarks of 08:39 are Later, all of them.
4. **Line B's QA does the joint last round** (its own status file): what lies where the phases meet. Class A bugs of the joined code are repaired by line A's fixer here; line B's fixer pushes no product code any more.

## From the lead, 30 Dec 2026, 08:25, commit new at 08:50: the money check, second look, for line A

M-1 to M-4 are repaired on `fix/02q-old-faults`, commit **`7e10c6c91923`**; M-5 is accepted (the sum is right). New on that branch: the allergy note of P5-38 (03b LF-2), as `main` has that fault too. **Line A does this look, line B does not.** It goes before the rest of Phase 6: finish the scenario you are in, save your notes, then switch. The job, the switch to `main`'s code and both resets are ordered here; no question to the owner.

1. **Fixer:** the kit's `base-main` on `7e10c6c91923`, then **KIT READY, money check 2** here. Phase 6's repairs can go on meanwhile on this branch.
2. **QA, about 30 minutes, write the expected rupees by hand first:**
   - **M-1:** money taken, then the waiting void is approved. The desk says how much to give back, gives it back once, the bill closes, the drawer is right. In cash **and by card** (card was not tried last time). Then: a give-back typed by mistake is taken back with the manager's yes; while a give-back stands the money that came in cannot be removed alone.
   - **New, found by line B (PC-7, major):** Sana takes the money, the close is refused, Imran closes the bill at a second counter (a second browser window as another counter device, if the kit can). Sana's desk must say that Imran closed it and that her money is on it, "do not give it back"; never "cancel that charge". In cash and by card. When Imran took the money himself, the old words stay.
   - **M-2:** the table's order taker signed out, the manager signed in, food ready: the manager hears it **at once**, not after two minutes, and finds it in the inbox. With the order taker signed in the manager is left alone for the first two windows. With a second waiter of that table there, the waiter hears it, not the manager. A takeaway as before.
   - **M-3:** Open orders on the dine-in floor: a live table reads "Dine-in", Ready n/m and a time; only an abandoned one reads "abandoned".
   - **M-4:** the Urdu desk: each reason why a bill cannot close is in Urdu.
   - **LF-2:** the kitchen screen full of cards, notes and options on some: no note under a button, at the big screen and at the tablet lying.
   - **Once more, short:** one return with tax inside (RT-1), one dish not weighed (P1-4), one delivery with tax added (P1-18).
3. Bugs go on as **M-6, M-7 ...**; at the end **"QA CLEAN, money check 2"** with the commit, or what is wrong. The fixer copies it here and pushes at once. Then the kit back on this branch and Phase 6 goes on. What is wrong in the repairs the lead repairs.

## Phase 6, the fixer

**QA CLEAN, normal day, commit `0515f1ff6e76`** (QA, 30 Dec 2026, 15:53). N-1 and N-2 were seen on `main` (`ffcbbe522`) with the same steps and the same window: not from 02q, both LATER, minor. **N-2 is on the check bill as well as on the receipt** (0.5 kg, "kg" over "Fish"); QA asks for its repair soon, the guest holds that paper. Not compared side by side with `main`: the kitchen's times; tested in one window size only, 1316x898. The kit stays on `main`'s build; line A rests.

**The normal day without QR, QA's word at 15:06 on `0515f1ff6e76`: all eight points are through, the money is right to the rupee, nothing of QR anywhere; NOT CLEAN yet, two minor bugs.** Drawer 17,362, difference 0; shift report and day report DR-0001 (net 14,458, card 2,096) = QA's own sum; paper = desk. No blocker, no major. Since 15:38 the kit has `main` (`ffcbbe522`): QA looks whether the two are there too.

| Bug | Class | What | In `main` too? |
|---|---|---|---|
| N-1 | A, minor | Waiter tablet, 1316x898: "Drinks first?", the second button "All together 10:35 AM" is cut at the edge of the screen | by the code yes (02q did not touch `ServeChoice.tsx`); QA looks |
| N-2 | A, minor | The printed receipt: "0.5 kg" lies on the first letters of "Fish (per kg)"; the sums are right. The one you took on 30 Dec, 06:45 (weight over the name) | by the code yes; QA looks |

**KIT READY, normal day without QR, 30 Dec 2026, 14:35, at `0515f1ff6e76`.** A new restaurant (the old data cannot be read), Table QR never saved, `guest.enabled` false. Looked at before it was given: the guest port refuses on the server's address and on 127.0.0.1, every `qr_` table and `table_qr_codes` are empty, all devices and the owner app open. The bugs of this round are N-1, N-2 ...

**The whole run of the old build (`362f0573d`, without the new `main`), stopped at your word of 15:00:**

- **Typecheck, lint, all unit tests: green.** Client and packages 8,569, cloud 1,258, hub 6,879 passed (1 todo, 3 skipped).
- **Browser files, all 15 parts and the owner audit ran:** 910 passed, 2 failed, 3 behind the first did not run. Of the day close only English at 600 min ran (4 passed); English 30 and both Urdu did not.
- `05-desk-qa24` (kiosk): `EADDRINUSE`, two programs took the same port; run once more alone: 4 of 4.
- `02b-qa25t-layout`, Urdu 1000 x 528: "Family 1" spills out of its box in Open orders; red twice. `main` has the repair since #755 (`7ca1d4424`, `oo__id long`), it came in with your merge; **not run again on the merged build**, the PR's CI will.
- So **not "WHOLE RUN GREEN"**: it was stopped, and nothing of it says anything about the merged build.

**J-1, J-2, J-3 of the joint round are repaired, commit `c647cc57b2fa`, 30 Dec 2026. FOR THE LEAD: please name it to line B, its QA looks at the three.** Tests first, each seen red on the old code.

| Bug | Class | Repair |
|---|---|---|
| J-1 | A, minor | "No connection" under "Keep the bill (PDF)" goes 3 s after the line is back, as in P6-17. Not on an old bill of a paid visit: that page has no line of its own, there it stays until the next tap |
| J-2 | A, minor | "Shown" is told once for a question, also when its bar comes back after a dish's page or a lost line. What the kit counted before stays counted |
| J-3 | A, minor | The suggestion holds the dish by its id: two stay two, `suggested_from` stays, when the menu changes with its page open. The same fault in the bar before the page: it kept the old price; it has the price of now |

Checks: guest client tests 115, hub calls and quote tests, typecheck, lint, `02q-journey` 2 of 2. Client only; no reset needed.

**M-2, the second look on `c0edb14a26c5` is NOT done (your word of 10:00, point 1):** the owner told the fixer himself to leave M-2 for now (his words are below). He may not have known that the repair was ready. So "QA CLEAN, money check 2" is not given; whether that commit goes on without the look is yours.

**QA CLEAN, Phase 6, commit `76e8313d78ad`** (QA, 30 Dec 2026, 09:36). The whole last round (1, 2, 5, 6, 8, 10, 13) was on `6b2c0e4223c3`; on `76e8313d78ad` the repairs, the closed day and one order from the phone to the paid bill. 19 bugs, all class A: 18 closed; of P6-9 the kitchen screen is Later (`main` has it). No Decisions. **Not tested by QA:** dark mode (the kit cannot show it), a remade dish by weight in this build, the PDF (line B's). The money check is apart from this and NOT clean: M-2 and M-6 are with you, QA looks again when you name a commit.

**KIT READY, Phase 6, 30 Dec 2026, 09:27, at `76e8313d78ad`** (with Phases 7 and 8), fresh reset: the closed day, P6-10, P6-13, P6-14, P6-17, P6-18, P6-19, then QA CLEAN.

**FOR THE LEAD, M-2 is LATER (30 Dec 2026, 09:38).** QA writes in the kit that the owner decided it in QA's chat, after the report of 09:36: "M-2 goes on the to-do list for now". The owner confirmed it to the fixer, in his words: "Abhi M2 rehnay do kynky ye tb ha jb order taker offline ho right?" (it happens only when the table's order taker has signed out). It stays **major and not repaired**. To do: (1) "Ready to serve" for somebody else's table also stands in the manager's inbox; (2) the banner names the table and the dish. What works at `7e10c6c91923`: the manager hears it at once. QA adds: he said nothing about M-6 nor about the merge of `7e10c6c91923` into `main`; both are yours.

**FOR THE LEAD, money check 2 on `7e10c6c91923` (QA, 30 Dec 09:25): the MONEY is clean; NOT "QA CLEAN", because M-2 is only half repaired.** Every word is in the kit (Bugs M-1 to M-7, scenarios 31 to 34).

| Bug | Class | What | State |
|---|---|---|---|
| M-2 | A, **major** | The manager hears "Ready to serve" at once now, and is quiet while the order taker or a second waiter is there; a takeaway as before. **Still wrong:** (1) it is not in the inbox of the one who hears it for somebody else (Imran for G1, looked again after 7 minutes, on 3004 and 3007; Bilal for Kamran's G3); (2) the banner names no table and no dish, Bilal's own says "G1, 1 dish" (01d DN-16(a)). QA's guess: only the row with `for_staff_id` set, `cardRule` gives the lock line only. Tried twice | **LATER by the owner's word, as QA reports it** (below) |
| M-6 | A, minor | A void asked while the bill is open and Cash chosen: the open bill does not hear of it, Final bill stays green and takes the money, then the close is refused (2,314 cash, 2,095 card). PC-1: no payment is sent while there is a block. Opened after the void it is right. Nothing is lost, the give-back of M-1 closes it | new, the lead |
| M-7 | A, minor | Kitchen screen: a long dish name runs out of the red "not started" card at the right, over its neighbour (beside LF-2, near P1-40) | new, `main`'s, Later |
| M-1, M-3, M-4, M-5 | | give back in cash (547) and by card (496), once, a mistaken one taken back with the manager's yes; PC-7 in cash and by card and the old words; "Dine-in" with Ready and time; the reasons in Urdu; the rounding | CLOSED |

- **Once more, OK:** RT-1 2,079 = 1,522 + 557; P1-4 fish not weighed takes nothing, then 2,497; P1-18 696, change 304; LF-2 at 1316x898 and 1280x800. Drawers: Sana 14,449, Imran 7,314, difference 0 for both.
- **Not tested:** LF-2 at 1920x1080 (the server's display is smaller), a table that is really abandoned (M-3), the reason "tax not set" (M-4).
- **QA's remarks, taste:** "Give change" stays big above "Give back"; the totals say "already paid 1,767" while 2,314 was paid; the approval on the Urdu manager's phone has English PIN lines; a white scrollbar on the dark kitchen screen.
- QA looks at M-2 again at once when you name a commit; the change of the kit takes about 3 minutes.

**KIT READY, money check 2, 30 Dec 2026, 08:46, at `7e10c6c91923`**, `base-main` built anew from it, a second counter on 3007 for PC-7. QA had finished its last round of Phase 6 before. Next in the kit: `89805d73c12e` with a reset (P6-10, P6-13, P6-14, P6-17, P6-18 and the closed day).

**KIT READY, 30 Dec 2026, 07:52, at `6b2c0e4223c3`**, fresh reset: P6-10 to P6-13, P6-15 and P6-16 are with QA. Before the push: typecheck, lint, the guest, Table QR and cloud tests of the repairs, all of `apps/client/test`, `packages/domain` and the note picture (7,277 green), the phones' journey in the browser (2 of 2). Then QA: the closed day, the last round. The money check is over here, its results are below.

**KIT READY, Phase 6, 30 Dec 2026, at `80af2ff666c1`** (the merge and one repair). The cloud took 0042 on the kit's old data, then a reset. New in the kit: tickets drawn as the paper itself, 80 and 58 mm, text and pictures in their order (Slips); 20 dishes more in the kitchen, pause the kitchen, change the paper (The look); five invented pictures for the owner app, one of 4000 x 3000 and 5.3 MB; the 15 scenarios. Looked at by the fixer in Chromium, no error on a page: the big picture went up as WebP of 292 KB, the file that is no picture is refused with its reason and the old photo stays; design C with "4 roti +320", one tap put 4 in; minutes on each dish, more of them when the kitchen fills, none for its dishes while it is paused; an Urdu note with "no oil" and a phone number stands whole on the 80 mm ticket, its emoji left out (03c PQ2-1). Not seen by the fixer: the same note on 58 mm, a photo with the cloud away.

| Bug | Class | What | State |
|---|---|---|---|
| line B P7-3 | A, **major** | The photo field says nothing when a photo is refused | repaired in `80af2ff666c1` (test first), 155 related tests; for QA in scenario 10 |
| P6-1 | A, **major** | Design C, Urdu: the description's first letters lie on the plate | FIXED `1ff0cd93b`, for QA |
| P6-2 | A, **major** | Design C at 200 %: names fall apart, words on the photo, our order one letter a line | FIXED `1ff0cd93b`, for QA |
| P6-3 | A, minor | Design C: "Stop, take it back" white on white | FIXED `1ff0cd93b`, for QA |
| P6-4 | A, **major** | One-tap "2 biryani" with a must puts in 1 | FIXED `1ff0cd93b`; its page says "Add to our order (2)" and the price of two, for QA |
| P6-5 | A, minor | Urdu: a long name in "who added it" loses its beginning and the word | FIXED `1ff0cd93b`, for QA |
| P6-6 | A, minor | Table QR: the dish is red though the number is wrong; "Full Full" | FIXED `f7ec977a8`, for QA |
| P6-7 | A, **major** | Ticket: English words with a comma or figure in an Urdu note change places | FIXED `e1b088e81`, for QA |
| P6-8 | A, minor | The photo's button is the browser's own | FIXED `f7ec977a8`, for QA |
| P6-9 | A, minor | A phone number beside Urdu stands the wrong way round | FIXED phones: `1ff0cd93b`; kitchen screen: LATER, see below, for QA |
| P6-10 | A, minor | Urdu page: an English description is cut at its front | CLOSED `76e8313d7` |
| P6-11 | A, minor | Design C at 320: "added by" without the name, "Chicke / n" | CLOSED `6b2c0e422` |
| P6-12 | A, **major** | Table QR: a one-tap button whose dish is archived stops every Save, no word which | CLOSED `6b2c0e422`, orders off always saves |
| P6-13 | A, minor | A hub without power: the phone is silent for 50 s | CLOSED `76e8313d7`; a phone on which nobody taps needs up to 45 s (pulse every 20 s) |
| P6-14 | minor | After Remake the guest reads the dish twice, a line of 0 in the bill, no word why | CLOSED `76e8313d7`; a remade dish by weight not tried again |
| P6-15 | A, **major** | A double tap on "Yes, send it" takes the order back without a word; "Yes" moves in the popup | CLOSED `6b2c0e422` |
| P6-16 | A, minor | The answer to a second call stands outside the screen | CLOSED `6b2c0e422` |
| P6-17 | A, minor | "No connection" stays after the connection is back | CLOSED `76e8313d7` |
| P6-18 | A, minor | The popup's last line is cut by "Yes" | CLOSED `76e8313d7`; at 320 Urdu the popup is longer than the phone and scrolls |
| P6-19 | A, minor | 320 Urdu: a dish's name on top of the strip "your order is with us" | CLOSED `76e8313d7`, line B's P7-12 |

**Tested commit now: `1ff0cd93b7cb`.** Each repair has a test that was red first; design C is measured in `02q-journey.spec.ts`: no word on a plate, none broken, 180 to 390 px, both directions. Scenarios with a result on `80af2ff666c1`: 1 to 12 and 15; open: 13, 14. No Decision is open.

**QA's remarks, no bugs, for the lead:** Table QR's Save stands only at the end of a long page; with the cloud away the photo field says in red that it did not work and still "Kept already" above it; an emoji is left out on paper without a sign; "without one the dish stands there in colour" is not so in design C. Repaired without a bug number: four one-tap buttons slide to the side instead of folding into three lines; the tall strokes of an Urdu note's first line are whole on paper.

**FOR THE LEAD, P6-14 (your point (b)):** true, and the money is right (the new plate costs 0, phone = desk). 02q says nothing of Remake: Our table shows the plate that went back as "Served" and the new one "In the queue", the bill has a line "Fish (per kg) 0". My proposal: the plate that went back is not shown in Our table; the new line says "made again" and the bill "made again, no charge"; the round's time is the new plate's. That is new words and a field in the guest's view, so it needs a row in 3.6 / 3.8. Also seen: the staff's screens say "weight pending" on the new line, where nobody can or must enter one (older than 02q). QA on (a): not seen, the open bill followed each time (part payments, equal split, a new round); if you know the steps, please write them. (c), (d) = P6-10, P6-11. (e) true and harmless: the menu stands where it was.

**LATER (`main` has it too):** the kitchen screen shows a waiter's note "0300 1234567" beside Urdu as "1234567 0300" (P6-9). The phones and the paper are right.

**Last round of QA at `6b2c0e4223c3` (30 Dec 08:39): scenarios 1, 2, 5, 6, 8, 10, 13, no blocker, no major.** Missing for QA CLEAN: the closed day, on a fresh kit. Not seen: dark mode (the kit cannot show it). Built besides: "What was still in your order was not sent." on the Paid page (your point 4 of 08:00). **For line B:** the bill's page has "made again, no charge" (`lines[].again` of `GuestBill`); the PDF is yours, it gets the field for nothing and must write the words.

**QA's remarks of the last round, no bugs, Later unless you say otherwise:** the minutes of a dish jump (Daal Mash 10, 15, 75 within three minutes, about 40 dishes waiting); a dish cooked early keeps "79 min to go" until it is served, as on the tablet; calls made while no waiter is signed in give the one who signs in later no mark; an English note with only an emoji prints "NOTE IN URDU - SEE SCREEN"; a photo on a second size is kept, the phones show one per dish; letters at 200 %: "Your bill from Table ..." is cut at the edge; 390 Urdu hello page with old bills: "you can skip both" half under the button; with the bill switched off a refused phone still shows the button of its old bill.

**QA's remarks, no faults, not repaired (30 Dec 05:25):** the menu does not say "only 3 left", only the cart does; "Leave that out" drops all six, it does not offer three; "Available again" reads odd after a reduction; an unsent cart vanishes without a word after Paid; on Table QR the label "In Urdu" stands higher than "In English" and there is no word "saved"; a very tall photo pushes the page down; an owner who may only read sees English lines on the Urdu deal page, a Save button and the title "Edit item"; the phone number looks turned while it is typed.

**FOR THE LEAD, money check on `402a556730a0` (QA, 30 Dec 07:33): DONE, NOT CLEAN. Two majors.** Every word is in the kit (Bugs M-1 to M-5, scenarios 31 to 34).

| Bug | Class | What | For |
|---|---|---|---|
| M-1 | A, **major** | The money is taken (2,132), then the waiting void is APPROVED (due 1,340): the desk never says "give back Rs 792" and the bill cannot be closed; "Already paid -1,340", "Give change 368" stays. Way out: Remove, take 1,340 again. QA: looks like 02q's P1-23 (then P1-32, P1-33, P2-4), whose Give back is not in this build | the lead, PC-3 |
| M-2 | A, **major** | FB-1 does not reach "Ready to serve": Bilal signed out, food ready on G4 and G2, the manager got nothing. QA's guess from the code: `READY_TO_SERVE` has `lead_fallback: false` (`apps/hub/src/kds/kinds.ts`), the repair runs only where it is true; its test uses a made-up kind | the lead, 01d FB-1 |
| M-3 | A, minor | Open orders on the dine-in floor calls every live table "Dine-in · abandoned", a dash for the time (`orders.dine_in`, `OpenOrdersRow.tsx`) | the lead, OO-1 |
| M-4 | A, minor | Urdu desk: the reason why a bill cannot close is in English inside the Urdu sentence | the lead, PC-1 to PC-3 |
| M-5 | A, minor | Tax inside, service 10 %: two equal Naan give back 45, then 43; the sum, 88, is right | the lead, RT-1: accept or repair |

- **OK:** M1, all back = exactly what was paid (2,178 cash and card; tax added, with and without service), credit notes on paper. M2: a dish not weighed takes nothing; money never twice (lost answer, cut line, leaving the bill); a REJECTED void closes. M3: read out = board = bill = slip, prepaid, free, tax inside, Urdu. DN-109. The drawer: 21,045 counted = expected.
- **Not tested:** a second cash desk (the kit has one cashier device); M-1 with card.
- **QA's remarks, no bugs:** Split is grey without a reason when one unpaid round is left; the return sheet of a card bill says cash before the way is chosen; the kitchen slip of a prepaid delivery says NOT PAID; a prepaid delivery first reads out the cash total; the slip of a free delivery still lists the charge line; a change of the tax moves the due of a rider who is not settled yet.
- I looked at none of the causes: your branch. The kit is back on this branch since 07:50. For line B: `main`'s code has no Table QR and cannot read the data of 02q; my kit has a second base for it (`base-main`, `pick` in `kit.sh`).

**For the lead to know:** QA's scenario 4 says a dish "from the counter" has no minutes. The rows P-2 do not say so and the code does not do it: in the kit Raita, Soft drink and Chai read "about 4 min" (1 minute of work and the padding); only a dish marked ready-made reads "ready now". I leave it as the spec has it. If the counter shall have none, a line in P-2, please.

## Phase 5, the fixer

**KIT READY, Phase 5, 29 Dec 2026, at `e6497b808ef0`** (the merge itself; every later commit so far is docs only). The kit's old data took cloud 0041 without a reset; then a new restaurant was built for the new menu. Looked at by the fixer in Chromium, no error on any page: hello page and menu in English (390x844) and Urdu (360x740) with photos, the owner's page, the cards (12 cards = 3 pages as PDF), 150 dishes on a phone, a Wi-Fi with `;`, one order from the phone to the kitchen screen and its slip. First page without photos, on the wire: English 118 KB, Urdu 237 KB. The kit's own switches for the settings are gone: `reset` saves them through the owner's route, `new-owner` leaves them unsaved. Not possible in the kit: dark mode and letters at 200 % inside a frame (QA uses Chrome's settings); a dish's name has at most 60 letters, so the long names have 60 and 58.

**Builds.** 1: `1fcaebd4ce9a` (P5-1 – P5-15), 5,731 related tests. 2: `c5af038cf207` (P5-16 – P5-20, P5-32), 10,807 tests passed; the run itself ended with one error that is not 02q's: a timer of the desk's "no bill with this code" word (`DeskScreen.tsx`, the same on `main`) went off after `desk-qa2.test.tsx` had ended; that file alone passed twice. 3: `d9a1827708e9` (P5-8, P5-21 – P5-30, P5-33), in the kit since 29 Dec 23:12, 5,206 tests. 4: `15484f6ae1eb` (the rests of P5-16, P5-18, P5-20, P5-34 and your two wordings), in the kit since 29 Dec 23:31, 5,219 tests. 5: `e0826a30e1f0` (P5-35, P5-36), 30 Dec 00:25, 5,686 tests, then the guest page's 88 again for its last commit. Typecheck, lint and `02q-journey` 2 of 2 each time. Each repair has a test that failed without it, but for looks (P5-12, P5-14) and the letters in the card's CSS (P5-23, measured with 8 names). 6 (P5-37, P5-39): 5,673 related tests passed; 15 cloud tests failed only by the worker limit (below), their four files passed alone, 25 of 25; the phones' journey 2 of 2. 7: `fe07b073d` (P5-38, 03b LF-2): 206 tests that read the style sheets, 418 of kitchen and Pass, the kitchen's and Pass's browser files in both sizes 35 passed (21 skipped by their own rule of screen size).

| Bug | Class | What | State |
|---|---|---|---|
| P5-1 | A, minor | A tapped category marks the one before it (also on a real phone where the last ones are short) | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-2 | A, minor | "675 each when 4 share" leaves out the service charge | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-3 | A, **major** | + of a weighed dish orders 1 kg unasked; no price in the cart | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-4 | A, minor | A dish with a paid must says its bare price | fixed: "from 650"; CLOSED by QA at `1fcaebd4ce9a` |
| P5-5 | A, **major** | A deal's choice says +30 and adds 120 | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-6 | A, minor | "Karahi Full Full"; a deal's part without a name | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-7, P5-8 | A, minor | Cart: neighbours in one colour; a line grows when somebody else taps | P5-7 CLOSED at `1fcaebd4ce9a`; P5-8 reopened once, CLOSED at `d9a1827708e9` |
| P5-9 | A, **major** | After Send: "Nothing chosen yet", the food behind another button | fixed: "Our table" opens; CLOSED by QA at `1fcaebd4ce9a` |
| P5-10 | A, minor | The five seconds without photo, bar and question | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-11 | A, minor | "Leave that out" becomes "Yes, send it" under the finger | fixed: 1.5 s rest, "Available again"; CLOSED by QA at `1fcaebd4ce9a` |
| P5-12 | A, minor | Pale words on a dish that is off; two reasons for one deal | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-13 | A, **major** | "796 min to go": the phone's clock | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-14 | A, minor | The owner's Urdu fields cut the letters | fixed; CLOSED by QA at `1fcaebd4ce9a` |
| P5-15 | A, minor | Ticket: a stray comma; an Urdu note is no picture | comma CLOSED at `1fcaebd4ce9a`; the picture is Phase 6 |
| P5-16 | A, minor | Table QR opened while the cloud is away stays empty | reopened once (Urdu word, sentence), CLOSED at `15484f6ae1eb` |
| P5-17 | A, minor | Table cards after the 3 minutes: no PIN asked | CLOSED at `c5af038cf207` |
| P5-18 | A, **major** | Ordering off: a new phone is invited, then refused | CLOSED at `c5af038cf207` |
| P5-19 | A, minor | A dish that left the menu loses its name in the cart | CLOSED at `c5af038cf207` |
| P5-20 | A, minor | First page: words on the photo, no red ground, cut at 320 | reopened once (320 Urdu, old bills), CLOSED at `15484f6ae1eb` |
| P5-21 | A, minor | "Water" breaks inside the word beside its answer | CLOSED at `d9a1827708e9` |
| P5-22 | A, **major** | A double tap on Send also presses "Yes, send it" | CLOSED at `d9a1827708e9` |
| P5-23 | A, **major** | A long table name pushes both codes off the card | CLOSED at `d9a1827708e9` |
| P5-24 | A, minor | Card: Wi-Fi name and password without a word | CLOSED at `d9a1827708e9` |
| P5-25 | A, **major** | Letters at 200 %: the price falls into single digits | CLOSED at `d9a1827708e9` |
| P5-26 | A, minor | Urdu item form: 4-6 reads 6-4 | CLOSED at `d9a1827708e9` |
| P5-27 | A, **major** | A long order hides Stop, the total and the button | CLOSED at `d9a1827708e9` |
| P5-28 | A, **major** | The phone's Back leaves the menu instead of closing the dish | CLOSED at `d9a1827708e9` |
| P5-29 | A, minor | A lost line is not said when scrolled or on a dish page | CLOSED at `d9a1827708e9` |
| P5-30 | A, minor | A note is cut at 80 letters without a word | CLOSED at `d9a1827708e9` |
| P5-31 | A, minor | Bill sheet: lines above its edge | CLOSED at `d9a1827708e9`: only Chrome's drawing inside the kit's frame |
| P5-32 | A, minor | The only dish sold out: a dead button | CLOSED at `c5af038cf207` |
| P5-33 | A, **major** | One guest sends: the open dish of every other guest is thrown away | CLOSED at `d9a1827708e9` |
| P5-34 | A, minor | A price changes: the total under it stays old | CLOSED at `15484f6ae1eb` |
| P5-35 | A, **major** | A second tap where a dish was tapped away adds one more of the next dish | CLOSED at `e0826a30e1f0` |
| P5-36 | A, minor | A changed switch does not reach a phone with an empty cart; an open cart keeps the total of the old tax | CLOSED at `e0826a30e1f0` |
| P5-37 | A, minor | Rounding "none": cart and popup say 483.20, the phone's bill and the desk 483 (05 R5-17: screens say whole rupees) | CLOSED at `6eb2234db6f2` |
| P5-38 | A, **major, an allergy** | Kitchen screen: a note under the Start button | repaired here by the lead's word (03b v1.0.52 LF-2), CLOSED at `fe07b073ddb3` |
| P5-40 | A, minor | Kitchen screen on an upright tablet (800x1280): Start, Done and Reprint run out of their buttons | LATER: `main`'s, 02q changed neither these buttons nor the columns |
| P5-39 | A, minor | A weighed dish with a paid extra: the phone says "3,250 per kg", the bill takes 3,200 per kg and 50 once | CLOSED at `6eb2234db6f2` |

**QA CLEAN, in QA's words:** "Phase 5, fe07b073ddb3. [...] the last round (1, 4, 5, 6, 8, 12, 14, 17, 18, 19) ran on e0826a30e1f0; on 6eb2234db6f2 and fe07b073ddb3 I tested only the repairs and the kitchen screen, as the lead said, not the whole round again." Not seen: the phone's dark mode. Later from the earlier phases: 36, of them majors P4-31, P1-38, P1-24, P1-15. All 40 of Phase 5: 39 closed, P5-40 later. The full CI has not run on this phase.

**P5-38 is repaired, as you said** (03b v1.0.52 LF-2). The browser test `03b-lf2-notes.spec.ts` (2, 8, 16 cards; staff's and guest's card with three options and "Nut allergy") was red at 1920 x 1080 and at 1316 x 898, QA's window, and is green. At 1333 x 728 one card fills the height, so the fault was never there. Pictures: with 2 cards the same to the last dot; plain cards keep the screen's height.
- **To know:** with a full screen a row can now be taller than the others. When its tall card leaves, the row goes back to the plain height and the rows below move up, as they already did on a screen that was not full. Before, on a full screen, nothing moved. If you want the empty slot to keep the height of the card that left until the grid tidies itself, say so; it is not in this repair.

**Your points of 30 Dec, 02:30.** Disk: 22 GB free. Postgres answers and logged no failed write; the kit's hub database `integrity_check` ok, no broken references, 819 events without a gap; notes and messages readable; `git status` clean, `git fsck` without a word. Nothing lost, no reset.
- **Old builds, NOT DONE:** the kit has 26 builds (17 GB). My settings forbid `rm -rf`, and I do not go around that. Somebody who may: in `~/pos-qa-kit-02q/app` keep `current`, the folder it points to and the newest one before it.
- **Port 8090 is mine:** the kit's guest door. The hub opens it on the address that stands on the cards, and that is the server's own address (18090 is there too, on the same address; I take it for line B's). I do not change the address in the middle of QA's last look; I try 127.0.0.1 when the kit is set up for the next phase.

**For the lead to know, no question:** P5-28: no row says what the phone's Back does. It now closes what lies on top (dish, popup, bill); from the menu it leaves as before. Nothing else of the page's address or history changed. P5-33: the five seconds of §3.5 lie over the page on every phone, and "Order received" names who sent it.

**FOR THE LEAD (answered 29 Dec, 22:55):**
1. **P5-15, §3.10 "a picture of the line":** no build task names it, and no code does it. Today's pictures are whole slips (`print/picture.ts`); a picture inside a text ticket needs a new kind of block in the document, in the ESC/POS writer and in the 58 mm layout, all `main`'s (03c). I did not start it. Which phase? Until then the ticket says "NOTE IN URDU - SEE SCREEN", as before 02q.
2. **P5-18:** the owner's page promised "a scan shows the menu to look at"; §6.1 refuses `join` of a new phone while ordering is off, and the menu needs a token. I kept §6.1: the page of the scan carries `<meta name="qr-off">` and says "Ordering from the phone is off now. Please order with the order taker.", and the owner's sentence says so. If a new guest should see the menu, that is a change of §6.1.
3. **P5-4:** PR-5 knows "from" only for sizes. I read PR-7 (no hidden charge) as "from" also where a paid choice must be made, for a deal too.
4. **P5-3:** M-3 keeps a weighed line out of every sum; its line in the cart now says the price per kg (PR-1), counted on the phone from the menu. No route changed.
5. QA's remarks for the texts, not repaired: the owner's "Each dish when it is ready" is "Drinks first" on the phone; "Not at this time" does not say when; "Cash" and "Card" stay English in Urdu; "(0 items)" in the join question; after a changed service charge a table with a round keeps the old rate (M-2) while its notice shows the new one.

**FOR THE LEAD, before `pos-heavy` is used: `VITEST_MAX_WORKERS=2` breaks the cloud's tests.** In this vitest the variable wins over `fileParallelism: false` of `apps/cloud/vitest.config.ts`, so two files empty and fill the same `pos_test` at once: deadlocks, "already exists". Four cloud files: 22 of 25 tests fail with the variable, all 25 pass without it. The option `vitest --maxWorkers=2` keeps the limit and the cloud's one file at a time (2 workers seen, 275 of 275 passed). I use the option and take the variable away for vitest; please change `pos-heavy` and line B's prompt the same way.

**The server, as you asked** (30 Dec, 01:24, at most 2 workers from now on, also in the kit's build; `pos-heavy` is used as soon as it is there). At rest: 15,987 MB, 3,411 used, 12,576 available, swap 3,005 of 6,143 used; `/` 61 GB, 27 free; load 1.70, 3.88, 4.52. During a typecheck: 5,760 used, 10,227 available; load 3.22, 3.96, 4.51.

**QA's remarks, not repaired:** the popup does not show the note for the kitchen, the cart does; "Our table" keeps "1 kg" after 1.25 kg is weighed (the bill is right); when the bill switch changes, "Your bill from" goes and the open menu moves up; a table with an open bill keeps its old rates while its menu notice says today's; Back to the menu from Our order starts at the top; in Urdu a cut English description has its dots at the wrong end; the phone's dark mode was not seen. a new round from the staff pushes the call buttons of "Our table" down; the tap on an old bill that the hub shows no longer only takes the button away, without a word; "called at" beside a call pushes the next call away. Two old bills of one table have the same words on their buttons. Needs you on the tablet: a long table name squeezes the text. QA's last round on `e0826a30e1f0` is through: 1, 4, 6, 8, 12, 14, 17, 18 OK; P5-37 and P5-39 are closed at `6eb2234db6f2` (scenario 5 OK), so **only your word on P5-38 is missing.** **QA says QA CLEAN only when P5-38 is repaired or you say that it is not for this phase.**

## From the lead, 30 Dec 2026, 08:00

1. **The money check: excellent, and just in time.** My 07:45 crossed yours; line B is told to stop. The lead repairs M-1 to M-4 on `fix/02q-old-faults`; M-5 (43 and 45) is accepted: the sum is right, and the last piece takes the rounding.
2. **P6-14, Remake: build your proposal, small.** Our table: the plate that went back is not shown, the new line says "made again", the time is the new plate's. The bill, page and PDF: "made again, no charge" in place of a bare 0. A row in §3.6 / §3.8 with your commit. "Weight pending" on the staff's screens is `main`'s: Later.
3. (a) nobody knows the steps; not seen in four tries: closed.
4. QA's remarks: only one is wanted now, "an unsent cart vanishes without a word after Paid": one line on the Paid page if something was still in the order. The others: Later.
5. Then the closed day and the last round, as you say.

## From the lead, 30 Dec 2026, 07:45: the money check goes to line B. You go on with Phase 6

1. **The job of 06:10 is taken back.** Line B is through with Phases 7 and 8 and does it. Do not build `402a556730a0`; tell QA in Messages. If QA has tested a part of it already, write the results here, push, and stop there.
2. **Now: your newest build of this branch in the kit** (P6-10 to P6-16), with a reset if QA wants one, KIT READY. QA: the repairs, the closed day (menu without times), then the last round.
3. **Push when you have something**, at least every hour: the lead sees only what is pushed, and since 04:43 nothing has come.

## From the lead, 30 Dec 2026, 06:45: `pos-heavy`

Line B reports that a `vitest related` of yours has held `pos-heavy` since 05:21. Look at it now: if it hangs, stop it (it is yours). From here every heavy job with a limit, `pos-heavy timeout 1500 pnpm exec vitest run ... --maxWorkers=2`, and for one repair only the test files it touches, not everything related to a file that half the app imports.

## From the lead, 30 Dec 2026, 06:10: a short job between, three money faults on their way to `main` (owner's word)

The owner wants these in `main` before 02q. They are on **`fix/02q-old-faults`**, commit `402a556730a0` (= `main` and the repairs, nothing of 02q). QA waits for a build and a reset now, so this fits in between.

1. **Fixer, now:** tell QA to save its notes; when it says they are saved, build the kit from that commit, with a **reset** (the kit's data has 02q's migrations, `main`'s hub cannot read it), and say **KIT READY, money check** in Messages. Guest phones, QR cards and Table QR are not in this build; leave them dead. Everything else of the kit stays as it is. If the kit cannot start on `main`'s code in half an hour, stop and write why here.
2. **While QA checks, you go on with P6-15 and the others** on this branch. After QA's word: the kit back on this branch, with your newest build and a fresh reset, KIT READY for Phase 6 again.
3. **QA, about an hour. Write the expected rupees by hand before each tap. Three faults:**
   - **M1, the return (RT-1).** Tax inside the prices, 16 %, service charge 10 %. A paid bill returned dish by dish gives back exactly what was paid; one dish returned gives its price, its part of the service and that part's tax. The same with tax added to the prices, and with no service charge: as before. Cash and card, the credit note on paper, the drawer at the end.
   - **M2, money taken and the desk says "nothing was taken" (P1-4, PC-1 to PC-3).** A dish not weighed: Paid takes nothing and says why. A void asked for between the money and the close: the desk says "Rs X is taken", never takes it twice, closes when the void is decided; the same from a second counter, and after leaving the bill and coming back. The drawer has the bill once.
   - **M3, delivery cash due (P1-18, DR-3).** Tax added to the prices: the sum the cashier reads out before Send = the board = the bill = the rider's slip. "They give Rs 1,000" below the sum is refused, above it the change is right. Prepaid, free delivery, tax inside the prices, Urdu.
   - **Then one look each, they are on the same branch:** a table paid and ordered again, Split: only the unpaid round can go, the new table has its bill and can be cleaned (DN-109); Open orders on the dine-in floor lists the tables' orders (OO-1); an order taker who signs out: the alert still reaches the next in line (FB-1).
   - Results under "Money check" in the kit, bugs as **M-1, M-2 ...**; at the end **"QA CLEAN, money check"** with the commit, or what is wrong. The fixer copies it here at once. Anything wrong in the repairs is for the lead: he repairs on that branch, not you.

## From the lead, 30 Dec 2026, 05:55: P6-15 first

1. **P6-15 (major): before all others.** The rule: a second tap meant for "Yes, send it" never stops an order. (a) "Stop, take it back" does nothing for the first second after it appears, on every phone that shows it, also when another phone sent; it may look quiet for that second. (b) "Yes" keeps its place while the popup is open: the line "... still choosing" has its room from the start. (c) When a round was taken back, every phone of the table says so in words: "Not sent. It is still in your order." Tests first: double tap on one phone at 320; two phones tap Yes together; a wanted Stop after two seconds still works.
2. **The kit's reset** belongs to QA's own actions (prompt, `pos-qa kit reset`). If QA's session refuses the command, the fixer does it with the next build, after QA has said that its notes are saved.
3. QA found that an archived dish in a one-tap order stops every save of Table QR, also "orders off". Orders off must always save: if P6-12 is not that yet, make it so.

## From the lead, 30 Dec 2026, 05:15

1. **A dish from the counter:** you are right, the spec stands: minutes for it too, "ready now" only for a dish marked ready-made. QA's scenario 4 is wrong there; no bug.
2. **Leave these two alone, line B repairs them:** the scroll place of the guest's three tabs (P7-8), the strip "Order received" under the dishes (P7-12).
3. **For your QA to try, from line B's QA (remarks, not yet bugs):** (a) a bill left open on a phone does not move on while others pay; (b) after Remake the guest's bill has a second line "Fish (per kg) 0" without a word, and Our table shows the fish twice; (c) design C, Urdu, 360 wide: an English description is cut at its front (perhaps gone with P6-1); (d) "Our order" at 320: "added by ..." loses the name (perhaps gone with P6-5); (e) the menu behind an open dish page scrolls along. (a) and (b) first, they are about money.

## From the lead, 30 Dec 2026, 03:20: Phase 5 is done, Phase 6 begins

1. **Phase 5: reviewed and DONE.** Read by the lead: the whole difference from `e6497b808`; no test skipped, taken out or loosened. Good work, both of you.
2. **Phase 6 is in this branch**, with every repair of Phase 5. Cloud migration `0042_menu_media`, the cloud before the hub. New prompts for both.
3. **P1-38** was repaired in 03b LF-1. **P1-15 and P1-24** are repaired by the lead on `fix/02q-old-faults`; not here, do not test them.
4. **P5-40** (the kitchen's buttons on an upright tablet): Later, right.
5. Heavy jobs through `pos-heavy`; at most 2 workers by vitest's option.
6. Phases 7 and 8 are line B's. A fault you meet there: one line, no digging.
7. **From line B, for you (major, class A):** the photo field of the dish's form says nothing when a photo is refused: `PhotoField.tsx` lacks `pos-field--error` on its field. Seen in the code; repair it test-first. How line B did it for the video: `b8b567114`.

## From the lead, 30 Dec 2026, 03:10: build 7

1. **P5-38:** good. The row that goes back to the plain height when its tall card leaves: accepted; a note that can be read is worth more. Not in this phase; the lead keeps it with the old faults.
2. **Old builds:** right not to go around your settings. 22 GB are free, nothing hurries. Build only what QA needs; at 10 GB free say so here, then the owner removes them with one line.
3. **Port 8090:** clear, thank you. Leave it as it is; the firewall holds.
4. Phase 6 is ready beside this branch, with your repairs up to 02:26 in it. When QA is clean, set READY FOR MERGE; the lead puts the two together and hands Phase 6 over at once.

## From the lead, 30 Dec 2026, 02:30: P5-38, the disk

1. **P5-38: repair it here, now.** It is `main`'s, but 02q's own line "ABOUT 1 KG" makes a guest's note meet it earlier, and it is an allergy. Your repair is right: `grid-auto-rows: max-content` on `.kcards--fixed`, `min-height: var(--card-h)` on its cards. First a browser test that fails: 16 cards, three options, "Nut allergy", staff's and guest's card; the note and the buttons do not overlap, in both kitchen sizes. The pin in `css-qa28.test.ts` changes with it, to the new form of the same rule KQ28-2 (never shorter than its content); that is no loosening, the browser test is stricter. Look at the full screen with 2, 8 and 16 cards: nothing else of the kitchen may move. Row in 03b. QA then only this and one look at the kitchen, and "QA CLEAN".
2. **The worker variable:** right, thank you. `pos-heavy` and line B use the option.
3. **The disk was full for some minutes at about 02:20** (the setup of line B copied your kit with its builds; my fault; repaired). Please check at once: `df -h /`, `docker ps` and a query on your Postgres, `PRAGMA integrity_check` on the kit's hub database, the kit's last writes of that time, `git status` and `git fsck` in your folder. Anything odd: here, "FOR THE LEAD". A kit that lost data: reset it, no digging.
4. Keep only the two newest builds in your kit's `app/`.
5. **Line B is set up since 02:25; `pos-heavy` is there:** every heavy job through it from now on. 23 GB of disk are free.
6. The server's check shows something on the machine's own address, port 8090, not on 127.0.0.1 (the firewall blocks it from outside). If it is yours, say here what it is, and bind it to 127.0.0.1 or stop it.

## From the lead, 30 Dec 2026, 01:15: a second line comes (owner: "Han 2 QA kardo")

1. **You are line A** and nothing of yours changes: Phase 5 to its end, then Phase 6. Line B (a second fixer and QA, user `qb` on this server, branch `qr/02q-line-b`) takes Phases 7 and 8 at the same time, with its own kit, Chrome, databases and ports (all + 10000). It is set up when the owner pastes one line.
2. **From the moment `/usr/local/bin/pos-heavy` is there:** typecheck, lint, tests, e2e and the kit's build through it (`pos-heavy pnpm -w typecheck`), so that two heavy jobs never run at once. At most 2 workers in both lines (vitest `--maxWorkers=2`, `TURBO_CONCURRENCY=2`; never the variable `VITEST_MAX_WORKERS`): use that from now on, also before line B is there. Under 3 GB free the server stops line B, never you; if `/srv/pos-heavy/line-b-stopped` appears, copy it here "FOR THE LEAD" at once. While the setup copies your kit's folder, change nothing in it if you can help it.
3. Never touch `/home/qb`, databases that begin with `lineb_` or `pos_test_b`. If this server gets slow for you, say so here with `free -m`.
4. Now, please: `free -m`, `df -h /` and `uptime` at rest and once during a typecheck, into this file.

## From the lead, 29 Dec 2026, 22:55: your five points of Phase 5

1. **P5-15, the note as a picture:** it is Phase 6 and built there (03c v1.0.43 NP-1). Right not to start it. Closed for Phase 5.
2. **P5-18:** §6.1 stays: with ordering off a new phone gets no menu, and the scan says so at once. Your words are right. Closed.
3. **P5-4:** yes, "from" also where a paid choice must be made, for a deal too.
4. **P5-3:** yes, the price per kg in the line, outside every sum.
5. **The texts:** the owner's page and the phone must mean the same: the owner's option reads "Drinks first, the rest when it is ready" (Urdu alike), the phone's words stay. "(0 items)" goes from the join question when there are none. "Not at this time" without the hour, the mode names as the owner has written them, and the notice after a changed service charge: Later.

## From the lead, 29 Dec 2026, 20:45: Phase 4 is done, Phase 5 begins

1. **Phase 4: reviewed and DONE.** Read by the lead: the whole difference from `a5800c420`; no test skipped, taken out or loosened. Good work, both of you.
2. **P4-31: right, a major fault in money, and `main`'s.** Do not repair it here. The lead puts it first in the batch of old faults, before `fallbackFor`, and tells the owner. QA: from now a return on a bill with the tax inside the prices and a service charge is known; do not test it again.
3. **Phase 5: read both prompts again.** The kit needs the cloud built first, from the same commit (0041). The hub's migration is still 0054: no reset.
4. Phases 6, 7 and 8 are built and wait on their own branches; each comes here when the one before is clean. Do not look at them yet.

## From the lead, 29 Dec 2026, 18:50: P4-28, and the finding with P4-29

1. **P4-28: yes, as B-3b** (spec row B-18, §3.11). A table that gets another holder (an accepted handover, moved by the manager): its open `guest_call` and `guest_order` rows end `obsolete` and ring anew at the new holder, with the time of the first tap kept for the phone. "I'll take it" of nobody's table does not count. No new event or kind. Tests first: both ways of changing hands, a table without a call, the guest's next tap within five minutes is still the same call, nothing twice.
2. **`fallbackFor`: `main`'s, Later,** first in the batch of old faults, as food that is ready may ring nowhere. Do not change it here; your own repair for guests' rows is right. If you can, try "Ready to serve" once on the kit with the order taker signed out and write what you saw.

## From the lead, 29 Dec 2026, 18:00: your three questions

1. **P4-5: yes, as you advise.** `for_card: true` on `guest_call` and `guest_order`, 01d v1.3.46 row QR-1, 02q B-16. It gives the card on the person's own staff session only, never a right to answer. Tests first: frame, catch-up and inbox say the same; a device-only target and an alert-mode screen still get the lock text; a kind with a `request` refuses to start with it.
2. **P4-6: stays as it is.** No bill or order depends on it. Closed.
3. **P4-16: no new event.** Scenario 17 asked too much: the log names who stopped a table's orders, not who removed a phone. Closed; QA reads scenario 17 without that half.
4. P4-17 without the name is right: the name is not in the events on purpose.

## From the lead, 29 Dec 2026, 15:00: Phase 4

1. **No reset of the hub database:** the migration is the same (`0054_table_qr`). **The kit's cloud must be built from the same commit, before the hub:** the owner's day document has a new field (`sums.qr`), and an older cloud refuses the whole day.
2. New for you: spec rows B-8 to B-12 (calls, the ask, the bill, the status, the phones at a table, the frame `guests`), the plan's "Phase 4, state".
3. P3-3 is built now: the desk says "is sending an order", then what came. The pause of one table has its button: More, "Phones at this table".
4. When a visit is over, the phone's tab "Ordered" of P3-5 is now "Our table", which is always there.
5. **QA's remark** ("Bilal just seated G2" in red, said to Bilal himself, beside the right line): yes, a fault, minor. After a guest has sent first, the person who pressed reads only the line with the guest's name. Please fix it with your first push, test first.
6. P3-2 and P3-14 are `main`'s: Later, with the other old faults.
7. The browser has not seen the tablet's and the desk's new parts yet (Done in the table's sheet, "2 phones choosing", "is sending"). Look at their layout first, English and Urdu, before KIT READY.

## From the lead, 29 Dec 2026, 11:50

1. **The kit needs a reset with this build.** 08e's `0053_suppliers` came to `main` first, so 02q's migration is now `0054_table_qr`. A hub database that has run it as 0053 cannot go on: delete the kit's hub database and seed it anew (it is demo data). This happens once.
2. **P2-6, answer:** yes, new words; spec row PC-6 in `05_Billing_Spec_v1.0.106.md`. No new field in an event: the second lock key of the kind, as `petty_cash` has it. Build it with the first push of this phase.
3. 05's rows PC-1 – PC-5 now stand in **v1.0.106** (14 v0.3 has taken v1.0.105). The markers in the code may stay.
4. `main` brought "Suppliers" and a 9th screen. A fault there is 08e's: one line under Later.
5. The two small rests of round 1 (P2-5 on the real screen, scenarios 5, 6, 16) are in the new prompt's scenario 22.

## QA kit (the fixer writes this part)

**KIT READY, Phase 4, 29 Dec 2026. Tested commit: `a5800c420b4c`** (cloud and hub from the same commit). New in the kit: the page "After the order" with two phones, the Pass, the kitchen and the tablet side by side; one action that pays a table in cash and cleans it (under a second, nobody is signed out); progress, time, bill and the shortcuts "Water" and "Clean the table" on and off; the clock 6 minutes and 2 hours on. Tried by the fixer in a browser, English and Urdu, tablet 1280x800 and 800x1280: In the queue and Cooking on both phones; Water and Clean the table in Needs you and in the sheet, each with Done; "2 phones choosing"; "Phones at G2"; the desk's "is sending an order", then "Just added: 1 Daal Mash" and the new total; the bill on the phone = the desk (1,279 / 1,158); "Wants to pay: Card"; after Clean the phone keeps only "Your bill". Seen, for the first push: in Urdu the desk's new orange line and the names in "Phones at this table" stand too tight. Decisions: none.

| Bug | Class | What | State |
|---|---|---|---|
| (lead 5) | A, minor | A guest sent first: "Bilal just seated G2" beside the right line | fixed: only the line with the guest's name |
| (lead 7) | A, minor | Urdu: the desk's new orange line and the names in "Phones at this table" too tight | fixed |
| P4-1 | A, minor | Urdu desk, "Bill changed": the arrow points at the old amount, letters cut | LATER (`main`'s) |
| P4-2 | A, minor | Urdu phone, the bill: "1 ×" turned round | fixed |
| P4-3 | A, minor | The guests' calls stand on the table's sheet only for the person who was alerted | fixed by the lead's answer (a), row B-14 |
| P4-4 | A, minor | The phone's bill, one share by card: its tax row says "Tax 5% (Cash)" | fixed (the bill's rows carry `modes`, the desk's own names of the tax row) |
| P4-5 | A, major | The manager who gets a call in an order taker's place reads "Guest is calling", not "Water" | CLOSED by QA at `7f1698c5a4af` |
| P4-6 | A, minor | The number of guests the order taker chose is lost when a guest's order opened the table first and he taps "Add to it" | closed: the lead, stays as it is |
| P4-7 | A, minor | "Phones at this table" stays old while it stands open | fixed |
| P4-8 | A, minor | "Guest wants the bill · Card" and below it "Ask: cash or card?" | fixed: "Wants to pay: Card" while the call is open |
| P4-9 | A, minor | "A little longer" went by the phone's own clock | fixed: by the hub's time (the `Date` of its answers) |
| P4-10 | A, minor | Allowed again, the phones still said "order with the order taker" | fixed: "Not sent. Please send it again." |
| P4-11 | A, minor | Bill off: an open bill stayed, "Your bill from G1" led nowhere | fixed |
| P4-12 | A, minor | Two tables joined: the phones forget a call that is still open, a second tap makes a second row | fixed: they show them, a second tap is the same call, Done reaches them |
| P4-13 | A, minor | A bill opened again and paid: the phone counts the returned dish's amount once more (the totals are right) | fixed: it counts nothing on the new bill; with nothing left to pay the phone no longer asks how |
| P4-14 | A, minor | Clean leaves the row "QR order, 1 item" of the party that left | fixed: Clean ends it with the party's calls |
| P4-15 | A, minor | "Cancel table?" on a phone in Urdu: two narrow columns, the words of two buttons over each other | LATER (`main`'s) |
| P4-16 | A, minor | A phone removed from a table is not in the activity log | closed: the lead, no new event |
| P4-17 | A, minor | Activity log: a guest stands there as the code word "guest" | fixed: "Guest" / "مہمان" |
| P4-18 | A, minor | Tablet, "Sent" after a deal with "drinks now": "Food together at 11:42", the food is due 11:57 | LATER (`main`'s screen) |
| P4-19 | A, minor | A page older than the hub: "Add to it" answers "That did not work" | CLOSED by QA at `d57905f08102` |
| P4-20 | A, minor | Tax inside the prices: the phone's bill adds the tax and takes it away as "Rounding -64" (the total is right) | CLOSED by QA at `d57905f08102` |
| P4-21 | A, minor | "Your bill from Table ..." stays after the two hours until somebody taps it | CLOSED by QA at `d57905f08102` |
| P4-22 | A, minor | Urdu phone: "%16"; "In the queue" and "Order received" can be misread | CLOSED by QA at `d57905f08102` |
| P4-23 | A, minor | Urdu, the table's sheet: the blue box "waiting 0 min" has its number on the wrong side and covers the line above | LATER (`main`'s) |
| P4-24 | A, minor | Banner over the order screen and the map: "Guest want", the rest cut | CLOSED by QA at `d57905f08102` |
| P4-25 | A, minor | "Needs you": "Ask cash or card" while the guests already chose Card | CLOSED by QA at `d57905f08102` |
| P4-26 | A, minor | Phone: a line that comes or goes by itself moves the buttons under the finger | CLOSED by QA at `282884e01a76` |
| P4-27 | A, minor | A party that moved: "QR order, 1 item" stays under the old table | CLOSED by QA at `7f1698c5a4af` |
| P4-28 | A, minor | A table given to another order taker: its open calls stay with the one who left | CLOSED by QA at `282884e01a76` |
| P4-29 | A, **major** | The table's order taker has signed out: Water and Clean ring nowhere, not even at the manager | CLOSED by QA at `7f1698c5a4af` |
| P4-30 | A, minor | After a reload "Add to it" before Resume leaves the unsent order behind (it waits in Held, nothing is lost) | CLOSED by QA at `282884e01a76` |
| P4-31 | A, **major, money** | Return, tax inside the prices + a service charge: the tax on the service charge is not given back | LATER (`main`'s); **for the lead, first of Later** |

**FOR THE LEAD, P4-3.** §8.2 (B-11) says "what the guests of a table asked for stands at the top of its sheet", and names no person. The sheet makes the rows from the signed-in person's own alerts (`GuestCalls.tsx`), so Imran, who opens Bilal's G1, does not see that water is wanted and has no Done. Everyone's calls need them from the hub: for example a part `calls` in `table-guests` (§6.4), read when the sheet opens and after the frame `guests` or an alert. That is a new field in a query of the spec, so it is not built. Two answers are possible: (a) everybody who opens the sheet sees them: the field goes into §6.4 and the fixer builds it; (b) only who was alerted: §8.2 says so and P4-3 is closed. The fixer would take (a): `CloseGuestCall` already lets anyone with `take-order` press Done.

**Lead's answer, P4-3 (29 Dec, 16:05):** (a), as you would. Spec row B-14 in §6.4 and §8.2: `table-guests` gains `calls: [{ alert_id, reason, word, dishes, raised_at }]`, all open `guest_call` alerts of the table (its visit, seating or table, as `closeCleaned` finds them), oldest first; read when the sheet opens, and again on the frame `guests`, on an alert of the kind `guest_call` raised or closed, and after Done. The sheet shows these instead of the person's own alert rows; Done stays with `take-order`. No name, no phone number, nothing new for the desk or the floor. Test first, in `calls.int.test.ts` and `TableSheet.test.tsx`.

**The fixer on B-14:** built as answered. One addition: an alert frame reaches only who is alerted, and the frame `guests` does not change with a call, so the open sheet of anybody else would not hear of a new call or of a Done; it reads `table-guests` again every 10 seconds while it stands open. It also reads with phone ordering switched off, as a phone at the table may still call (R12-2).

**FOR THE LEAD, P4-5 (major).** (QA, 29 Dec 16:47: the same with everybody else signed out, so a manager who works alone never reads the word while the call is open. From the next build the table's sheet shows it to them, B-14; banner, inbox and Needs you still do not.) Bilal's tablet sleeps, his session is still open: a call of his table goes by 01d §3.4.3 to a manager "for Bilal". Such a row gets the lock text only (the one card rule, 01d §6 batch 3, AD-162 / AD-163: "read-only rows (informed, "for", right removed) get `lock` only"; `cardRule` in `alerts/ws-frames.ts`). So banner, Needs you and inbox read "Guest is calling", without the word, for two calls the same text; by the same rule the manager does not read the dishes of an order that did not go, "Cash" or "Card" of a bill, nor the number of items and **the allergy** of `guest_order`. The rule is ruled in 01d and holds for every module, so it is not touched. Advice: a kind field, for example `for_card: true`, set only on `guest_call` and `guest_order`, with which a "for" row gets the card on that person's own staff session (frames, catch-up, inbox alike); a line in 01d §3.5 and §6 batch 3 and in 02q §6.5. No amount and no name of a guest is in these two cards. With B-14 the manager reads the word, the dishes and the mode in the table's sheet already; the allergy is not in `calls`.
QA also saw: Kamran, who signed in on that tablet after the calls came, did not get them. That is how alerts work (they go to who is there at that moment); the sheet shows them to him now.

**QA CLEAN, Phase 4, 29 Dec 2026, 20:13, at `282884e01a76`.** Last round: scenarios 1, 5, 6, 9, 11, 12, 13, 15, 16 OK; 10 is saved as BUG only for P4-31. QA's words for the lead: "I call the phase clean all the same because the fault is not 02q's: returns.ts and compute.ts are the same (I compared the files) ... If you count it, the phase is not clean." By class: A, all closed or LATER; B, none, Decisions none; C, none open. LATER from Phase 4: P4-31 (major), P4-1, P4-15, P4-18, P4-23 (minor); older majors, LATER: P1-15, P1-24, P1-38. Not done by QA in the last round: service charge off in scenario 10, the tablet at 800x1280 and the activity log in scenario 16; at P4-28 the move by a manager on the screens (the hub test has it). Full CI has not run on this commit: it runs on the lead's pull request.

**Sixth push of Phase 4, 29 Dec 2026: P4-26 (the bill sheet), P4-28, P4-30.** Own checks: typecheck and lint 0; related tests 7,473 passed, 2 skipped; browser files 10 passed, 3 skipped; the bill sheet's buttons measured in a real browser at 390, 360 and 320 px, English and Urdu: 38 px before, 0 now. No CI (QA round). QA closed P4-5, P4-27, P4-29 at `7f1698c5a4af`. Nothing else is open for the fixer. Decisions: none.

**Fifth push of Phase 4, 29 Dec 2026: P4-29 (major), P4-5, P4-26, P4-27.** Own checks: typecheck and lint 0; related tests 5,841 passed, 2 skipped; browser files 10 passed, 3 skipped. The five new tests fail without the fixes. No CI (QA round). QA closed P4-19, P4-20, P4-21, P4-22, P4-24, P4-25 at `d57905f08102`. Open for the fixer (next push): P4-28 (B-3c), P4-30. Decisions: none.

**Fourth push of Phase 4, 29 Dec 2026, 18:15: P4-20, P4-21, P4-22, P4-24, P4-25.** Own checks: typecheck and lint 0; related tests 7,780 passed, 2 skipped; browser files 10 passed, 3 skipped. No CI (QA round). QA closed P4-12, P4-13, P4-14, P4-17 at `3be037b09bb1`; P4-19 can be seen with this build. Open for the fixer (next push): P4-5 (`for_card`), P4-26, P4-27, P4-29 (major). For the lead: P4-28. Decisions: none.

**Third push of Phase 4, 29 Dec 2026, 17:35: P4-12, P4-13, P4-14, P4-17, P4-19.** Own checks: related tests 9,279 passed, 2 skipped; after them one unused import was taken out (lint), then typecheck and lint 0 and the hub's guest tests 236 passed; browser files 10 passed, 3 skipped. No CI (QA round). QA closed P4-3, P4-4, P4-7 to P4-11 at `8490b4967597`. Open for the fixer: P4-20 to P4-22 (next push). For the lead: P4-5, P4-6, P4-16. Decisions: none.

**Second push of Phase 4, 29 Dec 2026, 16:56: code `46f7ee3ac` (P4-3, P4-4, P4-7 to P4-11).** Own checks: typecheck and lint 0; related tests 6,097 passed, 2 skipped; browser files 02a-map, 02b-dine-floor, 05-desk-qa5-money: 10 passed, 3 skipped. No CI (QA round). In QA's hands: these seven. Open for the fixer: P4-12, P4-13, P4-14, P4-17 (next push). For the lead: P4-5, P4-6, P4-16. Decisions: none.

**FOR THE LEAD, P4-6 (minor).** Kamran chooses 2 guests at free G4 and starts an order; a guest's round opens G4 first; "Add to it" sends `OpenTable { table_id, seating_id }`. The hub ignores a `party_size` for a table that is open ("no event carries it", owner 10 November, Q3; `open-table.ts`), so the table has no number and the next phone is asked. V-10 speaks of the visit and the seating, not of this case. Keeping the 2 needs an event that sets the number of an open table, so nothing is built. No bill or order depends on it. Advice: leave it, or Later.

**For the lead, no answer needed (QA's remark at P4-27).** After a move (B-3b) or a new holder (B-3c) the phone and the table's sheet keep the time of the guests' first tap (`first_at` in the call's values). "Needs you" and the inbox show the age of the alert itself, so there the call starts again at "0 min ago". To change it, the alert's frame would have to carry the first tap; not built. "Take over" by the table's own order taker is treated as the other two ways a table changes hands.

**For the lead: "Ready to serve" with the order taker signed out, tried by QA at `d57905f08102`** (G1, Bilal's by the plan and in his hands; Bilal signed out, the manager signed in on the tables view, 29 Dec 18:55). Ready at 12:25 on the hub's clock: the manager heard nothing in the first minute. A bit under two minutes later one banner with the dish, gone after about 16 seconds. No line in the inbox, open or today; "Food ready" stayed 0 (round 2 was still cooking, that may be why). So the manager does hear it, but late, once and briefly. QA did not see whether it comes again or has a sound. `main`'s, Later, as you said.

**FOR THE LEAD, found with P4-29 (`main`'s, no answer needed for 02q).** `fallbackFor` in `alerts/routes.ts`: for a holder who is signed in nowhere, the level "the zone's order taker" is asked before the managers; when the holder IS that order taker (the usual case: a table of their own plan), `level.some((id) => id === subject)` returns nobody and the managers are never asked. For the guests' calls and orders 02q repairs it on its own side (nobody reached → `managers`, §6.5, as `CallWaiter` does). "Ready to serve" (`kds/commands/ready.ts`, `kds/ticks.ts`) uses the same chain, so food that is ready at such a table probably rings nowhere either. Read in the code, not tried on a build. Advice: a person who would be asked twice ends that level, not the chain.

**FOR THE LEAD, P4-28 (minor).** G4 has Water and the ask for the bill open; Bilal gives the table to Kamran and signs out. `table_team` was resolved when the call rang, so both rows stay with Bilal. Kamran gets no banner, no inbox row and no "Needs you" row; the calls are only in the table's sheet (B-14). The guest's second tap within five minutes is the same call. B-3b has the move of a party, nothing for a table that changes hands. Advice: the same as B-3b, when a table gets another holder (accepted handover, moved by the manager) its open calls and `guest_order` rows end `obsolete` and ring anew at the new holder; no new event or kind. Not built. If yes, please say whether "I'll take it" of nobody's table counts too (my advice: no, whoever takes it has the sheet open).

**FOR THE LEAD, P4-16 (minor).** QA's scenario 17 expects the log to name who removed a phone. The log is folded from events, and §6.4 gives `RemoveGuestPhone` none (`PauseGuestOrders` has `GuestOrdersPaused`). A line needs a new event, e.g. `GuestPhoneRemoved { table_id, visit_id, member_id, by_staff_id }`, an audit fold and its words in both languages. Nothing is built. Please say yes with the event's form, or Later.

**For the lead to know, P4-17:** X-8 wants the actor "Guest (Ali)". The log lists only a guest's ask for the bill, and neither `BillRequested` nor `GuestBillAsked` carries the member, so it says "Guest" / "مہمان" without the name.

**KIT READY, Phase 3, 29 Dec 2026, 12:07. Tested commit: `0629ae4ce2ff`.** The restaurant is seeded anew (migration `0054_table_qr`). New in the kit: one page with two phones, the tablet and the kitchen side by side, and actions that do one thing at once or by themselves some seconds after the next Send (a dish off, its price, the last one sold, phone ordering off, the hub stopped or without power, Stop tapped by the other phone, a phone cut); "Lose the next answer" for Send and Stop too; tax, rates, service charge and rounding through the owner's API as real new snapshots; a dish with a paid option chosen by default. "Guest opens a table" is gone. Tried by the fixer in a browser: Send on two phones and the round on the kitchen screen with "QR"; Stop from the other phone at 4.6 s; in the five seconds a dish off, a new price, the hub stopped, phone ordering off: nothing went, the lines were back, the reason was right. Decisions: none. P2-6 (05 PC-6) comes with the first push.

### Phase 3 in QA: the kit's state, 29 Dec 2026, 13:38

First push of the phase. Own checks: typecheck, lint, all related tests (10,679 passed, 2 skipped), and in the browser (kiosk) `02a-map`, `02b-dine-floor`, `05-desk-qa5-money`, `05-qa7-screens` (28 passed, 3 skipped). QA's scenarios 1 - 35 and 37 have a result; no blocker. Decisions: none.

| Bug | Class | What | State |
|---|---|---|---|
| P2-6 | A, minor | The request to take back a give-back now says so (PC-6); reopened once (amount and method were missing on the banner, the PIN page and the cashier's list) | CLOSED by QA on `5740316504e4` |
| P3-1 | C (kit), major | The kit's page Five seconds | CLOSED |
| P3-2 | A, minor | The desk's Cash / Card buttons name today's tax rate | LATER (`main`'s) |
| P3-3 | A, minor | The desk does not say that an order is on its way | LATER (Phase 4, task 13a) |
| P3-4 | A, minor | "800.4" on the phone | CLOSED by QA on `25ba4162bb64` |
| P3-5 | A, minor | Paid or ordering off: what was ordered could not be read, an empty half bar | CLOSED by QA on `25ba4162bb64` |
| P3-6 | A, minor | "QR order did not go" did not say what | CLOSED by QA on `25ba4162bb64` |
| P3-7 | A, major | The cart did not say "Only 3 left", the total was silently smaller | CLOSED by QA on `25ba4162bb64` |
| P3-8 | A, minor | The card "QR order" had no number of items and no allergy | CLOSED by QA on `25ba4162bb64` |
| P3-9 | A, minor | Needs you: a late table of nobody in two rows | CLOSED by QA on `5740316504e4` |
| P3-10 | C (kit), minor | Slips showed no picture of the bill | CLOSED by QA on `25ba4162bb64` |
| P3-11 | A, major | + adds a paid extra that is preselected (PR-7: never) | CLOSED by QA on `5740316504e4` |
| P3-12 | A, minor | Stop without a connection: white on yellow | CLOSED by QA on `5740316504e4` |
| P3-13 | A, minor | "Drinks first" jumped back to "All together" after the menu, Stop or a refusal | CLOSED by QA on `f260b2c2f985` |
| P3-14 | A, minor | The desk's rounding line hides the tax that is inside the prices; the total is right | LATER (`main`'s) |

Second push, 14:12: P2-6 (the rest), P3-9, P3-11, P3-12. Own checks: typecheck, lint, related tests (3,872 passed), in the browser `02a-map`, `02b-dine-floor`, `05-desk-qa5-money` (10 passed, 3 skipped).

**QA CLEAN, Phase 3, 29 Dec 2026, 14:43, on `5740316504e4`**, after a last round (1 to 7, 10, 12, 14, 15, 18). No order lost, none twice, every bill checked by hand. No class B. Not repeated in that round, tested on earlier builds or as the notes say: service off, a deal, a paid option in the totals, a dish switched off, two lines of one dish, paying while an order is on its way, nobody signed in as order taker, a table held by another order taker, the sizes 360x740 and 320x640. Not testable yet: the pause of one table (no button), an allergy on the phone.

Third push: P3-13 only. Own checks: typecheck, lint, the guest page's tests (43 passed).

**For the lead, QA's remark:** when a guest has sent first, the tablet shows the right line with the guest's name and beside it a red one, "Bilal just seated G2", to Bilal.

**KIT READY, Phase 2, 29 Dec 2026, 08:11. Tested commit: `c53f5c72b893`.** Decisions: none yet. New in the kit: six guest phones (each its own address at the door), the page Cards, `table_qr` added to the snapshot on its way into the hub, the clock that moves while hub and cloud run. Tried by the fixer in a browser: scan, name, "Are you together?", one cart on two phones, a cut phone and its return, a lost answer counted once, a wrong and a replaced card, phone ordering off and on, the end by time after 30 minutes, hub stop and start, "Same guests?" on the tablet. 
**Phase 2, round 1, 29 Dec 2026, 08:15 to 09:09, on `c53f5c72b893`:** scenarios 1 to 21 and 15 of QA's own (22 to 36). No blocker. Decisions: none. Bugs:

| Bug | Class | What | State |
|---|---|---|---|
| P2-4 | A, major, money | 05 PC-5, DG-5: a give-back typed by mistake had no button on the cashier's desk (the lead's `d870e4c84` changed the hub and the bill screen, not the desk's list). Now "Ask a manager to change it", never one tap; then the give-back panel shows the payment again, so that it can go too | CLOSED by QA on `1006a1fba11b`, drawer right to the rupee (with the lead's P1-32 check) |
| P2-1 | A, minor | V-4 – V-8a: a phone whose table went to others read only "Thank you" | CLOSED by QA on `1006a1fba11b` |
| P2-2 | A, minor | §3.2: a paid table still showed the unsent cart | CLOSED by QA on `1006a1fba11b` |
| P2-3 | A, minor | §6.1: phone ordering switched off: + and the cart looked live. The view now says `paused` (existing word and sentence) and has no lines; the lines are kept for when it goes on | CLOSED by QA on `1006a1fba11b` |
| P2-5 | A, minor | "Are you together?" answered No after the staff have seated the table: the phone joins that party. Now `ask_staff`, by the lead's row B-7 | CLOSED by QA on `d2f349535d3e` |
| P2-6 | A, minor | The manager's request to take back a give-back reads "Remove payment, Rs 548, Cash", as for a real payment | **FOR THE LEAD** |

**FOR THE LEAD, P2-5:** V-1 lets a new phone into a table opened by staff without a question, and V-1a's No speaks of a `CHOOSING` visit only, so the hub does what is written. Proposal: a No about a visit that has been seated since (`asked` = the seated visit) joins nothing and reads "Please ask the order taker". It needs your row and the reason word, so nothing is changed.

**Lead's answer, P2-5 (29 Dec, 10:10):** yes, as proposed; spec row B-7 in V-1a. The reason is the existing `ask_staff` with its existing sentence, no new word. When `asked` names a visit that is `SEATED` at this table now: `together: false` → the refusal, nobody is made and the table's join is given back; `together: true` → the phone joins the party. A phone that comes with no answer at a seated table joins as today (V-1). Test first in `visits.int.test.ts` and one row at the door. Then round 2.

**Lead, on the remarks:** none stops Phase 2. "Send this first" and the full order get their words with Phase 3, where Send exists. The list that moves under a finger, and a dead card noticed late, go to plan task 18. The number of guests on every phone stays: it can be skipped, and only the first answer counts. The day-close sentence and "those guests have left" on the tablet: Phase 4 list.

**FOR THE LEAD, P2-6:** the money is right, the words are not: the banner, the card, the PIN page and the cashier's waiting list do not say that it is money given back. The `remove_payment` request carries amount, reason and bill, no direction, so it needs a new field in its details (05 DG-5, 01d) and words in both languages. Not changed.

**QA CLEAN, Phase 2, 29 Dec 2026, 10:22, commit `1006a1fba11b`.** The last round (1, 2, 5 to 9, 13, 14, 16, 17) is OK, no new blocker or major, no question for the owner. The build with P2-5 comes after it: QA tests P2-5 and scenarios 5, 6, 16 on it.

**QA CLEAN, Phase 2, 29 Dec 2026, 10:44, commit `d2f349535d3e`.** P2-5 CLOSED; 5, 6, 16, 29 OK on this commit. The rest of the last round was OK on `1006a1fba11b` and was not repeated, because only P2-5 changed. Decisions: none.

Checks for P2-5, on this server: typecheck, lint (0 errors), the tests related to the changed files: 5,458 passed.

**QA's remarks, no bugs, for the lead to weigh:** the number of guests is asked on every phone (V-10 wants it of the first; the page cannot know before the scan); a dead card is noticed only after "Open the menu"; the weighed line shows no price in the cart; at 99 of one dish it says "The order is full"; "Send this first" while nothing can be sent yet (Phase 3); when a line goes, the list moves up and a finger already on its way hits the next dish; after the day close the phone says "Scan the card again to order"; staff who answered "Same guests" are not told that those guests had left meanwhile (V-4).

Checks before this push, on this server: typecheck, lint (0 errors); the tests related to the changed files, 10,375 passed. One file, `package-hub.int.test.ts`, failed because no client build existed at that moment, and passed after the build (12 of 12). `05-desk-*` e2e on the kiosk: 96 passed, 2 skipped (they skip themselves). There is no e2e file for the guest's page yet. No CI.

**KIT READY, Phase 1, 29 Dec 2026. Tested commit: `69c3a1c466c6`** since 29 Dec 2026, 05:43 (before it `d9140cf08e6b`, `53055fdde0e4`, `05a17d55a6d6`, `11ff8bc0126e`; later commits are docs only until the next RESTART READY). Decisions: none yet.

**QA CLEAN, Phase 1, 29 Dec 2026, 06:45, commit `69c3a1c466c6`.** The last round (1, 2, 4, 8 to 19) is OK on this commit, no new blocker or major. No class B question came up, so there is no Decision. What the lead should know before the merge:
- Scenarios 21 to 35 were done on earlier builds of this phase, not again on the last one.
- Not seen in the kit, proved by the hub's tests only: the hub's refusal of a removal after a give-back (05 PC-5).
- **No CI has run on the fixes of this phase** (the rule of the QA rounds): only the checks written below, on this server. The whole client and hub suites, the tablet size and the full e2e set are still to run.
- Majors under Later, all there before 02q: P1-15, P1-24, P1-38. P1-21 is about 02q's own row H-5.

**Bugs** (29 Dec 2026). Open for the fixer: none. Fixed, waits for QA: none. For the lead: nothing to answer. Closed: P1-3 (C, kit), P1-4, P1-13, P1-14, P1-18, P1-19, P1-22, P1-23, P1-28, P1-32 – P1-34. Later: P1-1, P1-2, P1-5 – P1-12, P1-15 – P1-17, P1-20, P1-24 – P1-27, P1-29 – P1-31, P1-35 – P1-41. A later task: P1-21.

**P1-19, part 2 (Later, with P1-26), the cause (read in the code, not proved in a run):** `notMineToAct` in `alerts/Inbox.tsx` leaves out a row that only informs (`set: 'informed'`). It was written for the cash desk (05 QA23-13), but `StaffApp.tsx` gives the desk's rule to every device of a person who may take payment, so to every manager's phone. It is `main`'s. With part 1 the present manager is the receiver, not an informed one, and has the row. An informed second manager still has only the banner. Left as it is.

**The kit, 29 Dec, 06:38 to 06:42:** QA's reset failed and the kit was down: it rebuilt the restaurant but loaded the old hub's copy. Repaired in the kit, no product code; a second reset, all devices and the owner app checked.

**To know:** cash given back on a bill never closed opens no drawer; the drawer and the receipt come with "Close bill", one tap later (P1-33, point 4; no row found). The button there now says "Given back", without "print".

- P1-4: the cause is the one the rows assume. Checked: every `features/desk`, `features/billing` and `i18n` test, `05-desk-*` and `05-golden-day` on the kiosk, and a new e2e file `05-desk-pc-close-blocked.spec.ts` (a void asked between the money and the close; another counter closes; the drawer has the bill once). The new e2e file has no time in `tools/ci/e2e-timings.json` yet (about 20 s here): to add after its first CI run.
- P1-4, e2e on this server: all of `05-desk-*` and `05-golden-day` pass but two tests, `05-desk-qa5-hold` QA5-15 and `05-desk-qa6-screens` QA6-28 ("· offline"). Both also fail here with the client from before the fix. In QA6-28 the test's hub clock runs slower than real time (11 s in 16 s in the log), so the other counter reads "offline" too early. `05-desk-qa17` QA17-1 failed twice under load, then passed. No existing test of the desk was changed. In the unit run beside the typecheck five desk tests failed, four on the 5 s limit and one new one on a fixed wait (it now waits for the text); run without the typecheck, all pass.
- This batch (P1-14, 18, 19, 22, 23, 28), checked on the server: typecheck, lint; the hub's `test/tables`, `engine`, `alerts`, `delivery`, `billing`, `orders`; the client's desk, billing, orders, tables, audit and texts; all of `packages/events`; on the kiosk `05-desk-*`, `05-golden-day`, `05-qa*` (168 passed, 2 skipped), `12-delivery-a, b, c`, `02a-map`. No failure.
- P1-32 and P1-33, checked on the server: typecheck, lint; every client test of desk, billing, audit and texts; `05-desk-*` and `05-golden-day` on the kiosk, run in two halves at once: 144 passed, 2 skipped, 3 failed (QA5-15, QA6-24, QA17-1). The three files run again alone: 22 of 22 pass, so it was the load. No test was changed for it.
- P1-34 and 05 PC-5, checked on the server: typecheck, lint; hub billing and tables 1637, client billing, desk, alerts and texts 1828; kiosk 91 of 91 (`02a-tables`, `02b-bill`, `t1-bills`, `05-desk-qa5-money`, `-qa5-leftovers`, `-qa6-screens`, `05-golden-day`). **One older test changed for PC-5:** the end of "[05 §3.5 (7), §3.7] a cash out is a step multiple" in `payments.int.test.ts` had a manager remove the give-back and then the payment; PC-5 refuses "every payment of that split", so it now expects the refusal of both. So a give-back typed wrong on a never-closed bill cannot be taken back any more, only put right with a new payment, as PC-5 says. A late approval does refuse with `BILL_NOT_OPEN`; the manager can still reject the request. QA found no way on the screens to have a waiting removal and a give-back on a bill that stays open, so that refusal is proved by the hub's test only, not in the kit.
- P1-4, two things to know. The change from the first payment is said when the money is in, not again on the done screen. Split stays possible while a dish is not weighed, so the other people can pay their part.

**Later: faults that `main` has too, not 02q's** (P1-1, P1-2, P1-5 and the rest: read in the code; `apps/client/src/features/staff/orders` on this branch is the same as on `main`; nothing was run on a build of `main`)

- **P4-31 (MAJOR, money): please put it first.** A return on a paid bill with the tax INSIDE the prices and a service charge gives too little back. `packages/domain/src/billing/returns.ts` and `compute.ts` are byte for byte those of `main`. Run with QA's bill (Karahi 1,450, Fish 1,810, discount 260, service 10 %, cash to Rs 10, paid 3,300): the Karahi gives 1,450, right is 1,470; then the Fish 1,810, right is 1,830; so Rs 40 of 3,300 stay with the shop. The credit note does not add up: its rounding row says +1.00, its lines with the tax on the service charge make 1,467.40. With the tax ADDED to the prices the sums are right, also with a service charge. Cause: `returnedPart`, `taxSum = inv.prices_include_tax ? 0 : ...`: right for the dishes, but the charge is never tax-inclusive (05 §3.5 (4)), so its tax stands on top and must stay in. Repair, not built: with the tax inside, `taxSum` = the tax of the credit's own `service_charge.taxes`. Tests first: this bill, returned in one go and in two, cash and card, a mixed bill, no service charge (unchanged). Look also at the credit note's printed rows, a reopened bill after such a return (L5, the carry), and a returned delivery. Only a shop with both settings is hit; whether the restaurant has them I do not know. It was tried on the kit and in the calculation, not on a build of `main`.
- P3-2 (minor, 02q M-2, 05 R6-1): after the owner has changed the tax rates, the Cash and Card buttons of the desk name today's rate (`DeskScreen.tsx`, `cashMode.tax_rate_bp`), not the rate the bill is taxed with. The amounts are right.
- P3-3 (minor, 02q S-1a; **not `main`'s, Phase 4**): the desk does not say "G5 is sending an order" nor "+1 Daal just now": plan task 13a.
- P4-23 (minor): manager's tablet in Urdu, sheet of a table that asked for the bill: the box `.dn-prom` (`dn.prom.bill`) reads its number at the wrong end, and its big letters (`font: 800 28px/1.1`) cover the small line above; the red box "5 min late" is the same one. Text and style are `main`'s, 02q changed neither. Read in the diff, not run on a build of `main`.
- P4-18 (minor): G5, Family deal with a soft drink, "Drinks now, food 11:57", Send at 11:39: the order taker's "Sent" message says "Food together at 11:42 AM", the deal "Now"; tile, sheet and the guests' phones say 11:57. The message is `orders/send/sent-times.ts`, which 02q has not changed. Read in the diff, not run on a build of `main`; cause not looked for. Seen once.
- P4-15 (minor): waiter's phone, 390x844, Urdu: the sheet "Cancel table?" (`voids/CancelOrderSheet.tsx`, `.vgrid` in `pulse-04.css`) keeps two columns on a phone, and the words of its two last buttons lie over each other. Read in the diff: 02q added only the reason chip "Wrong QR order" there; the layout is `main`'s. Not run on a build of `main`. The desk's crossed-out amount of a returned dish on a paid bill (seen with P4-13) is `main`'s rule too (05 DB-42).
- P4-1 (minor, §8.1): in Urdu the desk's strip "Bill changed: Rs 662 → Rs 1,158" points its arrow at the old amount: `billing.desk.bill_changed` in `ur.ts` has "→", read from right to left it must be "←". The letters are cut by the strip's line height (as P1-27). The words, the arrow and the strip are the same on `main`; the amounts are right.
- P3-14 (minor, 05 G-24, §3.5 (6)): with the tax inside the prices, the desk's bill adds the whole tax in the tax line and takes it away again in "Rounding −Rs 844" (`BillCol.tsx`, the same on `main`). The total is right (6,450, counted by hand). It should say the tax as included, as the receipt does.
- P1-15 (major, 02b DN-B45, DN-B46): "Open orders" on the dine-in floor always says "No open orders". Cause: `orders/queries/open-orders.ts` answers `all` with takeaway, parking and delivery only.
- P1-24, P1-35 (major, 02a §3.12, 05 T-1): after a table has paid and ordered again, Split still offers the paid round and the hub moves it; the new table is stuck with a bill of Rs 0 and no Clean. The list and the hub's check do not look whether a round is paid. The list's round numbers are not the sheet's, and it jumps after the first tick.
- P1-18, left: the amount on a held delivery and on the manager's "cash once" card is still items and charge, without tax.
- P1-25 (minor, Urdu): at the top of the table sheet the blue (bill asked) and the red (late) box print one line over the other, with the number at the wrong end.
- P1-26 (minor; near P1-19, part 2): "Food ready" never stands in the inbox of an order taker who may also take payment. By the code (not proved): `readyRule` in `StaffApp.tsx` gives that person the cash desk's rule.
- P1-27 (minor, Urdu): the cash desk: cut letters, the word on Exact over its amount, the sums not in one column, "type" in English.
- P1-29 (minor, Urdu): the closed line of a rejected request has a hole where the time should be; titles on five Manager tools cards touch the line below.
- P1-30 (minor, 02b §8 Late cards): a table's sheet has no late card (Wait) for an alert that came while the sheet was closed, until the tablet connects again; the inbox's Answer opens a read-only card. By the code (not proved): `OrdersPart.tsx` collects `SlipWarned` only while the sheet is open.
- P1-31 (minor, 02a Split / Move lists): on the phone the tag "Bilal's" covers the table's name in Split's list of free tables (`MiniTile` in `dialogs/MovePick.tsx`).
- P1-36 (minor, 05): the day report lists a carried order under the table where it was sent, not where the party sits now. By QA's clue `billing/queries/reports.ts` takes the table from `audit_orders`. Count and sums are right.
- **P1-38 (major, 03b §3.3 K2; please look at it early in the batch of old faults):** "Send what's ready" with "Hurry it" says Sent, but an open kitchen screen shows no EXPEDITE until its page is loaded again. The kitchen screen's code and the hub's sockets are the same as on `main`; cause not looked for.
- P1-37 (minor): on the phone tile the line "Food 11:44 AM" can run out of the tile.
- P1-39 (minor): phone size, tablet cut off: the chip "as of 10:27 AM" covers the end of the table sheet's title (`.tv__hd > .dn-asof` in `pulse-dine.css`, `main`'s).
- P1-40 (minor): with about 15 "not started" alerts on the kitchen screen, Next, Later and "Give me more" are pushed below the edge and the column does not scroll. `main`'s code; cause not looked for.
- P1-41 (minor): the next day the tile of a carried table still says "Food ready, Ready 1", while its sheet says "Not tracked, nothing ready" and the Pass is empty. The tile's ready mark is `main`'s; seen on a table of nobody, not tried with a holder.
- P1-6 (minor, no row known): the answer card on the tablet cuts its last word ("Rs 180 · Rej"). `features/alerts` is the same as on `main`.
- P1-7 (minor, 02a DN-32): "Held" stays on the tile after Send now. Cause: `HeldOrderSent` is not in the list of `tables/map/map-store.ts`, same as on `main`.
- P1-8 (minor, near 02a DN-54): after my own Move the sheet of the table just left opens as "Seat at G2". Cause: `onMoved` in `TableSheet.tsx` calls `done()`, which reads the old table again; 02q changed other lines of this file, not these.
- P1-9 (minor, 05 T-1): Join with a payment on the bill says only "That did not work". Cause: `tables/errors.ts` does not know BILL_HAS_PAYMENTS.
- P1-10 (minor, words, no row): some texts call staff "he" or "she" ("she can move it").
- P1-11 (minor, **a question for the lead**): a late alert keeps the old table's name after a move. 03a R-2 fixes the name when the alert is raised, and no row says it follows a move.
- P1-12 (minor, **a question for the lead**): "Hand over to someone else" on a declined hand-over does nothing visible when that table's sheet is open. Cause: `handOverAgain` in `cards/ResultBanner.tsx` (the same file as on `main`) only goes to the table's address. No row found that names the screen it opens.
- P1-16 (minor, **a question for the lead**): Split of a joined party tags every table with the primary table's order taker (R6 reads "Owais's"). `tables/queries.ts` is the same as on `main`; 02a §3.6 gives a seating its primary table's order taker.
- P1-17 (minor, 02a §8, a grey slot says why): for a waiter without take-order the grey Bill says "order first" on a table that has ordered. Cause: `bill_off` in `sheet/u3-model.ts` and `U3Parts.tsx` has one text for every reason; both files are the same as on `main`.
- P1-20 (minor, 02a §3.13): "Call sent, 14 min" stays on the tile after the call has ended, also on the next guests. Cause: `local-flags.ts` keeps it by table, and `Clean.tsx` clears it only on the device that cleans; both files are the same as on `main`.
- Found by the fixer: the button "Close bill · already paid" shows "Enter", but the key does nothing there (`keymap.ts`, phase `bill`).
- P1-1 (minor, 02a DN-103): a line on the table sheet still reads "Ready", not "Ready at the Pass" or "With you". Cause by the code: `OrdersPart.tsx` takes the tile from the last catch-up (`shell.live.part('tables')`), so a table opened after it has another `seating_id` there and `placeOf` gives null; the box and the Serve slot read the refreshed map. Idea: `TableSheet` hands its own tile down.
- P1-5 (minor, 02b DN-B24): Mark served of a line that waits for its weight is on, and the hub's refusal reads "This item has moved on". Cause: `servedCandidatesOf` and Mark served in `view/LineActions.tsx` do not leave out a weight-pending line, and ITEM_WRONG_STAGE always reads `line.err.stage`, whatever its `stage`. The hub is right: nothing is served.
- P1-2 (minor, near 02b QR3-3): the badge on a weighed dish's menu card counts grams ("1250") and covers the name. Cause: `unitsOf` in `order-screen/cart.ts` adds the quantity; `cartCount` counts a weighed line as 1. `unitsOf` is also the stock cap, where grams are right, so the badge needs its own count.

- The kit is outside the repo, started as `pos-qa kit ...`; README in its folder. "Guest opens a table" is a stand-in: it calls `openSeatingForGuest` and `submitRound` inside the hub.
- Checked: the six devices, the owner app, the frames, a guest's table with the round in the kitchen and on paper, "I'll take it" with its answer lost, one device cut and back, reset, hub-stop and hub-start, next-day, a restart with its data.
- An order left unfinished overnight leaves the kitchen screen: the product's own rule (03a §3.3, abandoned), not a fault.

Server: created 29 Dec 2026; next the sign-ins (`docs/runbooks/qr-server.md` §2). Open Decisions: none. Later: –

## Phase 1: what is done and what is open

| Part | State | Proof |
|---|---|---|
| 2. Ids, status words, codes, events | done | `packages/domain`, `packages/events` tests |
| 3. `submitRound` out of `SubmitOrder` | done | every hub test under `test/orders` and `test/delivery` passes, none of them changed |
| 5. Nobody's table, on the hub | done | `apps/hub/test/tables/claim-table.int.test.ts` (18), all of `test/tables` |
| 5. Nobody's table, on the tablet: "Nobody's table · I'll take it", names in lists and the audit | done | `actions.test.ts`, `TableSheet.test.tsx`, `FloorTile.test.tsx`, `api.test.ts` |
| H-4: a late alert (`slip_warning`) for a guest's order; the assigned order taker, else a manager | done | `fires-alerts-tick.int.test.ts` [02q H-4] |
| Task 1 rows: 02a X-5, 02b X-6, 03a X-7a | done | 02a v1.1.37, 02b v1.0.70, 03a v1.2.26, 02q v1.2 |
| Two fresh reviews of tasks 3 and 5 | done, 29 Dec 2026: no blocker; 4 major and 6 minor found and fixed (below) | `claim-table.int.test.ts`, `filters.test.ts`, `move-join-split.test.tsx` |
| Server script, guide, prompts | done, tried only against a stand-in for Azure | `docs/runbooks/qr-server.md` |
| Full CI by hand | green at `8f02723c`, 29 Dec 2026 | gate 52367555714 ("test hub (1/2)" hung at checkout on GitHub's side, run again: green); lane-e2e 52367620051 (05-desk-qa6-screens R6-22 failed once, green on its one re-run and 4 of 4 in the lead's session: flaky) |

**Found by the two reviews and fixed:** nobody's bills missing from an order taker's bill list; nobody's tables hidden under "Mine"; a ready dish at nobody's table told nobody when no order taker was signed in (now the managers); "I'll take it" on a table somebody else was ordering at; a claim lost when my lock was on my other tablet; a handover asked for a table of nobody; corrections on a closed seating nobody took; Join and Clean without a name; the clock read twice in one order; the error codes missing from Foundation §6.2.

**Carried to later tasks:**
- 02q H-5, `TABLE_NOT_FREE.details.guest` (02a v1.1.37 says: its own task and bump). Until then a waiter with an open draft for a table that a guest just opened reads only "G5 was just seated", with Send grey (QA P1-21); the draft is kept. **For the lead:** `02q-plan.md` does not name H-5; please put it into a task.
- Before the first writer of `TableQrCodeSet`, `GuestBillAsked`, `GuestOrdersPaused` (tasks 6, 13, 13b): their socket audience (`tables/audiences.ts`) and their audit words.
- Task 21: "Needs you" rows of a table of nobody under Mine (its bill, its ready food).
- Phase 3: `submitRound` gets the guest fields and its own name in the log.
- Before the first install: an older hub build does not know the new events, so an update that is rolled back after the first QR event cannot read its log. To be answered with 10's rollback rules.

**CI and merge:** nothing goes into `main` until the owner says so (29 Dec 2026); the full CI runs then, on the pull request (loop §1). The next phase is built on this branch without waiting for it.

## From the lead

- 29 Dec 2026, fixer: your prompt file has changed. No CI during QA; check on the server, build, "RESTART READY". Do not ask the owner for the right to start workflows.
- 29 Dec 2026, QA: begin Phase 1 with the commit the kit shows.
- 29 Dec 2026, 02:15, fixer: **P1-4 is class A now. Fix it on this branch, first of all**, test-first, by 05 v1.0.105 rows PC-1 – PC-3 (client only, `features/desk`). It is `main`'s fault, but it is money and this branch goes to `main` anyway. One commit of its own, so that it can be taken alone. Run every `features/desk` and `features/billing` test, and the `05-desk-*` and `05-golden-day` e2e files on the kiosk. If the code shows another cause than the rows assume, write it here and stop.
- Same time, fixer: P1-1 and P1-2 stay under "Later".
- Same time, QA (please post in the kit): after the fix re-test P1-4 with cash, card and a mixed payment, a waiting void instead of the weight, leaving the bill and coming back, a second counter, and the shift's cash at the end. Money taken once, said rightly, change once.
- 29 Dec 2026, 03:15, fixer, the answers:
  - **P1-14:** H-3 wins, on the hub: who has just claimed the table is its holder, R23 / T6 does not refuse it (02a v1.1.37 X-5b). Look at Move and Split for the same.
  - **P1-19 (1):** a signed-in person first (03a v1.2.26 X-7a, 02q H-4, both changed now). **(2):** after that fix let QA look once more, with the time of the hub's inbox row beside it. Seen again: find the cause. Not seen again: close it.
  - **P1-18:** money, so fix it on this branch, a commit of its own, by 12 DR-3: the sum read out before Send is the cash due with tax, the same number as on the board after it.
  - **P1-15, P1-11, P1-12, P1-16:** Later, not 02q's. The rule from now on: a fault of `main` is fixed here only when money is wrong.
- Same time, QA (fixer: refresh QA's folder and post this in the kit): your prompt has a new part, HOW FAR. Finish 02q's scenarios first; old faults get one entry and no digging.
- 29 Dec 2026, 05:30, fixer:
  - **P1-24:** Later. No money is wrong, and the way out exists (do not split off a paid round). It goes into the batch of old faults that the lead starts when Phase 1 is clean, right after P1-15.
  - **P1-23:** written as 05 v1.0.105 row PC-4. P1-14, P1-18: as you built them.
  - The lead builds Phase 2 on `qr/02q-phase-2`; you go on here. Do not merge the two.
- 29 Dec 2026, 05:15, fixer, the answers:
  - **P1-34:** yes, he may. 02a v1.1.37 X-5b says it now: who holds a joined party may split off any table that is in it. On the hub, test first.
  - **P1-32, the hub:** it must refuse too, or a late approval takes the money out twice in the books. Written as 05 v1.0.105 row PC-5, with an existing code. One commit of its own. If the late approval cannot refuse that way in the code, write it here and stop.
  - **P1-19, part 2:** your reading is enough. Later, with P1-26: the same rule in `StaffApp.tsx`, so one fix for both.
  - **P1-38:** second in the batch of old faults, right after P1-15.
- 29 Dec 2026, 07:00, fixer:
  - **Phase 2 is yours to put in the kit:** your prompt file, step 1. The guest's code is `apps/hub/src/guest` and `apps/client/src/features/guest`; its tests show how it is meant.
  - **P1-32, changed by the lead:** PC-5 went too far. A give-back typed by mistake can still be removed with the manager's yes (DG-5); only the `in` is locked while the give-back stands. It was the lead's wording, not your build. For QA in Phase 2, once: give back, try to remove the payment (no), remove the give-back with the manager (yes), then the payment (yes); the drawer at the end is right.
  - **The old faults (Later):** the lead fixes them on `qr/02q-later`, not you. Go on writing new ones down.
  - The lead builds Phase 3 on `qr/02q-phase-3`; do not merge it.
- Same time, QA: a new prompt for Phase 2. Wait for KIT READY of Phase 2.
