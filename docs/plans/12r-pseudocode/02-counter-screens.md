# 12r pseudocode 2: counter and manager screens (step 11)

`apps/client/src/features/staff/orders/delivery/cash`. The hub decides; the screen only stops the cashier before a sure refusal.

## `settle-model.ts` (pure)

```
SettleTaps + ticks:  Record<order_id, { door_payment_id, mode_id, reference, seen_minor, rider_took_cash?: boolean }>
           + later:  Set<order_id>
           + stops:  Record<order_id, 'delivered' | 'came_back'>        // OUT ones, RC-5
           + extra_for: { order_id, amount_minor }[] | 'unknown'
           + no_cash: boolean                                           // GAP P-13

settleCount(r, taps, given):
  in   = deliveries not later and not 'came_back'
  cash = Σ over `in`, unpaid and not ticked, of (cash_due − min(cash_due, free extra))
  should = cash + Σ floats
  verdict as today;  given = 0 and should > 0 → 'left', unless taps.no_cash → 'short'

settleReady → first that applies:
  bags          a came_back order with bag 'waiting'                    → BagSheet (#18), one per order
  stops         an OUT order without an answer                          → "Delivered or Came back?"
  doors         an open door payment on an order in `in`, neither ticked nor passed over knowingly
  took_cash     a tick on an EARLIER trip's payment without rider_took_cash = false     // GAP P-11: "Did Bilal take cash for D12?"
  door_reference, door_low (seen < due), nothing (all later and no float)
  count, short_reason, short_note                                       as today
  extra         verdict extra and extra_for undefined                   → "Which order is this Rs 1,740 for?"
  ok
```

*GAP P-13: today "0 counted" is always "not counted yet". A rider who has no cash at all could never be settled. A button "He has no cash" sets* `no_cash`.

## Order of calls when she presses Settle

```
1 per 'came_back' stop: #4 from the desk;  per 'later' stop still OUT: #3 from the desk
2 #8 { order_ids: in, door_payments_seen: every id shown, door_paid: ticks, extra_for }
3 409 'door_payment_changed' or 'bag_not_checked' → read Q2 again, keep what she typed, show what is new
4 pending (short) → as today
```

If step 1 worked and step 2 failed, a second press starts with a fresh Q2, so nothing is marked twice (#3 / #4 answer "same").

## A door payment row in RiderSettle

```
"JazzCash Rs 1,580 · number 1234 · See picture · Owais said: JazzCash"
[Checked]  → sheet: number (prefilled), "How much did you see?" (prefilled), method;   seen < price → "Rs 10 too little: take cash or check later"
[Not there] → cash due       [Check later] → leaves the settle
```

Money sent but too little is still money: the row stays in **Door payments** and is given back from there (row 6).

## Other places

| Screen | Calls |
|---|---|
| Came back sheet, order drawer: "It was delivered after all" | #3 `after_came_back` |
| Rider cash → Door payments: open rows first ("not checked yet" until seen), "Return a payment nobody recorded" | `door-payments`, #17 |
| Return: number, seen amount → "Ask a manager" → pending → slip prints on the asking desk | #17, `PrintDoorReturnSlip` |
| Manager's card: number, amount, picture, rider's tap; "Whose was the Rs 1,740 cash?" with **both** results in rupees before he picks | `AnswerRequest { decision_values: { cash_whose } }` |
| To verify: Received · **Received under another number** (GAP P-12: number + amount, or pick this order's other payment) · Not received → Cashier / Rider / Restaurant | `VerifyPayment` |
| Rider cash: money owed back to him (lifted charge, extra) | #17 by `receivable_id` / extra |

**Tests first:** the model's table above, one case per line; then `12-` e2e.
