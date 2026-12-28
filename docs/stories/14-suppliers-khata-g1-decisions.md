# 14 Suppliers + Khata: decisions and stories (public version)

| | |
|---|---|
| Status | All owner questions answered (2026-12-22, limit rule added 2026-12-26). This is Phase 7 (N-3). No spec yet. |
| Data | **Every name, date and amount below is invented.** The real register stays outside this repo. |
| Builds on | 08 `GoodsReceived` and the Phase 5 bill (total, late amount); 05 petty cash (`PettyCashOut`, `petty_cash_limit_minor`, the approval above it) and day close; 01b permissions; 07 owner view |
| Not in this phase | Bill photos, purchase orders (Phase 8, `08f-purchase-orders.md`), daily wages, store and kitchen split, supplier comparison, bank reconciliation, accounting words |

## 1. Why

Unpaid bills live on one handwritten page. Nobody can answer "how much do we owe this supplier?" without reading every page.

Invented page used in the stories (limit for a counter payment: Rs 10,000):

| Bill | Date | Amount |
|---|---|---|
| Flour | 15/12 | 300,000 |
| Charcoal | 16/12 | 20,000 |
| Gas | 19/12 | 80,000 |
| Charcoal | 20/12 | 22,000 |
| Chickpeas | 20/12 | 18,000 |
| Rice | 20/12 | 25,000 |
| **Total** | | **465,000** |

## 2. Ownership

| Piece | Owner | Note |
|---|---|---|
| Supplier list: name, phone, cadence, late-after days, active | 14 | owner app; snapshot to the hub |
| Bill, payment, balance, late flag | 14 | new hub stream and projection |
| Receive with stock lines | 08 | gains an optional supplier and bill; the free text stays for old rows |
| Paying from the counter | 05, reused | writes `PettyCashOut` through 05's command, so the drawer, the approval and the Z stay 05's |
| Rights | 01b | the right comes from the screen a person has, not from a role name |
| Total owed on the owner's phone | 07, later | reads 14's projection |

## 3. Decisions

| # | Topic | Decision | Notes |
|---|---|---|---|
| G1-K1 | Counter payment limit | The owner sets it; reuse `petty_cash_limit_minor`. Above it the payment goes to approval. **Added 2026-12-26: the limit counts per supplier, over the whole day.** | Limit 10,000: 6,000 paid to a supplier at noon, 5,000 more at night is 11,000, so the second one asks. |
| G1-K2 | Late bill | Per supplier: `late_after_days`. Presets: daily 2, weekly 7, monthly 30. | Flour (monthly): the 15/12 bill is late from 14/01. Charcoal (weekly): the 16/12 bill is late from 23/12. Late is red in the list; no alert in v1. |
| G1-K3 | Daily wages | Fixed rate per person; a manager may change it for a day, with a reason. | Recorded only; not built here. |
| G1-K4 | Bill photo | Not in this phase. | No field, no upload, no storage. Do not reserve a field. |
| G1-K5 | Supplier list scope | Per branch. | One supplier may serve two branches at different rates. |
| G1-K6 | The owner paid himself | May be recorded on the owner's word, with a note; audited. | Source `owner`; the drawer does not change. |
| G1-K7 | Which bill a payment pays | Oldest first by itself; the payer may pick a bill instead. | Part payment allowed. |
| G1-K8 | Amount not known at receiving | Bill "amount to follow", yellow until filled; stock counts at once. | Not late until filled. Phase 5 already has the late amount: the khata uses that same amount, never a second one (T3-11). |
| T3-12 | One bill for many items | The bill total goes to the khata. A difference is never shared out by itself. | From Phase 5. |

## 4. Proposed shape (not binding)

- **Bill** = what we owe. Either a receive with a supplier and an amount makes it, or it is typed by hand when there are no stock lines (gas, charcoal, a repair).
- **Payment** = what we paid, with a source: `counter` (05 petty cash out), `owner` (drawer unchanged), `bank` (reference required). It pays one bill, part of one, or oldest first.
- **Balance** = bills − payments.
- Receiving ends with "Paid now from counter / Owner paid / Pay later". Preset: pay later for weekly and monthly suppliers, from the counter for daily ones.
- Opening balance: one dated "brought forward" bill per supplier.

## 5. Stories

| # | Story | Done when |
|---|---|---|
| K-1 | As the owner, I add suppliers with a phone, a cadence and late-after days. | "Supplier A, daily, 2 days"; "Flour supplier, monthly, 30 days". |
| K-2 | As the owner, I bring forward what we already owe, once per supplier. | Flour: 300,000 dated 15/12, balance 300,000. |
| K-3 | As the store keeper, I pick the supplier when I receive and choose how it is paid. | Vegetables Rs 9,500, "Paid now from counter": stock up, bill 9,500, payment 9,500, balance 0, expected drawer cash −9,500. |
| K-4 | The same, above the limit. | Chicken 40 kg Rs 22,000 from the counter: the bill is saved and the payment waits. Approved: petty cash out, paid. Declined: the bill stays unpaid. |
| K-5 | As the manager, I record a bill without stock lines. | Gas 19/12 Rs 80,000: balance 80,000. |
| K-6 | As the manager, I see whom we owe, oldest first, late ones red. | On 24/12: Flour 300,000, Charcoal 42,000 (2 bills, the 20,000 one late), Gas 80,000, Chickpeas 18,000, Rice 25,000. Total 465,000. |
| K-7 | As the cashier, I pay an old bill from the counter. | Mutton 19/12 Rs 9,000, paid 21/12: drawer −9,000, balance 0. |
| K-8 | As the owner, I have it recorded that I paid a supplier myself. | Flour, owner paid 100,000: balance 200,000, drawer unchanged, shown as "Owner". |
| K-9 | Part payment. | Gas 80,000, paid 50,000: balance 30,000, "part paid". |
| K-10 | Undo a wrong payment or bill with a reason; nothing is deleted. | 8,900 typed instead of 9,000: undo "typo", enter 9,000; both in the history. |
| K-11 | As the owner, I see one supplier's history. | Bills and payments by date, with a running balance. |
| K-12 | The totals reach the day. | Day close: "Paid to suppliers today: counter X, owner Y" and "Total owed: Z". |
| K-13 | Goods arrive, the amount comes later. | Rice 100 kg on 20/12, "amount to follow": stock +100 kg, yellow. Rs 25,000 filled on 21/12: balance 25,000. |

## 6. For Phase 8, not to be built now

Read R11 to R16 and R20 to R24 in `08f-purchase-orders.md`. Goods paid from petty cash never become a debt (R21), and one amount never counts twice, also when a petty cash entry is joined to its goods a day later (R22). This phase must not make that impossible.

## 7. Next

Attack these stories first, in a fresh session. Then the spec, pictures for the owner's OK, the plan and the build. Bring the owner only new business questions, with a rupee example.
