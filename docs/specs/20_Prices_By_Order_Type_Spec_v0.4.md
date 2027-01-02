# 20 Prices by order type: module spec

| | |
|---|---|
| Module | 20: Part 1 of "Order changes" |
| Version | **v0.4 READY** (owner, 2027-01-02: pictures and structure OK, rules unchanged, §0 added); two hostile reviews, every finding answered (`docs/reviews/20-22_order_changes_reviews.md`) |
| Tier | T2 |
| Extends | 01a v2.29 (S57 branch price), 01c v1.8 (sizes, extras, deals), 02b v1.0.77 (§3.2 build), 02q v1.2, 12 v1.11 (CH-1) |
| Examples | every item and price is **invented** |

## 0. The principle (owner, 2027-01-02; the same words in 20, 21 and 22)

**Every business decision is a setting with a sensible default.** Levels: restaurant, branch, category, item; **the nearest one wins**. Nobody has to open a setting: the defaults work. **Fixed in code is only the safety of money and data:** nothing lost, nothing doubled, everything in the log, a paid bill never changed silently. Dishes, numbers and examples in this spec are examples, never rules.

In this part: percentages by type and category and fixed prices by thing are the settings (P-3, the nearest wins, never added: who wants 25 types 25). The restaurant level is "Copy to another branch" (P-2), because menu prices themselves are the branch's. The default is: nothing set, the menu price.

## 1. Words

**Menu price**: what the branch charges today: its own price, else the item's (01a S57). **Type**: dine-in, takeaway, delivery, parking. **Type price**: the price of one thing in one type. **Thing**: an item (a size is an item), an extra (option of a choice group), a deal. **Fixed price**: a type price typed by the owner.

Not to be confused with `delivery-prices` in the code: those are supplier rates (08).

## 2. Rules

- **P-1 Off until set.** A branch with nothing set has no new key in its snapshot; every stored byte, price and screen is as today.
- **P-2 Per branch.** Percentages and fixed prices belong to a branch, as its menu price does. One save is one branch. **"Copy to another branch"** opens that branch's page with these percentages and fixed prices filled in, not saved: worked out on **its** menu prices, with a mark on every own price that would be replaced. What only that branch has set stays. The owner sees it, then saves it there. So nothing is overwritten unseen.
- **P-3 Which price wins**, for one thing and one type, the first that exists:
  1. its fixed price;
  2. menu price with its **category's** percentage for that type;
  3. menu price with the **type's** percentage;
  4. the menu price.

  Only one percentage ever counts; they are never added. A category percentage of 0 is a real answer: "this category keeps the menu price".
