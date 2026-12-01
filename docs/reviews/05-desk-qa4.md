# 05 Cash desk — QA round 4 (hostile Chrome QA, rush scenario, DR-0001)

Tested build: module-02b-tk @ 05c2f785 (05 v1.0.51). Kit: lane-05/qa-local-setup @ aa5b1be2.
Fix lane: lane-05/desk-qa4-fix · spec 05 v1.0.52.

## Lead triage (binding for the fix lane)

| Finding | Ruling |
|---|---|
| R4-1 | BLOCKER. S2 hold must be visible on every other device live (hub pushes hold start / take-over / end), not only enforced at Paid. Starting payment on a bill held elsewhere is refused (409 BILL_HELD_ELSEWHERE) — only "I'll take it" moves the hold. The losing counter freezes live; on expiry no counter is left on a ready-to-pay screen. |
| R4-2 | BLOCKER. A cash drop can never exceed the drawer's expected cash: refused at the hub (not just the UI). Approval card shows "Cash to safe", amount, drawer expected. |
| R4-3 | MAJOR. S3 — the holder removes its own part payment on an open bill; hub must accept it; right error copy. |
| R4-4 | MAJOR. S6 — held rounds count as unsent items: Paid includes and fires them ("PAID"); a held round can't be resumed onto a paid bill / create a second open bill; day close lists a bill once. |
| R4-5 | MAJOR. Footers = sum of lines, per-method tax on each paid part, method labels from the actual methods. One footer helper used by the open, paid, return and receipt views. |
| R4-6, R4-14 | MAJOR. Always show the full method name ("Card · HBL"); no method pre-selected from the last bill. |
| R4-7, R4-8, R4-9, R4-21, R4-22, R4-23 | Copy fixes to match S5 / the real flow. Order takers are not in the hand-over list. |
| R4-11, F5, R3-16 | QE-1 again: count = open requests only; nothing floats over the pay panel on desk or phone (incl. "Running late" and toasts). |
| R4-12 | Remove every "card machine" string (S1). Banned-words test must include "machine". |
| R4-13 | DUPLICATE #n counts reprints only. |
| Rest (R4-10, 15–20, 24–26, F12/F48, F14, F23, F24, F52, R2-15, R2-27, R3-10, R3-17, R3-29, R3-30) | Fix; each gets a pinning test replaying QA's steps. |

---

# QA Round 4 report: Desi Restaurant POS (rush scenario, day closed as DR-0001)

**Verdict: Not ready for a real counter.** Two counters can take money on the same bill, and a manager approved a cash drop bigger than the drawer without any warning.

**Top 3 risks**
1. **The bill hold (rule S2) is not enforced.** Two cashiers can both collect cash for one bill. The server does refuse the second Paid, so the amount isn't recorded twice. But by then two customers' worth of cash may already be in hand.
2. **A cash drop larger than the drawer was accepted.** It then shows up as a "+Rs 48,865 extra" on the day report.
3. **Bill footers on part-paid, mixed or returned bills don't add up to the total shown.** The cashier also can't remove their own part payment.

**What held up:**
- Every amount I checked by hand matched the sheet, including discount, service charge and returns.
- The server blocked a second Paid on the same bill.
- Cutting Counter 2 offline was handled cleanly.
- Duplicate wallet references were refused, including with dashes, spaces or lowercase.
- Splits added up exactly.
- Returns were given back in cash.
- The per-card-method day close matched (HBL Rs 9,015, Meezan Rs 10,336).

**Not checked:** I didn't save screenshots or GIFs as files during the run; I worked from live screenshots. The slips were never dumped, so receipt and printed totals weren't compared with the screens.

## 1. Re-test table (items I actually ran)

