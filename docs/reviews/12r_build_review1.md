# 12r build, hostile review 1

2026-12-30. Reviewed: `git diff origin/main...lane-05/rider-app` at `470ffd483`, against spec 12r v0.10. Reviewer had not seen the code before.
Experiments ran in `/home/claude/wt/review1`. The upgrade test used a database made by `origin/main`'s own code.

**Result: 0 BLOCKER, 2 MAJOR, 3 MINOR.** An upgraded branch kept every row of its delivery history, and its open work could be finished.

## Findings

### M-1 (MAJOR, money): cash that already went back to the rider can leave the drawer a second time

**Story.** Omar pays D12 by JazzCash (Rs 1,675). The cashier does not find it, so Owais hands in Rs 1,840 cash. Later the payment proves real. The manager approves the return and Owais gets his Rs 1,840: the drawer is right, at 0. The bill still says "paid in cash". The manager corrects it with the reason the system itself offers, "wrong payment mode": reopen, take the cash payment off. The books send **another Rs 1,840** out of the drawer. That cash is no longer there, or a cashier can pocket it and still count exactly. The JazzCash cannot be booked instead: its number is refused, because it counts as returned. The bill stays open. (Shown on the hub's commands; I did not click it through on the screen.)

**Where.** `apps/hub/src/billing/commands/payments.ts:478` (`RemovePayment`) and its approved apply (`:561`). Neither looks at `delivery_settled_orders.cash_back_at`. Only the next return looks at it (`apps/hub/src/delivery/door-return.ts`, `cash_back_done`).

**Proof** (with `test/delivery/door-fixtures.ts`; fails with `expected -184000 to be +0`):

```ts
const b = await d.out(); const id = ulid();
const [jc, cash] = [d.price(b.order_id, JC), d.price(b.order_id, 'cash')];
ok(await d.tap(b, { id })); ok(await d.done(b, d.phone()));
ok(await d.settle([b.order_id], cash, { door_payments_seen: [id] }));
await d.giveBack({ door_payment_id: id }, { reference: 'REAL1', seen_minor: jc });
expect(d.expected()).toBe(0);                                   // passes
const p = d.db().prepare('SELECT payment_id, bill_id FROM bill_payments WHERE removed_at IS NULL').get() as any;
ok(await d.h.call(d.h.who(MANAGER), 'ReopenBill', { bill_id: p.bill_id, reason_code: 'wrong_payment_mode' }));
const rm = await d.h.call(d.counter(), 'RemovePayment', { payment_id: p.payment_id, reason_code: 'wrong_mode' });
const alert_id = (rm.result as any)?.pending?.alert_id; if (alert_id) await d.answer(alert_id);
expect(d.expected()).toBe(0);                                   // is -184000
```

A following `AddPayment` by JazzCash with `REAL1` answers `409 PAYMENT_REFERENCE_DUPLICATE { identifier: 'DELIVERY D1' }`.

**Smallest fix.** Refuse `RemovePayment`, at the ask and at the approval, when the payment's settled order has `cash_back_at` set. This needs a line in spec §3.7a first ("the invoice stays as issued" already points that way). `close-door-payment.int.test.ts:372` takes such a payment off today and must change with it.

### M-2 (MAJOR, phone): a picture that gets no answer stops new trips from reaching the phone

**Story.** Owais comes back with a picture of a payment. The staff Wi-Fi is weak at the counter: small calls pass, a 400 KB picture does not get through in 30 s. The dispatcher sends him out again. His phone tries the picture, gets no answer, and ends the round **before** it asks for trips. Every round does the same. No "Trip saved", no address, until the picture goes through. PH-2 says a failed picture never blocks #16, #3 or the settle, and the code's own comment says nothing waits for a picture.

**Where.** `apps/rider/android/app/src/main/java/pos/rider/RiderLoop.kt:183` (the order taps, pictures, trips) and `sendPhotos`: the 60 s pause is set only when there **is** an answer (`a.status != null`). No answer returns `Step.Stop`. The existing test `aPictureThatFailsHoldsNothingUp` checks the trips only for a 503.

**Proof.** The real `RiderLoop`, `Taps` and `Photos` compiled with `/opt/kotlin`, with a scripted hub that answers everything but `/photo` (there: 30 s, then `HubAnswer.none`). One tapped payment with a picture, then a new trip T2 on the hub, then 20 rounds:

```
20 rounds, 800 s: my-trips asked 0 times, picture tried 20; trips on the phone: [T1]
```

The same as a test for `RiderLoopTest` (written from the run above, not run under JUnit):

```kotlin
onRoad(wallet); paid()
hub.onPhoto = { HubAnswer.none(0, 0) }
loop.tick()
assertTrue(hub.paths().contains("/queries/my-trips"))   // fails
```

**Smallest fix.** Read the trips before the pictures, and set `photoFailed` for "no answer" too.

### m-1 (MINOR, location): the hub stores positions sent for a trip that is long over, and from another rider's phone

**Story.** Owais's trip was settled at 9 pm. A point from 7 am, ten hours later, is stored and would show as his road. Bilal's phone can also send points in Owais's name: the hub compares the trip with the `staff_id` written in the message, not with the people of the phone. The app itself stops in time (GT-1), so this needs a faulty or changed app; the hub has no second check. The code follows §6.9 as written.

**Where.** `apps/hub/src/delivery/track/route.ts:45-82`.

**Proof.** Tracking on, trip delivered and settled, clock + 10 h, then `POST /delivery/track` with one fresh point: `{"result":"stored"}`, 1 row. The same from Bilal's phone with `staff_id: S_OWAIS`: `{"result":"stored"}`.

**Smallest fix.** Drop points later than 4 h after `dispatched_at` (GT-1's own limit), and refuse a chunk whose `staff_id` is not on the phone's list.

### m-2 (MINOR, everyday use, also without any rider phone): a wallet number typed at the settle is now refused for 30 days, not one

**Story.** A cashier who types only the last 4 digits gets "already used" when another customer's number ended in the same 4 digits up to 30 days ago, at the counter or at a door. The payment is real. Her ways out are a longer number, "Check later" (which stops the day close) or booking it as the rider's cash. A wallet has no number pattern by default, so 4 digits are accepted. With 1,800 wallet payments in 30 days, about one in six 4-digit numbers would collide (my estimate, if digits are evenly spread).

**Where.** `apps/hub/src/billing/number-counts.ts` (scope `door`), used at `apps/hub/src/delivery/commands/settle.ts` (ticks). This is DP-10 as written, so it is the owner's choice, not a coding error.

**Proof.** Settle with `4821`; shift dates moved back 20 days; another customer's order with `4821` → `DELIVERY_NOT_SETTLEABLE { blocker: 'door_payment_invalid', reason: 'duplicate_reference' }`.

**Smallest fix.** Tell cashiers before the upgrade to type the whole number, or set a minimum length for the wallet; and name the other order in the refusal, as the counter does.

### m-3 (MINOR, everyday use without a rider phone): every normal Delivered now writes an Activity log row

**Story.** A restaurant without phones marks 200 deliveries a day at the desk. Today that writes no row. After the upgrade each one writes "Delivery marked by the desk". The row was meant for the exception, the desk marking instead of the rider; there it becomes the rule and hides the rows a manager looks for.

**Where.** `apps/hub/src/delivery/audit-map.ts:45-49`; `by: 'desk'` is set in `commands/mark.ts`. It follows RC-6.

**Proof.** No phone paired, two orders marked Delivered at the desk: `delivery_marked_by_desk` × 2.

**Smallest fix.** Write the row only when the trip's rider has a rider phone. Needs a word in RC-6.

## A restaurant with no rider phone: what changes on upgrade day

All of these come from the spec. Staff should be told.

- At the settle, every order still Out must be answered "Delivered or Came back?" first: one more tap per order.
- If the rider hands in too much and has a came-back order, the cashier must say which order the extra is for ("I don't know" is allowed).
- Every wallet payment typed at the settle now waits in the manager's To verify list. "Not received" needs a choice: cashier, rider or restaurant.
- m-2 and m-3 above.

What does not change: the desk's Came back needs no bag check, cancelling after it works, and `phone_has_trip` stays false.

## Checked and found sound

**Upgrade (0054 – 0059).** Database from `origin/main` with an exact settle with change money, a wallet at the door, a short owed (partly repaid, partly written off), a short as loss, a came back, a re-send, one delivered, one out, one short still waiting for the manager.
- Every old row of 13 tables is unchanged after the refold. The activity log gains only the 4 `rider_settled` rows.
- The waiting short could be approved and settled. The delivered, out and re-sent orders were settled. The old debt took a repayment. `foreign_key_check` is empty.

**Money.**
- Two counters settling one rider: one wins, the other gets 409. The same `settlement_id` again is refused.
- Two payments of one order asked at two counters: the cash goes back once.
- A return approved after "not received" is refused.
- Extra cash is used once, also when a charge is changed.
- A bill cannot be paid at the desk while the order is delivered and not settled.
- A cashier charge made before her shift closes stays on that shift's count.
- An order settled in cash (Rs 1,840) and fully refunded, whose wallet payment then proves real (Rs 1,675): the rider gets his cash back once. The restaurant is Rs 165 short, the cash and wallet price difference it accepted in 12-Q61.

**Permissions and privacy.**
- I called every registered route with a rider's token. Only sign-in, sign-out, app update, track and picture upload got past the device guard, plus the public pages that need no device.
- A rider cannot mark, bring back, pay or add a picture to another rider's order, and cannot read a picture, not even his own.
- `my-trips` carries no payment number and no customer details once an order is delivered.
- The number and the address are not in the hub's log, and the number is in no event or stored answer. Coordinates are in no log and no event.
- The relay code runs five fixed calls through the same guards, from an address that is never loopback. The cloud keeps sealed messages in memory only. Read, not attacked by me.

**Taps on the phone (read, and compared with the hub's replay rule).** A tap and its trip change are one transaction before "Saved". Both commands of a payment keep their ids over a restart, a new sign-in and either path. Undo and sending exclude each other by the running clock. A reboot ends the undo wait. Another rider's sign-in keeps the first one's taps and wipes his customers. I found no lost or doubled tap.

**Location and relay off by default.** Tracking off: the upload is refused, no row is stored, and the phone is told `tracking: false`. The cloud sends the new settings only when they are switched on. With the relay off the hub's worker asks nothing (read).

## Not checked

- Anything on a real phone: Android's battery rules, camera, location service, install prompt, weak Wi-Fi itself.
- The screens in a browser. I read the settle screen's code; I did not click through it.
- `SqliteStore` on a real Android database.
- How long the first start takes on a branch with a year of events (delivery and activity log are folded again from the first event).
- A new hub against an older cloud: whether the cloud accepts the new report lines. Deploy the cloud first.
- The full test suite, `test:perf`, printers.