- **P-4 A fixed price is exactly what the owner typed**, paisa too, and never moves by a percentage, nor by a later change of the menu price. The table shows it with a lock and the menu price beside it.
- **P-5 Percentage.** From −90 to +200, at most one decimal (`percent_bp`, a multiple of 10). All four types can have one, dine-in too.
- **P-6 Rounding, one rule:** to the whole rupee, 50 paisa and more go up, once per thing. The page says it in one sentence. Exact, with `U = 10^exponent` of the restaurant's currency (Rs: 100): `round_half_up(menu_minor × (10 000 + bp) ÷ (10 000 × U)) × U`, integers only. Percentage 0 or none changes nothing, also not a menu price with paisa. A menu price below one whole rupee stays as it is (0 stays 0); the others never fall below one rupee, so a percentage gives nothing away. Currencies with three or four decimals round to the whole unit too; their owners use fixed prices, which are free.
- **P-7 By weight:** the price per kg or litre is rounded; the line is then reckoned as today (S59).
- **P-8 Extras.** An extra belongs to dishes of many categories, so it takes the **type's** percentage, never a category's; or its own fixed price. An extra that is itself an item and has no price of its own, neither its own nor one at the branch, follows that item's type price, category and fixed price included. Free extras stay free.
- **P-9 Deals** have a category: P-3 as an item. The surcharge of a choice inside a deal ("+ Rs 100 for mutton") takes the percentage the deal gets by P-3.2 or P-3.3; with a fixed deal price it stays as it is. The split of a deal's price over its dishes (01c) uses the type prices of the dishes as weights, so the parts always add up to the deal.
- **P-10 Delivery charge** is not a menu price: no percentage touches it. Its rules by amount ("free above Rs 3,000") look at the food total at delivery prices, which is what the customer sees.
- **P-11 When.** A new price counts for orders **sent** after the branch has it. What was sent keeps its price: also a round on hold, a weight entered later, an order changed by a repeat. A cart not sent yet, and a draft, take the new price at once; the cart says "Prices changed" once.
- **P-12 Offline.** A tablet without the hub shows the last prices it had. Its orders get the hub's prices when they arrive. Every send answers with the real sum of the **dishes of this round** (no service charge, tax, discount, delivery charge, nor a dish waiting for its weight); the tablet compares it with the same sum of its cart. When they differ it says: "Prices were changed. This round on G3 is Rs 1,320, not Rs 1,200." The order is never refused for it. One case is as today: a cash delivery whose note ("gives Rs 1,500") no longer covers the new total is refused with that reason (12 DR-3), because the note really is too small.
- **P-13 Table QR** is dine-in: the guest sees dine-in prices everywhere. A change while a guest's cart is open follows 02q (`price_changed`).
- **P-14 Follow the type.** Additions to an order take the prices of the order's type. "Order again" takes today's prices of the new order's type. Type changes: spec 21.
- **P-15 Discount, service charge, tax, bill rounding** are not changed: they work on the line prices, as today. Prices that include tax include it in every type.
- **P-16 Reports, food cost:** money is the sum of invoice lines, so it is right as it is. Food cost gains one thing: the dish's row can be opened by type (sold, sales, cost, %), because Rs 1,320 on delivery and Rs 1,200 at the table are different margins. Shown only when the branch has type prices. The food cost query reads the order's type and answers each dish with `by_type?: [{ order_type, sold, sales_minor, cost_minor }]`, same number of statements; a deal's dishes count with their share, as in the row itself.
- **P-17 Who.** The owner app, with the right that changes menu prices there today. So an owner of one branch sets the prices of that branch and of no other, also not by copying. Nothing on the hub, nothing on a tablet.
- **P-18 Log.** Each save writes one `config_audit` entry per branch with before and after.
- **P-19 Hard to mistype.** A cell more than half away from the menu price is orange with "62 % less than the menu price". It can be saved.

## 3. Examples

Delivery +10 %, category Drinks 0 %, deal "Family" fixed 2,500 for delivery.

| Thing | Menu | Delivery | Why |
|---|---|---|---|
| Karahi | 1,200 | **1,320** | type |
| Cola (Drinks) | 150 | **150** | category 0 % |
| Naan | 35 | **39** | 38.5, up |
| Roti | 14 | **15** | 15.4, down |
| Extra cheese | 50 | **55** | type |
| Extra naan, no own price | 35 | **39** | follows Naan |
| Extra cola in any dish | 150 | **150** | follows Cola |
| Deal Family | 2,400 | **2,500** | fixed |
| + mutton in Family | 100 | **100** | fixed deal |
| Fish per kg | 2,345 | **2,580** | 2,579.5, up; 750 g = 1,935 |

5 roti = 75: a price is rounded once, then multiplied. It is not 14 × 5 × 1.1 = 77.

Barbecue has +15 % for delivery and delivery has +10 %: barbecue gets **15 %**, not 25 %. Tikka 400 → 460. Who wants 25 types 25.

Menu price of Karahi goes to 1,300 at 8 PM. The table that sent one at 7:50 pays 1,200; its second at 8:10 is 1,300; two rows on the bill. Delivery is 1,430 from then on; a fixed 1,350 would have stayed 1,350.

## 4. Data and contracts

**Cloud migration (next free)**, expand only:

```sql
CREATE TABLE branch_type_percents (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, order_type TEXT NOT NULL CHECK (order_type IN ('dine_in','takeaway','delivery','parking')),
  category_id TEXT NOT NULL DEFAULT '',          -- '' = the whole type
  percent_bp INT NOT NULL CHECK (percent_bp BETWEEN -9000 AND 20000 AND percent_bp % 10 = 0),
  PRIMARY KEY (tenant_id, branch_id, order_type, category_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
CREATE TABLE branch_type_fixed_prices (
  tenant_id TEXT NOT NULL, branch_id TEXT NOT NULL, order_type TEXT NOT NULL CHECK (order_type IN ('dine_in','takeaway','delivery','parking')),
  kind TEXT NOT NULL CHECK (kind IN ('item','option','deal')), ref_id TEXT NOT NULL,
  price_minor BIGINT NOT NULL CHECK (price_minor BETWEEN 0 AND 1000000000),
  PRIMARY KEY (tenant_id, branch_id, order_type, kind, ref_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches);
```

A type's percentage of 0 is not stored; a category's 0 is (P-3). Entries of archived things stay and do nothing until the thing is back. Hub: **no migration, no event**.

**One function.** `@pos/domain` `typePrice({ menu_minor, fixed_minor?, category_bp?, type_bp? })` is P-3 with P-6. The cloud builder and the owner's page both use it; nobody else works out a type price.

**Snapshot.** Optional top-level key `type_prices`, absent when nothing differs:
`{ [order_type]: { items?: Record<item_id, minor>, options?: Record<option_id, minor>, deals?: Record<deal_id, minor>, surcharges?: Record<deal_part_id, Record<item_id, minor>> } }`: **final** prices, only those that differ from the menu price. Additive, `SNAPSHOT_SCHEMA_VERSION` stays 4.

**One reader.** `configForType(config, order_type)` (`@pos/events`) gives the same object when the key or the type is absent, else a copy with those prices in place, kept per snapshot. All existing readers then stay as they are. It is called in exactly these places:

| Place | Type |
|---|---|
| hub `buildSubmit` (so submit, eta-preview, `priceCartDraft`, guest quote and cart) | `input.order_type` |
| hub guest menu | `dine_in` |
| client `OrderScreen` (tiles, search, sheets, cart, held drafts) | the screen's `order_type` |
| client `QuickAdd` | `dine_in` |

A test reads the source: no other file of hub or client reads a menu price from the raw config.

**SubmitOrder's result** gains `food_total_minor`: Σ `line_total_minor` of the round's dishes, without the delivery-charge line and without lines waiting for their weight (P-12).

**Cloud routes**, in module `type-prices`, rights as `PUT menu-items/:id/routes/:branch_id`:

| Route | |
|---|---|
| `GET /v1/admin/type-prices?branch_id=` | `{ branch_id, version, percents: [{ order_type, category_id \| null, percent_bp }], fixed: [{ order_type, kind, ref_id, price_minor }], things: [{ kind, ref_id, category_id \| null, name, size \| null, per, menu_minor, follows_item_id \| null }], surcharges: [...], sleeping: [{ kind, ref_id }], hub_ready }`; `version` is a hash of the set and the sleeping ids. Fixed number of statements (8), whatever the menu's size |
| `PUT /v1/admin/type-prices` | `{ branch_id, version, percents, fixed (≤ 4 000) }` with `Idempotency-Key`. Replaces the branch's set, except entries of things that are archived or not sold there: the GET lists those as `sleeping`, the PUT never touches them. `config_version` rises once when the set changed |

| Error | When |
|---|---|
| `409 CONFIG_STALE` (existing) `{ entity: 'type_prices', id: branch_id }` | someone else saved first; the page shows both and asks |
| `422 CONFIG_REFERENCE_INVALID` (existing) | unknown or foreign category, item, option, deal |
| `400 VALIDATION_FAILED` | ranges, a repeated entry |

No new error code.

**An old hub** drops the unknown key and would charge menu prices without a word. So the hub's config request names what it knows (`features=type_prices`, stored at the branch's sync row); `hub_ready: false` shows on the page: "This branch's POS needs its update first. The prices start after it."

## 5. Screens

**Owner app, Menu → "Prices by order type"** (`#/type-prices`). Pictures 01 to 04.