| ID | Result | Note |
|---|---|---|
| F1, R3-6 | **REGRESSION** | Card → method → code → Paid works. But "card machine" still appears on the Card tile, in the take-over dialog ("If they already charged a card on the machine") and in the "void it on the machine" toast. |
| F2, F7 | PASS | T9 739, T2 4,002, LEB 1,136 card; the list row shows the card price. |
| F3 | PASS | Typed 6,330 for 633 → "Is that right?"; Enter chose "No, fix the amount". |
| F4, R2-33 | PASS | No round-the-change tip. |
| F5 | **REGRESSION** | A floating "Waiting: 2 running late · Open inbox" card covered Card and QR right after sign-in. The "A manager approves…" toast covers the method buttons. |
| F8 | PASS | Token 9: gave 1,000 → change 50. Token 7 (service charge removed): Rs 1,462, gave 2,000 → change 538. |
| F9, R2-18 | PASS | Each counter names its own drawer; "Zain's shift is open on this drawer". |
| F10, R3-9 | PASS | Card total covers card methods only; wallets have their own line; unverified ones are marked. |
| F12, F48 | **REGRESSION** | After Not received, the phone showed 3 to verify (Rs 4,440). The desk rail kept showing 4 (Rs 5,520) until I reloaded it. |
| F13, R2-1, R2-12, R3-1, R3-5 | **REGRESSION** | See R4-1. |
| F14, R3-13 | **REGRESSION** | The list header says "PAID TODAY 18" while the tab says "Paid · my shift 17". |
| F15, R3-27 | PASS | Service charge can only be removed through a manager request. |
| F20 | PASS | Rs 500 = 4.7%; Family 2 then Rs 12,302 cash / 11,135 card. |
| F21 | PASS | The desk keeps T12's waiting void in the total (Rs 3,240). |
| F22, R3-22 | PASS | "The bill changed: Rs 12,911 → Rs 12,302", and amounts refreshed. |
| F23 | Partial | The service-charge request shows "— · Remove service charge"; the bill name is missing. |
| F24 | **REGRESSION** | "Running late" cards don't name the table. |
| F25, R3-35 | PASS | Imran can answer; still signed in after a reload. |
| F26, R2-5 | PASS | tx-10007 and "tx 30009" were refused; the same reference on JazzCash was accepted. |
| F27, R2-14 | PASS, but wrong copy | The bill stays paid and Sana's shift shows −Rs 1,080. The dialog still says "the bill goes back to To pay" (R4-7). |
| F28, F29, F40, F42, F44, F46, F51, F53 | PASS | — |
| F43, R2-37 | **REGRESSION** | See R4-5. |
| F52 | **REGRESSION** | T4 + T5's three invoices (QAS000019–21) show as one cut-off "QAS000…" row. |
| R2-2, R2-7, R3-37 | PASS | Returns: T2 (card) Rs 165 cash; Family 2 (mixed) Rs 5,038 cash. One amount everywhere. |
| R2-3 | Partial | The hold ends on reload and after 60 s. After it ends, both counters show a ready-to-pay cash screen (R4-1). |
| R2-15 | Partial | Correct on an open bill. The paid view labels card tax "QR / wallet 5%" and shows "Total in cash" on a mixed bill. |
| R2-19, R2-21, R2-26, R2-28, R2-31, R2-32 | PASS | — |
| R2-27 | Partial | T12 is correct. But Family 2 showed "Print the new check bill" without ever having a check bill printed. |
| R2-34 | **REGRESSION** | See R4-4. |
| R2-36 | **REGRESSION** | See R4-13. |
| R3-2 | **REGRESSION** | See R4-3. |
| R3-3 | Partial | 982 + 982 + 984 = 2,948 exactly; Enter doesn't confirm the split. |
| R3-4 | PASS, but misleading copy | The second Rs 5,000 petty did go to a manager, even though the dialog said "recorded at once". |
| R3-10 | Partial | Save works, a match turns green, "Short Rs 15" asks for a note. A value saved with Tab was gone after I left the page. |
| R3-11, R3-24, R3-25 | PASS | DR-0001 "Day report no. 1", whole rupees, "Closed by Imran". |
| R3-16, R3-31 | **REGRESSION** | On the phone, a floating card covers the "For your information" list, and the cashier "No shift open — Open my shift" banner shows. |
| R3-17 | **REGRESSION** | Searching "token 7" or "token 9" finds 0 results; "9" works. |
| R3-23 | PASS | — |
| R3-29 | **REGRESSION** | The phone shows "#7" instead of "Token 7". |
| R3-30 | Flaky | Esc failed to stop the auto-open once in three tries (T11 opened anyway). The countdown also gets stuck on "opens in 0 s". |

