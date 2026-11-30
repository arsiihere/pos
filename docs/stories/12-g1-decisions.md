# 12 Delivery — G1 decisions (owner, 2026-12-01)

| | |
|---|---|
| Status | **G1 answered (owner, 2026-12-01 00:09–00:30 PKT), product-level: a POS for any restaurant, not Arif Chatkhara-specific.** Supersedes the Recs of `12-delivery-g0.md` §6 where they differ. Next: `12_Delivery_Spec_v0.1.md` + the Customers module spec. |
| Base | `origin/module-02b-tk` @ `2eb9e677` |

## Decisions

| # | Topic | Decision | Notes for the spec |
|---|---|---|---|
| G1-1 | Delivery models | **Own riders only** in the first version. Aggregator orders in (Foodpanda / Careem / Talabat), partner fleets out (pandago / Yango / inDrive) and customer self-ordering are later. | Data must not block them later (an area can later say `served_by: partner`). |
| G1-2 | Address + pricing basis | **Owner-defined delivery areas + free text.** Staff pick an area, type the address and a landmark. No maps, works offline. | Area: name, travel minutes, optional min order, active. Map pin / km pricing later. |
| G1-3 | Payment ways | **All four:** cash on delivery, prepaid before dispatch (wallet / bank / QR / counter, reference recorded), **card on delivery** (rider's card machine, reference), **wallet / QR at the door** (checked later like the desk's "to verify" list). | Card = a payment method, not a machine (lead ruling). Settle shows cash to bring + non-cash refs separately. |
| G1-4 | Who records rider steps | **Rider app required** (rider marks his own steps). | Pilot exception: G1-16. |
| G1-5 | Rider app ↔ hub link | **Offline queue, sync on return.** Rider gets his trip while on restaurant Wi-Fi; Delivered / Came back / payment taps queue on the phone and send when he is back on the Wi-Fi. No cloud needed. Live tracking comes later with the cloud. | Consistent with hub → cloud sync after the pilot (owner 2026-11-23). Queue = the 02b `X-Queued-At` pattern. |
| G1-6 | Rider app form | **A separate rider application** (own APK), not a screen of the staff app. Owner: a delivery screen in the staff app would make it complex for riders. | Own pairing to the hub; rider is staff with a `rider` role. |
| G1-7 | Assignment | **Dispatcher assigns** ready orders to a rider on the POS; they appear in that rider's app. No rider self-pick pool. | |
| G1-8 | Settlement | **Any time, any subset**, at the cash desk: open the rider, see what he should bring (cash) and his card / QR refs, enter "Rider gave", short / extra shown. After each trip or at shift end. | RiderSettle frame (05-desk). 05 command, number from the cash-desk lead. |
| G1-9 | Short | **Always recorded against the rider.** Below the branch threshold: reason only. Above it: a manager approves on their own device, with an option to book it as money the rider owes (staff advance). | Reuses 05 petty-cash advance + 01d R-Q5 (the rider can't approve his own). |
| G1-10 | Came back | **Re-send** (same or another rider) or **cancel** (void approval with food disposition via 04; a prepaid order refunded in cash). Plus **blacklist**: the customer's phone is marked with the date and reason. | |
| G1-11 | Blacklisted phone orders again | **Warn + prepaid only:** a red banner with the history (dates, reasons); the order can go only as prepaid; a manager can override to allow COD. | |
| G1-12 | POS screen | **New "Delivery" screen type** (like Takeaway / Parking): take phone orders, board by state (cooking, ready, out, came back), assign rider + dispatch. Any device can carry it. | 05a screen types. |
| G1-13 | Service charge + tax | **Per-branch config.** Defaults: **no service charge** on delivery; **tax applied** (can be switched off). **Delivery charge from rules**, e.g. "order below Rs X → charge Y, else free", "from area Z → fixed charge". | Delivery charge stays a sticky charge (05 B8 / G1-14). |
| G1-14 | Charge rule inputs (v1) | **Area** and **order amount**. An ordered rule list per branch; the first rule that matches sets the charge. Time / day and customer conditions are later. | Amount = the order's subtotal before the charge (spec to define pre- or post-discount). |
| G1-15 | Promised time | **Kitchen ETA + area travel minutes.** Board shows late orders in red; rider app shows it; promised vs delivered recorded for later numbers. | Engine untouched; `pickup_at_ms` stays the rider pickup floor (D3). |
| G1-16 | Day close | **Block + manager force:** close blocked with a list (orders out, riders with unsettled cash); a manager can force with a reason, and the open items carry to the next day. | `registerDayCloseGuard`. |
| G1-17 | Repeat customers | **Full customer profile:** address book, tags, notes, birthday, order totals, blacklist history. | → G1-18. |
| G1-18 | Where the profile lives | **Its own small "Customers" module**: one shared customer record keyed by the canonical phone (02b `phone_key`), used by delivery, takeaway, parking and later khata / loyalty. Delivery depends on it. | Needs a module number (13 proposed) and its own G0 → spec. |
| G1-19 | Trips | **Several orders per trip**; an optional **change float** recorded at dispatch and expected back at settle. | |
| G1-20 | Pilot scope (28 Feb 2027) | **Spec everything now; pilot a core:** Delivery screen; areas + charge rules; COD + prepaid; dispatcher assigns; multi-order trips + float; settle with short / threshold; came back + blacklist; day-close guard; Customers module core (phone, saved addresses, blacklist). **Right after the pilot:** the rider app (G1-5, G1-6), card and wallet / QR at the door, customer tags / notes / birthday / totals. | Until the rider app ships, the dispatcher records out / delivered / came back on the Delivery screen (the app's taps map to the same commands). |

## Carried from the G0 without an owner answer (spec uses the Rec, owner can change at review)

| G0 Q | Rec kept |
|---|---|
| Q8 rider sign-in in the pilot | none: dispatcher records (G1-20) |
| Q16 delivery menu prices | not in v1 |
| Q17 minimum order per area | optional per area, warn not block |
| Q18 deliver later | yes, same as takeaway pickup later (02b-TK R4) |
| Q15 customer status page / SMS | not in v1 |
| Q19 rider numbers | Z report section |
| Q20 tokens | own `D` sequence per business day |
