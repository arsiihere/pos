# 23 Order settings: one place, four levels

| | |
|---|---|
| Module | 23: the shared settings of "Order changes" (20 to 22) and the kitchen's late times (03b) |
| Version | **v0.2 READY** (2027-01-02); one hostile review, 15 findings, all taken (`docs/reviews/20-22_order_changes_reviews.md`) |
| Tier | T2 |
| Extends | 01a v2.29 (S26 audit, `config_version`, snapshot), 03b v1.0.55 (KR4-3, KR4-4, KR4-10), 20 v0.4, 21 v0.4, 22 v0.5 |
| Examples | invented |

## 0. The principle (owner, 2027-01-02; the same words in 20 to 23)

**Every business decision is a setting with a sensible default.** Levels: restaurant, branch, category, item; **the nearest one wins**. Nobody has to open a setting: the defaults work. **Fixed in code is only the safety of money and data:** nothing lost, nothing doubled, everything in the log, a paid bill never changed silently. Dishes, numbers and examples in this spec are examples, never rules.

## 1. Rules

- **E-1 Nearest wins.** For a dish: its own value → its category's → the branch's → the restaurant's → the default in the code. One value is taken whole, nothing is added or mixed.
- **E-2 A branch may differ at every step.** The page has the branch picker on top: "All branches" or one. A value typed for a dish at one branch is nearer than the dish's value for all branches, and so on: dish here, dish, category here, category, branch, restaurant, default.
- **E-3 Not every setting has every level.** What belongs to a whole bill (an OK, one bill or two) has restaurant and branch only. The table of each spec says it; the page shows only the levels there are.
- **E-4 Sizes.** Each size is an item of its own. "For all sizes" writes one row per active size; "own" for one size is possible. When a size is added, restored or joined to the group (01c's writes), the same transaction copies every key and branch on which **all** other active sizes agree; where they differ nothing is copied and the page shows "differs".
- **E-5 Absent = default.** Nothing set: no row, no key in the snapshot, the same bytes as today. An own value is sent whenever the dish would get another one without it, **also when it equals the default** (category 150, dish 125 → the dish's 125 is sent). "Same as category" deletes the row; it never copies a value, so a later change of the category reaches the dish.
- **E-6 From when.** A setting counts from the moment the hub has it, for what happens **next**; nothing that happened is worked out again. Exceptions where the other specs say so (22 K-2: the switch from the next day on).
- **E-7 Never stops the restaurant.** A value the hub does not understand (older version, broken) counts as not set, with a line in the hub's log; a snapshot is never refused for it. Settings for which the branch's hub is too old are shown grey: "This branch's hub needs the update". How the cloud knows: the hub names what it can in its config request, `features=` with the word `order_rules` (20 uses the same list with `type_prices`; who is on `main` first builds the list, the other adds a word). Without the word everything is grey except the restaurant's and the branch's `late.orange_pct`, which an old hub follows through the old key (E-12).
- **E-8 Log.** Who changed which setting, where, old → new (01a S26). The activity log of an order names the setting it followed where one decided (21 R-24, 22 K-18).
- **E-9 Who.** The owner app, as the other settings: "All branches" needs the right for every branch (`assertTenantWide`), one branch the right for that branch (`assertBranchAllowed`). Roles that may give an OK are picked from the restaurant's roles; an archived role falls out, none left = the default.

## 2. The page "Rules" (owner app, group Restaurant)

- One page, three cards: **Changing orders** (21), **Cooked and ready** (22), **Late times** (§5). A card appears with its part; prices (20) have their own page and a link here.
- On top one sentence: "You need not change anything here. This is how it works now." Each row: the question in plain words, **the answer now as a sentence**, one example in rupees, pieces or minutes, and "3 own" where categories or dishes differ.
- A tap opens the row: the choices as big buttons with the default marked "usual"; below "Different for …" with a search for a category or dish: each line says **Same as category** or **Own**, with the value. "Back to usual" on every row.
- Nothing is typed in the dish's or category's form. A line there that leads to this page may come with the last part, not in B1.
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

- **Keys** in one file, `packages/domain/src/rules.ts`: per key its Zod schema, its default, its levels. `resolveRule(rules, key, { item_id?, category_id? })` is the **only** reader, on the cloud and the hub; a source test forbids others. **Each part brings its own keys and card:** B1 `late.*`, with the table, the routes, `resolveRule` and the page; A2 `order.rest_packed`, `order.served_moves`, `order.started_price`, `order.change_ok`; B3 `ready.*`.
- **The hub resolves, the screens show.** Staff screens get the worked-out values with the line (§5) or in the hub's answer, never by their own search.
- **Cloud table `order_rules`** (next free migration): `tenant_id, key, branch_id NULL, category_id NULL, item_id NULL, value JSONB, updated_at`; at most one of category and item; unique over the five with nulls as equal (`NULLS NOT DISTINCT`, PostgreSQL 16); foreign keys without cascade (dishes and categories are archived, not deleted; the rows wait). The builder leaves out archived ones and dishes not sold at the branch. `value` is checked by the key's schema at the write.
- **`GET /v1/admin/rules?branch_id=`** the rows of "All branches", and with a branch its rows too, and `version` = a hash over exactly these rows; the page works out fallbacks with `resolveRule`. **`PUT /v1/admin/rules`** `{ branch_id | null, expected_version, changes: [{ key, category_id, item_id, value | null }] }`: one scope per save, at most 500 changes, one transaction, `null` deletes. The branches touched are locked first, in `branch_id` order (this also orders two first saves, when there is no row yet), then the version is compared: another one → existing `409 CONFIG_STALE`. Unknown level for a key or a strange id → existing `VALIDATION_FAILED` / `CONFIG_REFERENCE_INVALID`. A save that changes nothing writes nothing. Audit: one row per change in **one** insert, new entity `order_rule` in the table's check list, `entity_id` = the key, level and ids in before / after. `config_version` up for the one branch, or for every branch. A fixed number of statements.
- **Snapshot:** optional top key `order_rules: { [key]: { base?, categories?, items? } }`, already worked out for this branch (E-2): a dish's entry is left out only when it equals what the dish gets without it, a category's when it equals the base, the base when it equals the default; the key is absent when nothing is left. `ready.*` is **not** in it: the cloud works it out with the same function and sends 22's `ready` on the item, because the dish needs more than the rule there. The hub parses it raw and key by key (17's `forms` way, E-7). Staff screens get the snapshot as they do today; **the guest page never** (22 K-7), with a test of its own over the guest's menu answer.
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

- **E-10** The alert never comes before the orange (as today: the later of the two counts). The rows of an order, its one number and the waiter's count go on by 03b KR4-2; only the limits are the dish's own. **Off:**
  - `alert_pct` off: no notice "n min late" for this dish (`line_cooking_long`), whatever `alert_min` says; the orange stays. "Running late" of an **order** comes from its promise and the branch's `slip_threshold_ms` and stays as it is; the page says so in one sentence.
  - `press_start_min` off: nothing before the dish's own time is over and no `line_not_started`; after its time it is orange with its minutes and "Press Start", as today. `station_not_started` then comes at the dish's own time, at least 2 minutes.
  - `stands_min` off: the plate and the minutes stay, never orange.
- **E-11 One place counts.** `dish-late.ts` stays the only counter of a dish's minutes; `LateDish` gains `rule` (the six worked-out values). `DISH_LATE` becomes the defaults in `rules.ts`. The second copies go: `STANDS_ORANGE_MIN` (`marks.ts`) and `NOT_STARTED_AFTER_MS` (`not-started-tick.ts`, which drives `line_not_started` and the least time of `station_not_started`). A source test forbids a fixed number.
- **E-11a The hub knows the dish.** Neither the engine's line nor the line the screens get carries the item today. The hub keeps line → item in memory, filled from `ItemAdded` and once from `order_lines` at the start, as `kds/line-names.ts` does; the category comes from the applied snapshot; a dish no longer in it uses its own value if sent, else the base. So `round-late.ts` stays at 0 statements. `LineDetail` gains an optional `late` with the six values, absent = all defaults; kitchen screen and Pass use it, the waiter goes on with `orange_ms`.
- **E-12 No second door.** `branch_engine_settings.dish_late_pct` is the branch's `late.orange_pct`: the migration writes a row for every branch whose percent is not 125 and raises `config_version` of those branches. The builder sends the old key with the branch's base value as before. **The base on the hub** = `order_rules`, else the old key `engine_settings.dish_late_pct`, else 125: a new hub with an old stored snapshot, or with a cloud not yet updated, keeps its 140. The field on the Kitchen timing page becomes a link here. An old open page, or any caller, that still sends `dish_late_pct` in the branch `PATCH`: written as the branch's row in the same transaction (125 deletes it); `GET` gives the base value. The column stays, unread, for a way back.
- **E-13** A new limit counts for dishes on the fire at once. When the hub applies it, kitchen and Pass get their line details again, and floor map, table sheet, token list and order view are read again once. Open alerts follow at the next tick: one that is no longer due closes as `obsolete`, not as "done"; one that is due now is raised.
- A deal's dish follows the dish. "Made again" (KR4-11) uses the same limits.
- Example in the page: "Time 20 minutes: orange at 25, alert at 30." It changes while the owner types.

## 6. Rows for other specs

01a (table, routes, snapshot key, the timing field, `features=`), 01b (row B-3, `dish_late_pct` in the branch `PATCH`), 01c (a new size, E-4), 03a (EF-2, NS-1), 03b (KR4-3, 4, 10), 01d (`line_cooking_long`, `line_not_started`), 21, 22. Foundation: none.

## 7. Tests

`resolveRule` for all seven steps and every gap between them, also an own value equal to the default under a different category. Nothing set: the snapshot's bytes, the golden day and the kitchen round's tests unchanged. Each late limit at its exact minute, per level, the same number on the kitchen screen, the Pass, the waiter and the alert. Migration: a branch at 125 gets no row, one at 140 keeps 140. Broken value, unknown key, old hub with a new cloud, new hub with an old snapshot at 140. An owner with the right for one branch only. A limit raised, lowered and switched off with open alerts. A new size among brothers that agree and that differ. Statements with 300 dishes set. Browser: read, change, own for a dish, back to usual; English and Urdu, tablet and phone.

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