**Not run:** F6, F11, F16–19, F30–32, F35–38, F41, F45 (Urdu), F47, F49–50, R2-4, R2-6, R2-8–11, R2-13, R2-16–17, R2-20, R2-22–25, R2-29, R2-35, R2-38, R3-7, R3-12, R3-14–15, R3-18–21, R3-26, R3-28, R3-32–34, R3-36.

## 2. New findings

All whole-rupee amounts were checked by hand.

**BLOCKER**

- **R4-1 · Counter 1 / Counter 2 · the bill hold doesn't work.** Seen 4 times (T7, T2, Token 9, Family 2).
  - Counter 1 taps Cash on a bill. The server accepts it, but Counter 2 opens the same bill with the full payment screen and nothing frozen.
  - Counter 2 can then tap Cash and silently take the hold, with no "I'll take it" step.
  - After a take-over, the losing counter unfreezes and keeps its ready-to-pay cash screen.
  - When a hold expires after 60 s, both counters are left showing ready-to-pay screens.
  - The only safety net is at Paid: the second counter gets "Sana paid this at…" only after its cashier may already have taken cash.
- **R4-2 · Cash to safe · a drop bigger than the drawer is accepted.**
  - The drawer should have held about Rs 20,550. A Rs 50,000 drop went through with no warning.
  - Imran's phone showed it as "Petty cash · Rs 50,000" with no drawer balance, so he approved it.
  - The shift then expected "−Rs 28,365", and DR-0001 shows a cash difference of +Rs 48,865.
  - Effect: a cashier and manager together can hide money, or a typo can wreck the day's cash figures.

**MAJOR**

- **R4-3 · You can't remove your own part payment (rule S3).** Seen 3 times. On Family 2's Rs 5,000 cash part, Remove fails every time (the server rejects it).
  - The first time it shows "Not paid — nothing was taken. Check the fields", which is the wrong message.
  - After that it fails silently.
- **R4-4 · A held tablet round is lost at Paid (rule S6).**
  - Owais held Round 2 on T14 (Paye, Rs 650). That round never appeared on the bill.
  - Counter 2 took Rs 2,777 for T14, with no question and no kitchen send.
  - Resuming the held round afterwards created a new open T14 bill for Rs 792 after the customer had already paid.
  - Day close then listed T14 twice.
- **R4-5 · Bill footers don't add up.**
  - Family 2 after payment: the lines add to Rs 6,135, but the footer shows Rs 6,609. Card tax is computed on the whole bill.
  - Family 2's paid view: "Sales tax · QR / wallet 5%" (it was card) and "Total in cash Rs 11,609" on a mixed bill.
  - T11: "Total in cash 1,535" on lines that add to 2,168.
  - T2 after the return: the footer says 3,837, but the lines still add to 4,002 and the returned row still shows Rs 450.
- **R4-6 · Card · HBL shows only as "Card".** This applies on the Paid list, the done screen ("Card · code QA1234") and the receipt panel. Meezan is named correctly, so the cashier can't check which bank was recorded.
- **R4-7 · The Not-received dialog misleads.** It says "The payment comes off the bill and the bill goes back to To pay". That contradicts rule S5 and what actually happens.
- **R4-8 · Cash-to-safe requests are labelled "Petty cash" on the manager's phone,** and the approval card doesn't show counted vs expected.

**MINOR**

