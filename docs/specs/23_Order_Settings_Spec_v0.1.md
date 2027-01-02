# 23 Order settings: one place, four levels

| | |
|---|---|
| Module | 23: the shared settings of "Order changes" (20 to 22) and the kitchen's late times (03b) |
| Version | **v0.1, in review** (2027-01-02) |
| Tier | T2 |
| Extends | 01a v2.29 (S26 audit, `config_version`, snapshot), 03b v1.0.55 (KR4-3, KR4-4, KR4-10), 20 v0.4, 21 v0.4, 22 v0.4 |
| Examples | invented |

## 0. The principle (owner, 2027-01-02; the same words in 20 to 23)

**Every business decision is a setting with a sensible default.** Levels: restaurant, branch, category, item; **the nearest one wins**. Nobody has to open a setting: the defaults work. **Fixed in code is only the safety of money and data:** nothing lost, nothing doubled, everything in the log, a paid bill never changed silently. Dishes, numbers and examples in this spec are examples, never rules.

## 1. Rules

- **E-1 Nearest wins.** For a dish: its own value → its category's → the branch's → the restaurant's → the default in the code. One value is taken whole, nothing is added or mixed.
- **E-2 A branch may differ at every step.** The page has the branch picker on top: "All branches" or one. A value typed for a dish at one branch is nearer than the dish's value for all branches, and so on: dish here, dish, category here, category, branch, restaurant, default.
- **E-3 Not every setting has every level.** What belongs to a whole bill (an OK, one bill or two) has restaurant and branch only. The table of each spec says it; the page shows only the levels there are.
- **E-4 Sizes.** A dish with sizes is set once for all its sizes; "own" for one size is possible (22 and late times), a new size takes what its brothers share.
- **E-5 Absent = default.** Nothing set: no row, no key in the snapshot, the same bytes as today. "Same as category" deletes the row; it never copies a value, so a later change of the category reaches the dish.
- **E-6 From when.** A setting counts from the moment the hub has it, for what happens **next**; nothing that happened is worked out again. Exceptions where the other specs say so (22 K-2: the switch from the next day on).
- **E-7 Never stops the restaurant.** A value the hub does not understand (older version, broken) counts as not set, with a line in the hub's log; a snapshot is never refused for it. Settings for which the branch's hub is too old are shown grey: "This branch's hub needs the update" (20's `hub_ready` way).
- **E-8 Log.** Who changed which setting, where, old → new (01a S26). The activity log of an order names the setting it followed where one decided (21 R-24, 22 K-18).
- **E-9 Who.** The owner app, as the other settings. Roles that may give an OK are picked from the restaurant's roles; an archived role falls out, none left = the default.

## 2. The page "Rules" (owner app, group Restaurant)

- One page, three cards: **Changing orders** (21), **Cooked and ready** (22), **Late times** (§5). A card appears with its part; prices (20) have their own page and a link here.
- On top one sentence: "You need not change anything here. This is how it works now." Each row: the question in plain words, **the answer now as a sentence**, one example in rupees, pieces or minutes, and "3 own" where categories or dishes differ.
- A tap opens the row: the choices as big buttons with the default marked "usual"; below "Different for …" with a search for a category or dish: each line says **Same as category** or **Own**, with the value. "Back to usual" on every row.
- The dish's and the category's own form get one line, "Rules: same as category" or "2 own", that opens this page filtered to it. No second place to type.
- One Save for the page; leaving with changes asks, as on the other pages.

| English | Urdu (to confirm) |
|---|---|
| Rules | اصول |
| You need not change anything here. This is how it works now. | یہاں کچھ بدلنا ضروری نہیں۔ ابھی ایسے چل رہا ہے۔ |
| usual | عام طریقہ |
| Same as category · Own | کیٹیگری جیسا · اپنا |
| Different for … | … کے لیے الگ |
| Back to usual | عام طریقے پر واپس |
| Changing orders · Cooked and ready · Late times | آرڈر بدلنا · بنا ہوا تیار · دیر کے وقت |

## 3. Mechanism

- **Keys** in one file, `packages/domain/src/rules.ts`: per key its Zod schema, its default, its levels. `order.rest_packed`, `order.served_moves`, `order.started_price`, `order.change_ok`, `ready.*` (22 §0), `late.*` (§5). `resolveRule(rules, key, { item_id?, category_id? })` is the **only** reader; a source test forbids others.
- **Cloud table `order_rules`** (next free migration): `tenant_id, key, branch_id NULL, category_id NULL, item_id NULL, value JSONB, updated_at`; at most one of category and item; unique over the five with nulls as equal (`NULLS NOT DISTINCT`, PostgreSQL 16); foreign keys, deleted with their dish or category. `value` is checked by the key's schema at the write.
- **`GET /v1/admin/rules?branch_id=`** the rows for "All branches" or one, with the value each row would fall back to and `version`. **`PUT /v1/admin/rules`** `{ version, changes: [{ key, branch_id, category_id, item_id, value | null }] }`, at most 500, one transaction, `null` deletes; another `version` → existing `409 CONFIG_STALE`; unknown level for a key or a strange id → existing `VALIDATION_FAILED` / `CONFIG_REFERENCE_INVALID`. One audit row per change, `config_version` up for the branches touched. A fixed number of statements.
- **Snapshot:** optional top key `order_rules: { [key]: { base?, categories?, items? } }`, already worked out for this branch (E-2), only what differs from the default; absent when nothing differs. The hub parses it raw and key by key (17's `forms` way, E-7). Staff clients get it with the config they have; **the guest page never** (22 K-7).
- **No hub migration, no event, no error code.** What a rule decided is in the events of 21 and 22.

## 4. Hard cases

| Case | What happens |
|---|---|
| A dish moves to another category | its own values stay, the rest follow the new category |
| A dish is archived and restored | its values are there again |
| Two owners save at once | the second gets `CONFIG_STALE`, its typing is kept |
| Category "own", dish "own", the category goes back to usual | the dish keeps its own |
| A branch without internet | works with the last settings it has |
| A tablet with older settings than the hub | the hub decides; the sheet shows the hub's answer |
| A rule changes while a request waits for an OK | the request goes on by the rule it was made with |

## 5. Late times (03b KR4-3, KR4-4, KR4-10 become settings)

Today's numbers stay the defaults. Levels: restaurant, branch, category, item.

| Key | In words | **Default** | Range |
|---|---|---|---|
| `late.orange_pct` | A dish turns orange at … % of its time | **125** | 110 to 400 |
| `late.orange_min` | … and not before … minutes past it | **2** | 0 to 60 |
| `late.alert_pct` | The alert comes at … % of its time | **150** | 110 to 500, or off |
| `late.alert_min` | … and not before … minutes past it | **3** | 0 to 120 |
| `late.press_start_min` | "Press Start" after … minutes | **2** | 1 to 60, or off |
| `late.stands_min` | A ready dish not taken turns orange after … minutes | **5** | 1 to 240, or off |

- **E-10** The alert never comes before the orange (as today: the later of the two counts). Off: no alert, the orange stays. The rows of an order, its one number and the waiter's count go on by 03b KR4-2; only the limits are the dish's own.
- **E-11 One place counts.** `dish-late.ts` stays the only counter; `LateDish` gains `rule` (the six resolved values), `DISH_LATE` becomes the defaults in `rules.ts`, `STANDS_ORANGE_MIN` goes. Kitchen screen, Pass, waiter, alerts and day close get the dish's rule from `resolveRule`; a source test forbids a fixed number.
- **E-12 No second door.** `branch_engine_settings.dish_late_pct` is the branch's `late.orange_pct`: the migration writes a row for every branch whose percent is not 125, the builder sends the old key with the branch's resolved value as before (older hubs), and the field on the Kitchen timing page becomes a link to this page.
- **E-13** A new limit counts for dishes on the fire at once; an alert already raised stays as 03b closes it.
- A deal's dish follows the dish. "Made again" (KR4-11) uses the same limits.
- Example in the page: "Time 20 minutes: orange at 25, alert at 30." It changes while the owner types.

## 6. Rows for other specs

01a (table, routes, snapshot key, the timing field), 03b (KR4-3, 4, 10), 01d (running late reads the rule), 21, 22. Foundation: none.

## 7. Tests

`resolveRule` for all seven steps and every gap between them. Nothing set: the snapshot's bytes, the golden day and the kitchen round's tests unchanged. Each late limit at its exact minute, per level, the same number on the kitchen screen, the Pass, the waiter and the alert. Migration: a branch at 125 gets no row, one at 140 keeps 140. Broken value, unknown key, old hub. Statements with 300 dishes set. Browser: read, change, own for a dish, back to usual; English and Urdu, tablet and phone.

## 8. The check for other kinds of business (2027-01-02)

Looked at as a cafe, a bakery, a pizza shop, a buffet, a cloud kitchen and a bar without a kitchen. What was fixed for one kind and is a setting now:

| Found | Who it did not fit | Now |
|---|---|---|
| When no ready one is left, the kitchen cooks | bakery: sold out until tomorrow | 22 K-2, per dish |
| A note means "cook a new one" | cafe, bakery: "cut in half" | 22 K-9 |
| "+ made" only on kitchen screen and Pass | bakery, bar: have neither | 22 K-3, where the button stands |
| Ready food only by the piece, one box per size | curry house, buffet, sauces | 22 K-2a: kg, litres, portions, one pot for all sizes |
| At most 200 at once | bakery | 22 K-3: 9,999, 999 kg |
| Served food can never become takeaway | cafe without service charge, bar: closed bottle | 21 R-4, per dish |
| "Are these still in the kitchen?" | bar, shop | 21 R-4: "Does the guest have these already?" |
| All four types always offered | cloud kitchen: no tables | 21 §5: only the types the branch uses |
| A switch dish by dish only | bakery: everything | 22 K-1: a whole category |
| Late limits one for all | bar: a drink stands two minutes, a slow roast forty | §5, per dish |

Not built, on purpose: prices by the hour (happy hour), a lower price for yesterday's goods, one pot for different dishes. Each would be its own small part.
