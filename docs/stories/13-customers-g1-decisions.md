# 13 Customers — G0 summary + G1 decisions (owner, 2026-12-01)

| | |
|---|---|
| Status | **G1 answered (owner, 2026-12-01 ~00:25 PKT), product-level: any restaurant.** Split out of delivery by `12-g1-decisions.md` G1-18: one shared customer record used by delivery, takeaway, parking and later khata / loyalty. **12 Delivery depends on it**, so 13 is specced and built first. Next: `13_Customers_Spec_v0.1.md` (backend-spec-writer), then the 12 spec reads 13's exports. |
| Module number | **13 (proposed).** Lead to confirm. |
| Base | `origin/module-02b-tk` @ `2eb9e677`; lane `lane-05/delivery-spec` |
| Builds on | 02b v1.0.37 R1 **`phone_key`** (canonical phone, computed in the `orders` fold) and §6.18b **`customer-orders`** (repeat by phone); 02b-TK **`view-customer-contact`** permission and the masked display (R3 `hideName`); 00 HPA v1.13 `phone` log redaction. |

## Ownership

| Piece | Owner | Note |
|---|---|---|
| Customer record, phones, addresses, tags, notes, birthday, blacklist, totals | **13** | new hub stream + projection; cloud copy later (06) |
| Tag list (name, colour) | **01a** (owner setup, snapshot) | 13 defines the shape |
| Permissions `edit-customer`, `blacklist-customer` (+ existing `view-customer-contact`) | **01b** | default grants by `default_key` |
| Linking an order to a customer at submit | **02b** bump | takeaway / parking / delivery `SubmitOrder` with a phone → find-or-create (G1-C3) |
| `customer-orders` query | **02b** today → reads 13 | name, last visits from the customer record |
| Delivery addresses, blacklist on came back, "prepaid only" rule | **12** uses 13's exports | 12 writes the blacklist through 13's command |
| Cross-branch merge, cloud list | **06** (sync) | G1-C2, G1-C6 |
| Loyalty, khata, marketing (SMS / WhatsApp), auto tags | later | |

## Decisions

| # | Topic | Decision | Notes for the spec |
|---|---|---|---|
| G1-C1 | Identity | **One record, many phones.** A primary phone plus extra numbers; any of them finds the same record. **Each phone belongs to only one customer.** Matching uses the canonical `phone_key` (02b R1). | Hub-enforced unique `phone_key` → customer. Adding a phone already on another customer is refused (error code in the spec). |
| G1-C2 | Scope | **Brand-wide (tenant), hub copy.** Each hub keeps and edits its own copy offline; the cloud merges once sync exists (after the pilot). In the pilot each branch's list works on its own. | `customer_id` = ULID made on the hub; no cloud dependency in the pilot. |
| G1-C3 | Creation | **Auto on first phone order:** any order (delivery, takeaway, parking) with a phone creates or updates the customer silently; staff can also add / edit by hand. Delivery always has a phone, so every delivery customer exists. | In `SubmitOrder`'s transaction: find by `phone_key` or create; `orders.customer_id`. Name typed on the order fills an empty name only, never overwrites. |
| G1-C4 | Privacy | **Permissions, masked by default.** Without `view-customer-contact`: names, phones, addresses masked (`A•••`, `0300•••••67`). New **`edit-customer`** (change a profile) and **`blacklist-customer`** (manager: add / remove blacklist). Phones never in logs. Order takers and riders see only what the job needs. | Rider app sees the address + phone of his own trip's orders only (12). |
| G1-C5 | Tags | **Owner-defined, manual.** Owner creates the tag list in setup (name + colour); staff with `edit-customer` tag a customer. Tags only show on screens for now; later rules (free delivery for VIP, loyalty) can read them. | Delivery charge rules don't read tags in v1 (12 G1-14). |
| G1-C6 | Duplicates | **Auto-merge on the same phone only; no manual merge.** | Inside one hub G1-C1 makes a second record with the same phone impossible, so in the pilot **no merge ever runs**. The merge happens when the cloud joins two branches' copies (06): same `phone_key` → one record; phones, addresses, tags, history and blacklist union; order links kept; audited. Spec 13 defines the merge rule; 06 runs it. |

## Profile fields (from 12 G1-17)

Name; phones (primary + extras, each with `phone_key`); **addresses** (label Home / Office / other, area, address text, landmark; ≤ 5 kept, most-recent first); tags; notes; birthday (day + month, year optional); **blacklist** entries (date, reason, order, by whom; active / removed); **order totals** (count, amount, last order date) computed from orders, never typed.

## Pilot cut (from 12 G1-20)

**Pilot (28 Feb 2027):** record + phones, auto-create on phone orders, saved addresses, blacklist, masking + permissions. **Right after the pilot:** tags, notes, birthday, totals on screen, the owner's customer list page in the cloud app.

## Open (spec uses the Rec, owner can change at review)

| Q | Rec |
|---|---|
| Edit a customer while offline on two devices at once | last write wins per field, both audited |
| Delete a customer (privacy request) | archive + wipe contact fields, keep order links anonymised |
| Blacklist scope | brand-wide (follows the record) |
| Walk-in dine-in customers | not linked in v1 (no phone asked at the table) |