- **R4-9** Shift close says "Cash difference · Extra" but asks "Why is cash short?"
- **R4-10** Search for "token N" returns nothing (R3-17).
- **R4-11** The requests strip count is meaningless. It climbed from 16 to 21 when only 0–2 requests were real, and it goes up with every approval. Floating cards and toasts still cover the payment buttons.
- **R4-12** "Card machine" wording is still in several places (R4 F1).
- **R4-13** The receipt's "DUPLICATE #" goes to #2 after recording a give-back, without any reprint (T2, Family 2).
- **R4-14** The last card method used stays selected (Meezan stuck after T9), which makes it easy to record the wrong bank.
- **R4-15** "Print the new check bill" shows on Family 2, whose check bill was never printed.
- **R4-16** Esc on the done screen doesn't always stop the auto-open; the countdown sticks at "0 s".
- **R4-17** Paid list:
  - the header count differs from the tab count;
  - the split invoices are merged into one row;
  - Token 4 (not received) isn't marked;
  - part-paid T11 is labelled "Reopened" although it was never reopened.
- **R4-18** The rail's "to verify" figure goes stale (F48).
- **R4-19** Phone:
  - the cashier shift banner shows on the manager's phone;
  - floating cards cover the FYI list;
  - "Running late" cards have no table;
  - tokens show as "#7";
  - the "Void request" row has no table.
- **R4-20** Enter doesn't confirm a split.
- **R4-21** Petty cash:
  - the second Rs 5,000 entry says "recorded at once" but actually goes to a manager;
  - for Rs 5,001 the button says "Take out · open drawer" even though it needs a manager.
- **R4-22** The return dialog on a card bill says "Paid by cash".
- **R4-23** Hand-over:
  - the page says "shift stays open", but the confirm says you can't take money until a new shift opens;
  - order takers (Bilal, Owais) appear in the next-cashier list.
- **R4-24** A hold from an offline counter shows as "Counter 2 (Ali) is taking payment" with no sign that Counter 2 is offline.
- **R4-25** Day close:
  - "Orders not paid" shows orange (as if it doesn't block) until you try to close, then turns red;
  - T14 is listed twice;
  - a card total saved with Tab is lost when you leave the page.

**NIT**

- **R4-26** Small leftovers:
  - Stale red banners linger: the "Sana paid…" banner on Counter 2 stayed for minutes, and a duplicate-reference error stayed after switching wallet.
  - The customer display splits "2× Naan" into two rows.
  - The wallet reference box can't be selected or cleared.
  - To verify lists T4 + T5 as "T4".
  - The phone count shows "20500" with no separator.
  - The tablet floor shows the "T4 + T5" tile twice.
  - The held-order card text is squeezed into a narrow column.

## 3. Counts, MUST RUN results, and what I couldn't run

**Counts:** BLOCKER 2 · MAJOR 6 · MINOR 17 · NIT 1 (several small items grouped).

**MUST RUN**

| Check | Result |
|---|---|
| Split 3 ways, paid 3 ways (T4 + T5: cash / HBL / JazzCash) | Done; sums exact; Enter doesn't confirm |
| Remove own part payment | **FAIL** (R4-3) |
| Remove someone else's part payment | PASS: "Ask a manager to change it" |
| Petty at / over / under the limit, two Rs 5,000 entries | Works; copy is misleading (R4-21) |
| Cash drop | **FAIL**, over-drawer drop accepted (R4-2). I didn't run the lowlimit scenario because it would have reset the data. |
| Blind close + handover | Done, including "Count again" |
| Close the day | Done (DR-0001: Rs 58,098 sales / 28,332 cash / 19,351 card) |
| Close the tab mid-payment | PASS; the hold is released |
| Waiter adds an item while the cashier pays | **FAIL** (R4-4) |
| Offline: cut and restore Counter 2's network | PASS |
| Scanner junk, POSB codes | Not run |
| Reopen → change → close | Not run |

**Couldn't run:**
- **Hub stop/start (Part 5) and the slip dump:** you skipped both, so slips, the printed "PAID" kitchen ticket, the PRA line and the printed day report are all unverified.
- **Never done:** Urdu screens and measuring sizes (≥14 px text, ≥56 px buttons).
- **Only partly checked:** whether the customer display follows the counter that holds the bill.
- **Not run:** the remaining Round 1–3 items listed after the re-test table.

If you want to hand this to the developer, I can turn it into a shareable doc.