1. The four types in a row, each with its percentage field. Below it the rule in one sentence: "Rounded to the whole rupee; 50 paisa and more go up."
2. The table: category rows (own percentage per type, empty = as above) and under each its items, sizes and deals; extras stand at the end. Columns: menu price, the four types. Every cell is the **final** price and changes while typing. A fixed price has a lock.
3. Tap on a cell: "Type a price" or "Use the percentage again".
4. Save opens the summary: how many prices change, the biggest changes, "Orders already sent keep their price". Nothing is live before this. After it: "Copy to another branch" (P-2).
5. Phone: one type at a time, chosen by tabs; the same rows, menu price beside the type price.

**Item, deal and extra forms:** one line under the price, "Delivery Rs 1,320 · Parking Rs 1,260", a link to the page. Only when something is set.

**Order screens:** the tiles simply show the right price. The cart's head says "Delivery prices" when that type has any, so nobody thinks it is a mistake. No tap more than today.

| English | Urdu (to confirm) |
|---|---|
| Prices by order type | آرڈر کی قسم کے حساب سے قیمتیں |
| Menu price | مینو کی قیمت |
| Dine-in · Takeaway · Delivery · Parking | ڈائن اِن · ٹیک اوے · ڈیلیوری · پارکنگ |
| Rounded to the whole rupee; 50 paisa and more go up. | پورے روپے میں؛ 50 پیسے یا زیادہ ہوں تو اوپر۔ |
| Fixed price | طے شدہ قیمت |
| Use the percentage again | دوبارہ فیصد کے حساب سے |
| Extras | اضافی چیزیں |
| {n} prices change | {n} قیمتیں بدلیں گی |
| Orders already sent keep their price. | جو آرڈر جا چکے ہیں ان کی قیمت وہی رہے گی۔ |
| Copy to another branch | دوسری برانچ میں کاپی کریں |
| Was {p} here | یہاں {p} تھی |
| Delivery prices | ڈیلیوری کی قیمتیں |
| Prices were changed. This round on {place} is {new}, not {old}. | قیمتیں بدل گئی ہیں۔ {place} کا یہ راؤنڈ {new} کا ہے، {old} کا نہیں۔ |
| This branch's POS needs its update first. The prices start after it. | پہلے اس برانچ کا POS اپ ڈیٹ ہو گا، پھر یہ قیمتیں چلیں گی۔ |

## 6. Hard cases

| Case | What happens |
|---|---|
| Table with an open bill, prices change | rounds sent before keep theirs, the next one is new; rows with different prices are not joined on the bill |
| Split by items, part paid | every line has its own frozen price, nothing moves |
| Discount 10 % | on the line prices of the type |
| Comp, void, refund, return | the line's own price |
| A remade dish | stays at 0 |
| Percentage makes two sizes equal (10 and 10.4) | allowed, both show |
| Category of an item changes | its percentage follows from the next send, the fixed price stays |
| Item's menu price set to 0 | every percentage gives 0, the page shows it orange |
| Branch sells the thing no longer | its cell shows "–", the entry stays |
| Two owners | the second save is refused and shows what changed |
| Day close, next day | nothing: prices are not tied to a day |

## 7. Rows for other specs (written as task 1 of the build)

01a (snapshot key, config request), 01c (P-8, P-9), 02b (`configForType`, `food_total_minor`, P-12), 02q (P-13), 08 (P-16), 12 (P-10).

## 8. Tests

`typePrice` by table and by property (never below one rupee for a paid thing, whole units, currencies with 0, 2 and 3 decimals, bp 0 is identity, monotone in the menu price). Byte-identical snapshot with nothing set. Builder against the page's own numbers for a menu of 300 things. Client cart = hub total for each type with sizes, extras, linked extras, deals with surcharge, weight. Old round, held round and late weight after a change. Offline replay with other prices. Copy to a branch with own prices: each replaced price is marked, the sleeping ones stay. A delivery with charge, tax and service and no price change: no message. The source test of §4. Browser: set, save, order in all four types, bill, slip, QR; tablet and phone, English and Urdu.

## 9. Not in this version

Prices by time of day, happy hour, partner platforms, prices per floor.
