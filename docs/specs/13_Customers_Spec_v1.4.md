# 13 Customers — Module Spec

## Changing an order: its type, a dish, pack (21 v0.5 §7) — v1.4

**v1.4 — READY (2027-01-02, with 21 v0.5 READY; "Order changes", step 2).** On v1.3. The rules and their reasons are in [21](21_Order_Type_Change_Spec_v0.5.md); where a row here and an older rule below differ, the row counts.

| Row | Change |
|---|---|
| CO-1 | **History:** when everything goes, the visit is the new order and the old one is not counted; when a part goes, it stays with the old one. The customer goes with the order; a delivery's address does not go to a table (21 R-22). |

## Archive a customer (12r v0.10 §4.3, §6.8) — v1.3

**v1.3 — READY (2026-12-30, with 12r, approved by the owner 2026-12-29; bump approved by the 12r lead; 12r-plan 5.1).** On v1.2. Markers "⚠️ Changed by 12r v0.10 (row C-1)" stand at each changed rule. Of the L slice only the archive is built; tags, note, birthday and totals wait (task 14).

| Row | Change |
|---|---|
| C-1 | `ArchiveCustomer` (L-5, L4) built, with the `CustomerArchived` fold and its audit map. 12's `eraseCustomerDeliveryTexts` also deletes the order's `note`, the `bag_note` and **every** came-back note (ids read from the `DeliveryCameBack` events: a re-send clears the id on the key). New: 12r's `eraseCustomerDoorPhotos` clears the numbers and pictures of his door payments and the numbers typed for their returns. New refusals: `409 CUSTOMER_BLACKLISTED` (owner 12-Q57) and `409 CUSTOMER_HAS_OPEN_DELIVERY`. **Nothing that arrives later brings any of it back:** a rider's late `RecordDoorPayment` is recorded without its number, his late picture is refused (`404`, final for the phone). Client: Manager tools → Customers, search and archive. |

## 12 Delivery rows (12 v1.5 §4.3a) — v1.2

**v1.2 — APPROVED (owner 2026-12-20, with 12 Delivery v1.5; design round answers 12-Q40 – Q44).** On v1.1. Markers "⚠️ Changed by 12 v1.5 (row DR-n)" go in the code and in every section a row names.

| Row | Change |
|---|---|
| DR-11 | §6.2 Q1 `customer-by-phone`: the card gains `orders_count` (COUNT over `customer_orders` in statement 1) and `open_deliveries: [{ order_id, token_label, state, rider_name?, dispatched_at?, promised_at }]` (≤ 3, the customer's open delivery keys; one more statement). Same permission and masking as the card. Q3 `customer-search` items gain `orders_count` (joined, same statements). |
| DR-16 | B-1 / 13-Q12: a cashier without `blacklist-customer` sends a **real request** from 12's came-back sheet (12 kind `blacklist_request`); the approver's answer applies #9 `BlacklistCustomer` (reason from 12 D-4, the came-back note, actor = the approver). The text-only "Ask a manager" stays on the 13 screens. ⚠️ Built (12 task 11a): `CustomerBlacklisted` v1 gains an **additive optional `alert_id`** (R29, as 01d's `RequestAnswered.decision_values`): set only when a request's answer applies the entry, because 01d's apply rule needs every applied event to carry its request's `alert_id` (`request-row.ts` `checkAlertIds`); absent on #9 and on #4 `blacklist: true`. No fold change. |
| DR-1 | §3.7 V-1: **exception** — on a device whose profile shows the 12 `delivery` screen, 12's `delivery-board` sends the customer name, the order's phone and the delivery address unmasked (owner 12-Q40 (7)). V-1 masking stays for every 13 query, the card included. |


| | |
|---|---|
| Module | 13 Customers: one shared customer record per tenant (phones, saved addresses, blacklist; tags, notes, birthday, totals after the pilot), kept on each hub and linked to orders |
| Version | **v1.1 APPROVED (clarification, developer 2026-12-19)** — v1.0 + §6.0 **event payload table**: the payloads §6.1 names without fields (phone, primary, address removed / used, tags, birthday) written out as built in C2 task 2, derived from their commands and §5's columns; no behaviour change |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `48e6769`, merged into this lane); not redefined here |
| Depends on | Foundation v1.20 (§4.1, §6; v1.19 / v1.20 change none of the rules used, 12-Q30 holds); 00 HPA v1.22 (command registry `defineCommand` + `hashOmit` H-4, sessions, request-log redaction H-16, hub admin); 01b v1.19 (permission catalogue, `ALLOWED_ONLY_PERMISSIONS`, `DEFAULT_KEYS`, default grants, `view-customer-contact` B-5); 01d v1.3.42 (`AlertRaised` v9, persisted permission enum); 02b v1.0.67 (§3.1 phone rules + `phoneKey` R1, `SubmitOrder` §3.2, `OrderContactSet`, §6.18b `customer-orders` — unbuilt); 04 v1.0.11 (`registerAuditAction`, `AUDIT_ACTIONS`); 05a v1.0.14 (`LISTED_ONLY_PERMISSIONS`, screen tabs, Manager tools) |
| Read by | **12 Delivery** (§4.2 exports), 02b (auto-link at submit, `customer-orders`), 06 (cloud copy + same-phone merge), 07 (owner customer list, later) |
| Stories | `docs/stories/13-customers-g1-decisions.md` G1-C1 – G1-C6, profile fields, pilot cut; `docs/stories/12-g1-decisions.md` G1-10, G1-11, G1-17, G1-18, G1-20; run-1 owner answers (§12.2) |
| Number | `13` proposed (12 = Delivery); lead to confirm. Other specs' bump numbers = next free at merge (05 v1.0.50 and 01d v1.3.17 are taken) |
| Base / lane | `origin/module-02b-tk` @ `8836171`; build lane `lane-05/customers-13`; `lane-05/delivery-spec` |
| Rigor | T2. The race that exists: two writers claiming one phone; closed by the hub's single writer + the `customer_phones` primary key (§3.2 C-3) |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-01 | First draft from the G1 decisions; stopped after batch 1 for owner review. |
| v0.2 | 2026-12-01 | Owner "all rec" on OQ-1 – OQ-6; batch 2 queries, §7, §8, §10–§12. **Lost v0.1's §9 and tests 1–15 by mistake** (run 1 C-B1). |
| v0.3 | 2026-12-01 | **Hostile run 1 fixed** (fix map §12.4) and **owner answers Q1–Q9** applied: §9 and tests 1–15 restored (C-B1); URL redaction of `phone` and `q` as an HPA row and a build gate (C-B2); L slice specified (tags, notes, birthday, archive; C-M1 / Q1); Q2 statements listed (C-M2); `SaveCustomerAddress` split into `AddCustomerAddress` (`take-order`, add only) and `SaveCustomerAddress` (`edit-customer` + contact visible) (C-M3, C-M6 / Q3); backfill driven by unlinked orders (C-M4); below-`branch` scope sees name + the typed phone only (C-M5 / Q2); audit by event type into `AUDIT_ACTIONS`, ids only, name and address edits included (C-M7, C-M10 / Q6); `hashOmit` per command (C-M8); rows for 00 HPA, 05a, 01b fixed (C-M9); insertion point in `SubmitOrder` + numeric bound (C-M11); exports `linkCustomerAtSubmit → { customer_id, drafts }`, `addressDrafts`, `blacklistDrafts` (C-M12); `blacklist-customer` listed-only and in the persisted alert permission enum via `AlertRaised` v10 (C-M13 / Q4); blacklist entries on the card (C-m3 / Q7); every MINOR and NIT. |
| v0.4 | 2026-12-01 | **Hostile run 2 fixed** (fix map §12.5) and owner 13-Q1 – Q6: `customer_texts` defined as **hub state** (never reset, never synced) holding notes **and address text / landmark** (C2-M1, C2-M6 / 13-Q2); `AlertRaised` v10 plan corrected: freeze v6–v9's enum, v10 takes the live list (C2-M2); `CustomerAddressSaved.mode` add / replace (C2-M3); a 6th address refused for a masked caller, evictions audited (C2-M4 / 13-Q4); customer search only for `blacklist-customer` on a listed device, page ≤ 50 (C2-M5 / 13-Q1); handler-only statement convention, submit bound +2 typical (C2-M7); no FKs on projections + draft order rule (C2-M8); tests 27–36 (C2-M9); every MINOR and NIT. |
| v0.5 | 2026-12-01 | **Targeted check fixed** (§12.6) and owner 13-Q7 – Q9: command row #10 `LiftCustomerBlacklist` restored (C3-3, my v0.4 edit had overwritten it); `addressDrafts` skips the save at the limit for a masked caller instead of throwing, and `contactVisible` is exported (C3-1 / 13-Q7); 12 writes 13's texts (C3-2, in 12 v0.5); `AlertRaised` v10 list **frozen**, incl. 12's three permission keys, which land in 13's task 1d (C3-8 / 13-Q9); `linkCustomerAtSubmit({ known })` to share 12's read; checklist / bounds / test 20 / C-5 minors (C3-4 – C3-7); came-back note kept on both sides (13-Q8). |
| v0.6 | 2026-12-08 | Re-based on `48e6769`: `SubmitOrder` insertion point now `submit-order.ts:347` (`OrderContactSet`) / `:364` (`ctx.tx.append`); first free hub migration `0042`; 02b's `customer-orders` query is still unbuilt (row Q-3 keeps waiting). Contract with 12 v0.6: `customerOfPhone` returns `{ customer_id, name }` and `known` is defined (absent = not looked up, `null` = looked up, none) (D4-m11); `addressDrafts` counts 2–3 and is the only place visibility is computed; the stale "throws `CUSTOMER_ADDRESS_LIMIT`" error row fixed (A-5a); `ArchiveCustomer` also erases that customer's delivery address texts through 12's export (D4-m16); `MANAGER_EXCLUDED` gains `deliver-orders` in task 1d, Owner keeps every permission (D4-M7 / 12-Q26). |
| v0.7 | 2026-12-08 | Archive erase moved out of "Not touched" into its own sentence, wired once 12's export exists (task 14) and delivery address copies follow normal retention until then (13-Q10, D5-m6); B-1 states the real default grants and the `[05 #90]` test edit (D5-m7); test 21 covers the v0.6 contract (D5-m10); base line and header fixed (D5-n2). |
| v0.8 | 2026-12-08 | Re-check of 12 v0.7, 13 part (`docs/reviews/12_v0.7_recheck.md`) fixed: task 14 wires 12's `eraseCustomerDeliveryTexts` (12 test 56); L4 statements 1 + 2 deletes; §4.1 row for 12; changelog sorted (D6-m6, D6-n2). |
| v0.9 | 2026-12-08 | Run 4: 12's came-back reasons map to 13's blacklist reasons (13-Q11, `customer_cancelled` → `refused`); blacklisting stays manager-only, the came-back screen says "Ask a manager" (13-Q12); pointers anchored by symbol; v10 readers list includes `packages/events/src/index.ts`; the `rider` role default is "(12) none"; the migration seeds the one `customer_backfill` row. |
| v1.0 | 2026-12-18 | Base sync to `8836171`: `SubmitOrder` insertion point unchanged (`submit-order.ts:347` / `:364`); migrations hub `0047`, cloud `0034`; `MANAGER_EXCLUDED` unchanged (`default-roles.ts:31`); `AlertRaised` still v9; 02b's `customer-orders` query still unbuilt (Q-3 waits); owner 10 Dec: addresses are typed in English only for now (A-1 `address_text` free text, no Urdu input in the pilot); Foundation v1.20 keeps the 12-Q30 condition. |
| v1.1 | 2026-12-19 | §6.0 event payload table (clarification for task 2): every customer event's fields, `stream_type 'customer'`, `stream_id = customer_id`; `actor` and time come from the envelope (`by_staff_id`, `at`, `added_at`, `linked_at`, `last_used_at`); the phone key is never on an event (the projection derives it with `phoneKey`, as 02b's `orders` does). |
| v1.3 | 2026-12-30 | Row C-1 of 12r v0.10: `ArchiveCustomer` built; L-5, L4, §4.1, §8, §9, test R14 of 12r. |

---

## §1. Header

### In scope (all specified here; **P** = build for the 28 Feb 2027 pilot, **L** = build right after the pilot; 12 G1-20 "spec everything now")

- **P** A customer record per tenant: name, 1–5 phones (one primary), each phone on exactly one customer (G1-C1).
- **P** Auto find-or-create from any order with a phone (takeaway, parking, delivery), inside `SubmitOrder` (G1-C3); the order is linked to the customer.
- **P** Manual create and edit by staff with `edit-customer`.
- **P** Saved addresses (≤ 5, most recently used first): **add** by whoever takes the order; replace / remove by `edit-customer` with contact visible (owner Q3).
- **P** Blacklist entries and lifting them, `blacklist-customer` on the manager's own listed device (G1-10, G1-11, owner Q4).
- **P** Masking on the hub (G1-C4); below `branch` scope: the name and the phone the caller typed only (owner Q2).
- **P** Customer search in Manager tools, so a blacklist can be lifted without an order in hand (owner Q5).
- **P** Backfill: past phone orders become customers.
- **L** Tags from an owner-defined list (G1-C5), notes, birthday, archive with contact wipe (OQ-4), order totals on screen.
- **06** Cross-branch same-phone merge (G1-C6): rule defined here (§3.2 C-5), built by 06.

### Out of scope / deferred (§12.3)

Manual merge (G1-C6). Loyalty, khata / credit, marketing messages. Auto tags. Linking dine-in guests. Customer self-service. The owner's cloud customer list (07). Charge rules reading tags (12 G1-14).

---

## §2. Existing architecture that must not change

- One writer per hub; every write a command → events → projections in one `BEGIN IMMEDIATE` transaction (F §6.3 rules 4, 5). 13 adds commands, events and a projection; no new write path.
- Events are never updated or deleted (F §4.1, D52). A phone or name written to an event stays in the hub's log and the cloud replica, as `OrderContactSet` (02b O17) already does. A privacy archive (L, §3.9) wipes the projection only (OQ-4).
- **Logs.** Request and response bodies are never logged (00 HPA §7.2). URLs are logged through `redactQueryToken`, which today covers `t`, `device_token`, `session_token` only (`apps/hub/src/server.ts:155-165`, `:379-380`). HPA H-16 (`phone`, test 200) is **specified but not built**. 13 needs `phone` **and** `q` redacted before any of its queries ships: row **H-1**, §11 step 1 (gate).
- **Hub state vs projections.** Like 05's `bill_texts`, `payment_references` (`0023_billing.sql:190-202`), 13's **`customer_texts`** is **hub state**: written by commands, never reset by a projection rebuild, never synced, never logged. Every other 13 table is a projection, rebuildable from the `customer` stream. Projections carry **no foreign keys** (the hub projection convention; `db/connection.ts:8` runs `foreign_keys = ON`, so an FK would turn a draft-order slip into a 500).
- **Free text** in command payloads is kept out of `payload_hash`, `processed_commands` and echoes by `hashOmit` (00 HPA H-4; precedent: the `hashOmit` of `apps/hub/src/billing/commands/discount.ts` (`:304`)). Every 13 command lists its `hashOmit` (§6.1).
- The phone match key is 02b's `phoneKey` (02b §3.1 R1): computed on the hub, **never sent** in a body, frame or catch-up. 13 keeps that rule.
- Permissions are data (01b); `defineCommand.permission` is one permission (or `'checked-in-handler'` for HPA's `HANDLER_CHECKED_COMMANDS` only, `apps/hub/src/commands/registry.ts:36`). 13 uses one permission per command.
- Audit actions are a closed snake_case list (`AUDIT_ACTIONS`, `packages/domain/src/audit.ts:87`) mapped **by event type** with `registerAuditAction` (registry sealed after boot).
- No new dependency, no new top-level folder.

---

## §3. Domain rules

### 3.1 Words

**Customer** = one person (or household) the restaurant knows by phone. **Phone key** = `phoneKey(phone)` (02b §3.1). **Primary phone** = shown first, used on slips. **Saved address** = one delivery address of a customer. **Blacklist entry** = one recorded incident. **Blacklisted** = at least one entry not lifted. **Contact** = name, phones, addresses, notes, birthday, entry notes.

### 3.2 Identity and scope (G1-C1, G1-C2)

| Rule | Detail |
|---|---|
| C-1 | `customer_id` = ULID. Made by the hub at auto-create, or by the device for `CreateCustomer` (a departure from G1-C2's note "made on the hub": harmless, ULIDs never collide; run 1 C-n4). |
| C-2 | A customer has **1–5 phones** (OQ-1); exactly one is primary. At least one always. |
| C-3 | **A phone key belongs to at most one customer on a hub** (`customer_phones` primary key, single writer). Adding a key owned by another customer → `409 CUSTOMER_PHONE_TAKEN { customer_id }` (the other id only). |
| C-4 | Tenant-wide in meaning, hub-local in storage. Until 06, a customer made at one branch is unknown to another. |
| C-5 | **Same-phone merge (06 builds it):** when the cloud holds two customers from different hubs sharing a key, the **older `customer_id`** survives; phones, addresses, blacklist entries, tags and order links of the other are unioned into it; the survivor's name and primary win; duplicate addresses kept once by `address_id`; text-level dedupe needs the hub-only `customer_texts`, so **06 must carry an encrypted copy of `customer_texts`** to merge or move addresses across branches (13-Q2 note; C3-7). The merge is **audited** (`customers_merged`, G1-C6). **For 06:** a cloud-written merge event must carry the `branch_id` of each receiving hub (a hub folds only its own branch's stream today), and a hub that meets the second record's key before the merge arrives must hold, not throw (the PK clash). 13 reserves no event for it (YAGNI; run 1 C-n2). |

### 3.3 Phone validation and key

| Rule | Detail |
|---|---|
| P-1 | Validated as 02b `SubmitOrder` (§3.1: `^\+?[\d\s-]+$`, 10–13 digits, stored as digits only). One validator `parsePhone` in `@pos/domain` (row Q-1). |
| P-2 | Key = `phoneKey(phone)`, moved unchanged to `@pos/domain/src/phone.ts` (row Q-1). |
| P-3 | **Known limit:** rules 2, 3, 3a, 3b of `phoneKey` are Pakistan's. **Decided (OQ-2):** before the first tenant outside Pakistan, `phoneKey(phone, country_calling_code)` and `parsePhone(phone, country)` from the tenant's country, as their own bump with one hub migration refolding `orders.phone_key` and `customer_phones`. That bump must define the **collision fold**: two customers whose keys collapse onto one → the C-5 merge rule run on the hub, audited (run 1 C-m12). |
| P-4 | Also country-bound until then (run 1 C-m9): the 10–13 digit length bounds and Q3's search prefix rewrite (§6.2). Not in the pilot. |

### 3.4 Auto find-or-create at submit (G1-C3; 02b row Q-2)

Inside `SubmitOrder`'s transaction, only when the order carries a `phone`, via `linkCustomerAtSubmit` (§4.2):

```
key = phoneKey(phone)
row = SELECT c.customer_id, c.name FROM customer_phones p JOIN customers c USING (customer_id) WHERE p.phone_key = ?   -- 1 statement
row is null  → customer_id = ids.next(); CustomerCreated { customer_id, name: customer_name, phone, source: 'order', order_id }
row found    → customer_id = row.customer_id;
               if row.name IS NULL and customer_name non-null → CustomerNameSet { customer_id, name: customer_name, source: 'order' }
always       → OrderCustomerLinked { order_id, customer_id }
return { customer_id, drafts }
```

- **Insertion point (run 1 C-M11):** the drafts are spread into `SubmitOrder`'s `events` array **right after `OrderContactSet`, before the zone alerts and before `ctx.tx.append(events)`** (`apps/hub/src/orders/commands/submit-order.ts:347`, `:364` on `48e6769`), so a `takeaway.print_slip` order appends them in the same batch as every other submit event.
- **Bound (handler statements, §6.1 convention; C2-M7):** **+1** read when a phone is present, 0 without; the batch gains 2–4 events (`OrderCustomerLinked` always, `CustomerCreated` when new, `CustomerNameSet` when filling an empty name). The `customers` projection checkpoint update on every append is the envelope's, not counted. The 02b row restates it.
- Silent: no permission beyond the submit's; never refuses the order (a throw here is a bug and rolls the submit back, F §6.3 rule 5).
- A typed name never overwrites a stored name (staff type "bhai" or a nickname).
- **A blacklisted customer is not refused here.** The prepaid-only rule is 12's (G1-11).
- A takeaway addition (02b `adds_to_order_id`) is linked only when it carries its own phone (02b R-34).

### 3.5 Saved addresses

| Rule | Detail |
|---|---|
| A-1 | Fields: `label` (`home`, `office`, `other`; the **command** fills the default `home`), `area_id` (nullable), `area_name` (nullable; the area's name as saved), `address_text` (1–200, trimmed), `landmark` (≤ 100, nullable). **`address_text` and `landmark` live only in `customer_texts`** (subject `address_id`, fields `address_text`, `landmark`); the event carries `has_landmark` and the structure (owner 13-Q2, C2-M6). |
| A-2 | `area_id` is **not validated by 13** (areas are per branch, a customer is tenant-wide). 12 re-checks it against the branch config on every use; `area_name` lets screens show it without config. |
| A-3 | At most **5**. A 6th add by a caller whose contact is **visible** (V-1 `branch`) removes the **least recently used** in the same command (`CustomerAddressRemoved { reason: 'evicted' }`, **audited**). A 6th add by a caller whose contact is **masked** is refused `409 CUSTOMER_ADDRESS_LIMIT { limit: 5 }` ("5 addresses saved, ask a manager"), nothing removed (owner 13-Q4, C2-M4). |
| A-4 | `last_used_at` = when saved, and when 12 dispatches an order to it (`CustomerAddressUsed` through `addressUsedDrafts`). Lists newest-used first. |
| A-5a | **At the limit through 12's intake** (13-Q7): `addressDrafts` skips the save for a masked caller (`skipped: 'limit'`); the order goes through, the screen says "Address not saved — 5 already, ask a manager". Only the customer sheet's own **Add address** (#6) returns `409 CUSTOMER_ADDRESS_LIMIT`. |
| A-5 | **Add** (`AddCustomerAddress`, `take-order`): a new `address_id`; the same `address_id` already on **this** customer → `{ changed: false }` (double tap); on another customer → `409 CUSTOMER_ADDRESS_EXISTS` (C2-m3). Whoever takes a delivery can save the address the customer dictates, without being able to read or change the others (owner Q3, run 1 C-M6). |
| A-6 | **Replace / remove** (`SaveCustomerAddress`, `RemoveCustomerAddress`, `edit-customer`): only when the caller's contact is **visible** for this customer (§3.7 V-1 at `branch` scope), else `403 PERMISSION_DENIED { reason: 'contact_masked' }`. No one overwrites what they cannot read. |

### 3.6 Blacklist (12 G1-10, G1-11)

| Rule | Detail |
|---|---|
| B-1 | Entry: `entry_id`, `reason` ∈ `refused`, `not_found`, `wrong_address`, `fake_order`, `other`; `note` (≤ 200; **required when `other`** — ⚠️ v1.2 (12 v1.5 step-8 review F-1): except an entry applied by a 12 `blacklist_request` answer (`alert_id` set, `order_id` = the delivery): its note is the came-back note, which stays on the delivery (`delivery_texts`, owner 12-Q48), so the entry has `has_note: false`); **from 12's came-back** (13-Q11): `customer_not_found` → `not_found`, `refused` → `refused`, `wrong_address` → `wrong_address`, `customer_cancelled` → `refused`, `other` → `other`. Blacklisting stays manager-only on a listed device; a cashier at the came-back sees "Ask a manager to blacklist this number" (13-Q12); `order_id` (nullable, linked to this customer); `by` = actor; `at` = hub time. |
| B-2 | Blacklisted = ≥ 1 entry with `lifted_at` null. Entries are history, never removed. |
| B-3 | **One open entry per (customer, order):** blacklisting the same `order_id` again while its entry is open → `{ changed: false }` (two dispatchers tapping at once; run 1 C-m4). |
| B-4 | `LiftCustomerBlacklist` lifts **every** open entry with one required note. None open → `{ changed: false }`. |
| B-5 | **Who:** `blacklist-customer` — allowed only (`ALLOWED_ONLY_PERMISSIONS`), scope `branch`, and **listed-only**: usable only on a device listed to its holder (05a `LISTED_ONLY_PERMISSIONS`, as `hand-over-unpaid`; owner Q4; row L-1). |
| B-6 | It is also an **answer right** (12's `blacklisted_cod`), so it enters the persisted alert permission enums. `AlertRaised` v6–v9 validate against the **live** `PERMISSIONS` today (`AlertRaised.v6.ts:7-17`). Row D-1 (owner 13-Q9): **freeze** today's list as `ALERT_RAISED_PERMISSIONS_V6_V9` for v6–v9, and add **v10** with its own **frozen** list `ALERT_RAISED_PERMISSIONS_V10` = today's keys + `edit-customer`, `blacklist-customer` + 12's `dispatch-delivery`, `deliver-orders`, `settle-rider-cash`. **12's three keys enter the catalogue in 13's task 1d** so v10 never names a key that does not exist. Any later permission in a persisted alert field takes a v11. Readers move to V10 (C3-8). |
| B-7 | What blacklisted **means** is the consumer's (12: warning + prepaid only, manager override). 13 answers "blacklisted, with which entries". |
| B-8 | Audited (§3.8). |

### 3.7 Privacy (G1-C4; owner Q2, Q7)

| Rule | Detail |
|---|---|
| V-1 | **Who sees what.** `view-customer-contact` at scope **`branch`** → the full card. At `my_floors` / `own_tables` → for a customer linked to an order **the caller placed**: the **name** and **the phone(s) the caller typed on those orders** in full; every other phone, every saved address, notes and birthday masked (run 1 C-M5). Everyone else → everything masked. Delivery shows the address of the order in hand from 12's own copy on the order (12 row C-1 covers the rider slip and the rider app). **At delivery intake a below-`branch` caller's saved-address picker shows label + area + last used, the text masked; picking one still copies the full address on the hub** (owner 13-Q3, C2-m16). The same rule holds in Q1 and Q2 (C2-m6). |
| V-2 | **Mask shapes:** name → first letter + `•••` (`R•••`), null stays null; phone → first 4 + `•••••` (always 5 bullets) + last 2 (`0300•••••67`); `address_text` → `•••`; `landmark` → null; area name shown; notes, entry notes, `lift_note` → `•••`; birthday → null (run 1 C-m7, C-n3). |
| V-3 | **Blacklist state is not contact:** every Q1 caller gets `blacklisted`, `open_entries` and the **newest 5 open entries `{ reason, at }`** (dates and reasons, no notes; owner Q7, run 1 C-m3). |
| V-4 | Commands never echo contact in `result` (ids, `changed`, counts only). |
| V-5 | No WS audience for `customer` events (unregistered types are not broadcast). Screens refetch. |
| V-6 | Phones and search text never in logs: URL keys `phone`, `q` redacted (row H-1); free text kept out of hashes and echoes by `hashOmit` (§6.1); audit rows carry ids only (§3.8). |

### 3.8 Audit (owner Q6; run 1 C-M7, C-M10)

`registerAuditAction` by event type; three-plus-three snake_case actions appended to `AUDIT_ACTIONS` (04 row AU-1):

| Event | Action | `subject_type` / `subject_id` | `reason` | detail (**ids only, never a phone, name, address or note**) |
|---|---|---|---|---|
| `CustomerBlacklisted` | `customer_blacklisted` | `customer` / `customer_id` | the reason code | `{ entry_id, order_id }` |
| `CustomerBlacklistLifted` | `customer_blacklist_lifted` | `customer` / `customer_id` | null | `{ entry_ids }` |
| `CustomerPhoneRemoved` | `customer_phone_removed` | `customer` / `customer_id` | null | `{}` |
| `CustomerNameSet` (source `manual` only) | `customer_name_changed` | `customer` / `customer_id` | null | `{}` |
| `CustomerAddressSaved` (`mode: 'replace'` only; C2-M3) | `customer_address_changed` | `customer` / `customer_id` | null | `{ address_id }` |
| `CustomerAddressRemoved` (reason `removed` **or `evicted`**) | `customer_address_removed` | `customer` / `customer_id` | the reason | `{ address_id }` |
| `CustomerArchived` (L) | `customer_archived` | `customer` / `customer_id` | null | `{}` |

Auto-create, auto name fill, adds and phone adds are not audited (routine). Maps live in `apps/hub/src/customers/audit-map.ts`, statically imported by the customers module so they register before the seal (before the audit-map seal in `lib/boot.ts`; anchor by symbol, `:333` is `registerAuditProjections`); `order_id` (blacklist) fills the audit row's `order_id` column (C2-m11). Offline edits on two devices: last write wins per field (single writer), each audited as above (13 G1 Open).

### 3.9 L slice: tags, notes, birthday, archive (owner Q1; build after the pilot)

| Rule | Detail |
|---|---|
| L-1 | **Tag list** (01a, row A-1): per tenant, `tag_id`, `name` (1–30), `colour` (one of the kit's 8 tag colours), `is_active`, `sort`; owner app page "Customer tags". |
| L-2 | `TagCustomer { customer_id, tag_id }` / `UntagCustomer { customer_id, tag_id }` (`edit-customer`): tag must be active in the snapshot, else `422 CUSTOMER_TAG_INVALID`; already tagged / not tagged → `{ changed: false }`; ≤ 10 tags per customer → `409 CUSTOMER_TAG_LIMIT`. Tags are not contact (shown masked or not). |
| L-3 | `SetCustomerNote { customer_id, note: string(0–500) }` (empty = clear; `edit-customer` + contact visible; `hashOmit: ['note']`). |
| L-4 | `SetCustomerBirthday { customer_id, day: 1–31, month: 1–12, year?: 1900–2100 \| null }` or `{ customer_id, clear: true }` (`edit-customer` + contact visible); invalid date (31 Feb) → `400`. |
| L-5 | `ArchiveCustomer { customer_id, reason: 'privacy_request' \| 'duplicate' \| 'other' }` (permission **`blacklist-customer`**, listed-only: a manager right, one registry permission; OQ-9): projection wipes name, phones (rows deleted, keys freed), addresses, birthday, and **deletes its `customer_texts` rows** (notes, address text, landmarks, entry and lift notes); keeps the id, blacklist entries (reasons, dates) and order links; shows as "Archived customer". Audited `customer_archived`. **Not touched (listed, C2-m8):** the event log (phones and names in `CustomerCreated` / `CustomerPhoneAdded` / `CustomerNameSet`, OQ-4), 02b `orders.phone` / `customer_name` (`order-contact`, desk `bills-today?q=`). A full erasure across those is a later privacy item with 06. **Erased (D5-m6):** 12's per-order address copies (`delivery_texts` address / landmark of this customer's delivery roots) through 12's export `eraseCustomerDeliveryTexts(tx, customer_id)`, wired in task 14 once 12 is built (12 task 12). Until archive is built (after the pilot), those copies follow the normal document retention (owner 13-Q10). ⚠️ Changed by 12r v0.10 (row C-1): also erased are the order's `note`, the `bag_note`, every came-back note, and the numbers and pictures of his door payments. **Refused**, in this order: an open blacklist entry → `409 CUSTOMER_BLACKLISTED`; a delivery not SETTLED / CANCELLED → `409 CUSTOMER_HAS_OPEN_DELIVERY { order_id, reason: 'open' }`; a door payment `unmatched`, money still owed on one, a return of one being asked, or a delivered order whose door payment nobody checked yet → the same with `reason: 'door_payment'`. **Also stays:** the door payment rows (amounts, times, rider), and up to 30 days of riders' trails (12r GH-5). |
| L-6 | Totals (`orders_count`, `last_order_at`, `spent_minor`) on the customer sheet. **`spent_minor` (L)** = Σ (sale invoice totals − credit note totals) of the invoices of the customer's linked orders, read from 05's invoice projection in one statement (05 row at L time, BL-L; billing frozen now) (C2-m14). |

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| Foundation §4.1 | envelope, `stream_type` + `'customer'` (row F-1) | 13's events |
| 00 HPA | `defineCommand` (`hashOmit`), `defineQuery`, `ctx.ids`, `ctx.clock`, guards, URL redaction (row H-1), hub admin page (row H-2) | every command / query |
| 01b | `ctx.directory.resolve(staff_id, permission)` → a `Resolution` (grant + scope) (`auth/staff-directory.ts:316`) | V-1, every command |
| 01d | `AlertRaised` v10 enum (row D-1) | B-6 |
| 02b | `SubmitOrder` (row Q-2); `orders.placed_by`, `orders.phone`, `orders.phone_key`, `orders.placed_at`, `orders.cancelled_at` (V-1, backfill, Q2); `phoneKey` + `parsePhone` (row Q-1) | §3.3, §3.4, §5 |
| 04 | `registerAuditAction`, `AUDIT_ACTIONS` (row AU-1) | §3.8 |
| 05a | listed-only enforcement (row L-1) | B-5 |
| 12 (L) | `eraseCustomerDeliveryTexts(tx, customer_id)` (12 §4.2) | L-5 |
| 12r (⚠️ row C-1) | `eraseCustomerDoorPhotos(ctx, customer_id)`; `orderOfArchivedCustomer(db, order_id)` for the late tap and picture | L-5 |

### 4.2 Exposes (later modules may rely only on these)

| Export (`apps/hub/src/customers/exports.ts` unless noted) | Shape | Reads | For |
|---|---|---|---|
| `linkCustomerAtSubmit(tx, { order_id, phone, customer_name, known? }, ctx)` | `{ customer_id, drafts: EventDraft[] }` (§3.4); `known` = the result of an earlier `customerOfPhone` in the same transaction (12): **absent** = not looked up (the link reads), **`null`** = looked up and none (create without a read), **`{ customer_id, name }`** = found (the name rule uses `name`) | 1 (0 with `known`) | 02b `SubmitOrder` (all types incl. delivery: **12 reuses this one call**, never a second link) |
| `customerOfPhone(tx, phone)` | `{ customer_id, name } \| null` | 1 | 12 (passes it to `linkCustomerAtSubmit` as `known`) |
| `blacklistState(tx, customer_id)` | `{ blacklisted, open_entries, last_at, entries: [{ reason, at }] (newest 5) }` | 1 | 12 G1-11 |
| `savedAddress(tx, customer_id, address_id)` | address row **with its text from `customer_texts`**, or null | 1 | 12 (copy onto the order) |
| `addressDrafts(tx, { customer_id, address_id, label, area_id, area_name, address_text, landmark }, ctx)` | `{ drafts, texts, evicted_address_id, skipped: null \| 'limit' }` — add only (A-5); visibility computed inside from `ctx` (`contactVisible`); at 5 addresses: visible caller → A-3 eviction; **masked caller → `skipped: 'limit'`, no drafts, no throw** (13-Q7, C3-1); `texts` = the `customer_texts` rows the caller writes with `writeCustomerTexts` in the same transaction | 2–3 | 12 submit `save_address` |
| `contactVisible(tx, ctx, customer_id)` | `boolean` (V-1 `branch`, or below `branch` the typed-phone rule does **not** make addresses visible) | 0–1 | 12, 13 commands |
| `blacklistDrafts(tx, { customer_id, entry_id, reason, note, order_id })` | `{ drafts, texts, changed }` — B-1 / B-3 checks; the caller writes `texts` | 2 | 12 came-back; the caller has checked `blacklist-customer` |
| `writeCustomerTexts(tx, texts)` | writes hub-state rows (1 statement per row) | — | 13 commands, 12 |
| `addressUsedDrafts(customer_id, address_id, order_id)` | `EventDraft[]` (`CustomerAddressUsed`) | 0 | 12 dispatch (A-4) |
| `maskCard(card, visibility)` (`@pos/domain`) | masked card (V-2) | 0 | 13's queries (12 shows no contact on its board; D3-n4) |
| Queries `customer-by-phone`, `customer-view`, `customer-search` | §6.2 | — | staff screens |
| Events `packages/events/src/events/customer/*.v1.ts` | §6.1 | — | 06, 07 |
| `phoneKey`, `parsePhone` (appended to the **existing** `@pos/domain/src/phone.ts`, beside 02b DO-4's `phoneNationalDigits` / `phoneQueryMatches`) | `phoneKey(phone): string`; `parsePhone` = the Zod schema of P-1 | — | 02b, 12 |

**Draft order rule (C2-M8):** in any batch, a caller appends 13's drafts in this order: `linkCustomerAtSubmit`'s drafts first (`CustomerCreated` / `CustomerNameSet` / `OrderCustomerLinked`), then `addressDrafts`, then `blacklistDrafts`, then `addressUsedDrafts`. Projections carry no FKs, so a wrong order is a logic bug caught by tests, never a 500.

### 4.3 Changes to other specs (applied on approval; numbers = next free at merge, lead assigns)

| Row | Spec | Change |
|---|---|---|
| **F-1** | Foundation | §4.1 `stream_type` gains **`'customer'`** (stream id = `customer_id`); replayed by 13's projection only. Zod enum only (`packages/events/src/envelope.ts`), no DB CHECK. §6.2 gains 13's codes. |
| **H-1** | 00 HPA | Build H-16 and widen it: `redactQueryToken` (`apps/hub/src/server.ts:379-380`) redacts the query keys **`phone` and `q`** with the code's marker **`[Redacted]`** (HPA test 200's `[redacted]` text is corrected to the code's casing); side effect noted: the desk's `bills-today?q=` search is redacted too (wanted). Test file `apps/hub/test/log-redaction.int.test.ts`. **Gate:** 13's queries do not ship before this. |
| **H-2** | 00 HPA | Hub admin page **Backfill customers** (`/admin/customers/backfill/`, `access-hub-admin`, side-nav under Tools) (owner 13-Q5: in the pilot). |
| **B-1** | 01b | `edit-customer` (group `orders`, scope `branch`, allowed only, not listed-only, not money); `blacklist-customer` (group `orders`, scope `branch`, allowed only, **listed-only**, not money). Defaults (`apps/cloud/src/modules/staff-roles/default-roles.ts`): owner, manager both; cashier `edit-customer`; order_taker, waiter, cook, pass none; rider (12's role, after 12's task 1b) none. Cloud backfill migration + `tenants.directory_version` bump (`0022` pattern). Client strings `perm.edit-customer`, `perm.blacklist-customer` (en, ur). **`MANAGER_EXCLUDED` gains `deliver-orders`** in the same commit; Owner keeps every permission (`[05 #90]` stays green; its hard-coded Manager exclusion list in `apps/cloud/test/default-roles.test.ts:147` gains `deliver-orders`; 12-Q26). **Also adds 12's three keys to the catalogue** (`dispatch-delivery`, `deliver-orders`, `settle-rider-cash`; their scopes per 12 B-1; from this commit Owner holds all three and Manager holds `dispatch-delivery` and `settle-rider-cash` through the existing rules — harmless, no command uses them yet; Cashier and Rider defaults land in 12's task 1b) so the frozen v10 list is real (C3-8). |
| **L-1** | 05a | `LISTED_ONLY_PERMISSIONS` gains `blacklist-customer`; Manager tools gains **Customers** (search → sheet) shown **only to `blacklist-customer` holders on their listed device** (owner 13-Q1, C2-M5). |
| **D-1** | 01d / events | `ALERT_RAISED_PERMISSIONS_V6_V9` = today's `PERMISSIONS`, frozen, used by v6–v9; **`AlertRaised` v10** with the frozen `ALERT_RAISED_PERMISSIONS_V10` (B-6) in `target`, `request.base_permission`, `request.range_permission`; identity upcaster v9 → v10; fixture `AlertRaised.v10.json` (+1 in `fixtures.test.ts`); readers move to V10 (incl. the re-export in `packages/events/src/index.ts` and the upcaster registry): `alerts/raise.ts`, `alerts/targets.ts`, `projections/alerts.ts`, `packages/events/src/alerts.ts`. One v10 for 13 and 12; 12's `AnswerRequest.decision_values` (12 D-1 b) is its own additive change. |
| **Q-1** | 02b | `phoneKey` and the `parsePhone` schema are **appended to the existing** `@pos/domain/src/phone.ts`; `apps/hub/src/orders/phone-key.ts` re-exports; no behaviour, wire or migration change. Q3's key-range search differs from DO-4's last-4 suffix match on purpose: Q3 searches customers by number prefix, DO-4 matches one known phone (C2-m2). |
| **Q-2** | 02b | `SubmitOrder` spreads `linkCustomerAtSubmit`'s drafts into `events` right after `OrderContactSet`, before zone alerts and step 10a, when the order has a phone. **Bound (handler statements, the 02b / 05 convention): +1 read**; the appended events are 2–4 (`OrderCustomerLinked` always; `CustomerCreated` when new; `CustomerNameSet` when filling a name) (C2-M7). |
| **Q-3** | 02b | §6.18b `customer-orders` reads the customer link (any phone of the customer) or `phone_key` for unlinked orders; 2 statements; lands with or after 02b-TK's `customer-orders` build and H-1. |
| **AU-1** | 04 | `AUDIT_ACTIONS` gains `customer_blacklisted`, `customer_blacklist_lifted`, `customer_phone_removed`, `customer_name_changed`, `customer_address_changed`, `customer_address_removed`, `customer_archived` (L); maps in `apps/hub/src/customers/audit-map.ts`. |
| **A-1** | 01a (L) | Cloud `customer_tags`, routes `/v1/admin/customer-tags`, `config_audit`, optional snapshot key `customer_tags`, owner page. |
| **BL-L** | 05 (L) | One read for `spent_minor` (L-6). |

---

## §5. Data model and migrations

Hub migration **one file, number taken at merge** (first free on `8836171`: `0047` — `0046` is 10's; cloud first free `0034`) (hub `user_version` is contiguous: two lanes cannot both take the next number; the second rebases; C2-m12). Projection **`customers`** registered after `orders` in `projections/registry.ts`, with its checkpoint row (00 H-2). **No foreign keys** (§2).

```sql
-- projections (rebuildable from the `customer` stream)
CREATE TABLE customers (
  customer_id       TEXT PRIMARY KEY,
  name              TEXT,
  primary_phone_key TEXT,                        -- NULL only once archived (L)
  created_at        INTEGER NOT NULL,
  blacklist_open    INTEGER NOT NULL DEFAULT 0 CHECK (blacklist_open >= 0),
  archived_at       INTEGER                      -- L
);
CREATE INDEX customers_name ON customers (name COLLATE NOCASE, customer_id) WHERE name IS NOT NULL;   -- Q3 name keyset

CREATE TABLE customer_phones (
  phone_key   TEXT PRIMARY KEY,                  -- C-3; also the Q3 digit keyset
  customer_id TEXT NOT NULL,
  phone       TEXT NOT NULL,
  added_at    INTEGER NOT NULL
);
CREATE INDEX customer_phones_customer ON customer_phones (customer_id);

CREATE TABLE customer_addresses (
  address_id   TEXT PRIMARY KEY,
  customer_id  TEXT NOT NULL,
  label        TEXT NOT NULL CHECK (label IN ('home','office','other')),
  area_id      TEXT,
  area_name    TEXT,
  has_landmark INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER NOT NULL                  -- text and landmark: customer_texts
);
CREATE INDEX customer_addresses_recent ON customer_addresses (customer_id, last_used_at DESC);

CREATE TABLE customer_blacklist (
  entry_id    TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('refused','not_found','wrong_address','fake_order','other')),
  has_note    INTEGER NOT NULL DEFAULT 0,        -- note: customer_texts (entry_id, 'entry_note')
  order_id    TEXT,
  by_staff_id TEXT,
  at          INTEGER NOT NULL,
  lift_id     TEXT,                              -- lift note: customer_texts (lift_id, 'lift_note')
  lifted_at   INTEGER,
  lifted_by   TEXT
);
CREATE INDEX customer_blacklist_customer ON customer_blacklist (customer_id, at DESC);
CREATE UNIQUE INDEX customer_blacklist_open_order ON customer_blacklist (customer_id, order_id)
  WHERE lifted_at IS NULL AND order_id IS NOT NULL;

CREATE TABLE customer_orders (
  order_id    TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  linked_at   INTEGER NOT NULL
);
CREATE INDEX customer_orders_customer ON customer_orders (customer_id);

-- hub state (NOT a projection: never reset by a rebuild, never synced, never logged; the 05 bill_texts pattern)
CREATE TABLE customer_texts (
  subject_id TEXT NOT NULL,                      -- address_id, entry_id, lift_id, or customer_id (customer_note, L)
  field      TEXT NOT NULL CHECK (field IN ('address_text','landmark','entry_note','lift_note','customer_note')),
  text       TEXT NOT NULL,
  PRIMARY KEY (subject_id, field)
);
CREATE TABLE customer_backfill (cursor_ms INTEGER NOT NULL);   -- hub state, one row (§6.1a)
INSERT INTO customer_backfill (cursor_ms) VALUES (0);           -- seeded by the migration (H4-n11)
```

- `blacklist_open`: +1 on `CustomerBlacklisted`; on `CustomerBlacklistLifted`, `blacklist_open - changes()` of the same fold's entry update.
- Last orders and totals order by `orders.placed_at`, never `linked_at`.
- Queries **join `customer_texts` at read time**; projection rows hold no free text, so a reset + replay (test 11) reproduces every projection row exactly, and the texts are untouched.
- An address **replace** overwrites its `customer_texts` rows; a **remove** or eviction deletes them; archive deletes all of a customer's rows.
- **L (later migration):** `customer_tag_links (customer_id, tag_id, PRIMARY KEY (customer_id, tag_id))`; `customers.birth_day`, `birth_month`, `birth_year`.

---

## §6. Commands, events, queries

### 6.1 Commands (staff, `POST /commands/<name>`; #11 hub admin)

**Statement convention (C2-M7):** counts are **handler statements** (reads + hub-state text writes), the 02b / 05 convention; the envelope's event inserts, `processed_commands` and projection folds are not counted (the `statementCounter` tests wrap the handler only).

Common to every staff command:
- `sessionKind: 'device'`; `countsAsActivity: true`; not queueable.
- Script ⊆ F §6.3 rule 4.
- Unknown customer → `404 CUSTOMER_NOT_FOUND { customer_id }`; archived (L) → `409 CUSTOMER_ARCHIVED`.
- `result` never carries contact. Booleans `changed`, `make_primary`, `clear` in payloads / results and `contact_visible`, `blacklisted`, `typed_by_you`, `archived`, `has_*` in query bodies follow the existing pattern (05 / 01d `{ changed }`), an accepted exception to F §6.6's `is_` / `has_` rule (C2-n5).
- Retransmit with the same `command_id` → identical response, `Idempotent-Replay: true`, nothing appended — **even with a different free-text value** (the text is in `hashOmit`; C2-n4).
- Double tap (same client id, same customer, new `command_id`) → `{ changed: false }`; the same id on another customer → its `…_EXISTS` 409 (C2-m3).

| # | Command | Permission | Payload (Zod, strict) | `hashOmit` | Preconditions → result / errors | Events (+ hub-state texts) | Result | Handler statements |
|---|---|---|---|---|---|---|---|---|
| 1 | `CreateCustomer` | `edit-customer` | `{ customer_id: ulid, phone: Phone, name?: string(1–40) }` | `name` | invalid phone → 400 (path `phone`, never echoed); same id owning this key → `{ changed: false }`; key on another → `409 CUSTOMER_PHONE_TAKEN { customer_id }`; id exists without this key → `409 CUSTOMER_ALREADY_EXISTS` | `CustomerCreated { customer_id, name (nullable), phone, source: 'manual', order_id: null }` | `{ customer_id, changed }` | 2 |
| 2 | `SetCustomerName` | `edit-customer` | `{ customer_id, name: string(1–40) }` | `name` | contact masked → `403 { reason: 'contact_masked' }`; same → `{ changed: false }` | `CustomerNameSet { customer_id, name, source: 'manual' }` | `{ changed }` | 2 |
| 3 | `AddCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone, make_primary?: boolean }` | — | own key: `make_primary` and not primary → set, `changed: true`, else `changed: false`; key on another → `409 CUSTOMER_PHONE_TAKEN`; 5 phones → `409 CUSTOMER_PHONE_LIMIT` | `CustomerPhoneAdded` (+ `CustomerPrimaryPhoneSet`) | `{ changed }` | 2 |
| 4 | `RemoveCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone }` | — | contact masked → 403; not on this customer → `404 CUSTOMER_PHONE_NOT_FOUND`; only phone → `409 CUSTOMER_LAST_PHONE` | `CustomerPhoneRemoved` (+ `CustomerPrimaryPhoneSet` for the oldest remaining) | `{ changed: true }` | 2; audit |
| 5 | `SetPrimaryCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone }` | — | contact masked → 403; not on this customer → 404; already primary → `{ changed: false }` | `CustomerPrimaryPhoneSet` | `{ changed }` | 2 |
| 6 | `AddCustomerAddress` | `take-order` | `{ customer_id, address_id: ulid, label?, area_id?, area_name?: ≤ 60, address_text: 1–200, landmark?: ≤ 100 }` | `address_text`, `landmark` | same id on this customer → `{ changed: false }`; on another → `409 CUSTOMER_ADDRESS_EXISTS`; 6th: contact visible → evict (A-3), masked → `409 CUSTOMER_ADDRESS_LIMIT { limit: 5 }` | `CustomerAddressSaved { customer_id, address_id, label, area_id, area_name, has_landmark, mode: 'add' }` (+ `CustomerAddressRemoved { reason: 'evicted' }`) + texts `address_text`, `landmark` | `{ address_id, changed, evicted_address_id }` | 3 + 1–2 text writes (+1 delete on eviction) |
| 7 | `SaveCustomerAddress` (replace) | `edit-customer` | as #6 | as #6 | contact masked → 403 (A-6); not this customer's → `404 CUSTOMER_ADDRESS_NOT_FOUND`; identical → `{ changed: false }` | `CustomerAddressSaved { …, mode: 'replace' }` + texts overwritten | `{ changed }` | 3 + 1–2 text writes; audit |
| 8 | `RemoveCustomerAddress` | `edit-customer` | `{ customer_id, address_id }` | — | contact masked → 403; not this customer's → 404 | `CustomerAddressRemoved { reason: 'removed' }` + texts deleted | `{ changed: true }` | 2 + 1 delete; audit |
| 9 | `BlacklistCustomer` | `blacklist-customer` (listed-only) | `{ customer_id, entry_id: ulid, reason, note?: ≤ 200, order_id? }` | `note` | `other` without note → 400; same `entry_id` on this customer → `{ changed: false }`; on another → `409 CUSTOMER_BLACKLIST_ENTRY_EXISTS`; `order_id` not linked → `422 CUSTOMER_ORDER_MISMATCH`; open entry for this order → `{ changed: false }` (B-3) | `CustomerBlacklisted { customer_id, entry_id, reason, has_note, order_id }` + text `entry_note` | `{ changed, open_entries }` | 3 (+1 text); audit |
| 10 | `LiftCustomerBlacklist` | `blacklist-customer` (listed-only) | `{ customer_id, lift_id: ulid (device-minted), note: string(1–200) }` | `note` | none open → `{ changed: false }`; same `lift_id` again → `{ changed: false }` | `CustomerBlacklistLifted { customer_id, lift_id, entry_ids, has_note: true }` + text `customer_texts (lift_id, 'lift_note')` | `{ changed, lifted }` | 1 + 1 text; audit |
| 11 | `BackfillCustomers` (hub admin `POST /admin/commands/backfill-customers`) | `access-hub-admin` | `{}` | — | §6.1a | §6.1a | `{ created, linked, remaining }` | 3 + 1 cursor write |
| L1 | `TagCustomer` / `UntagCustomer` | `edit-customer` | L-2 | — | L-2 | `CustomerTagged` / `CustomerUntagged` | `{ changed }` | 2 |
| L2 | `SetCustomerNote` | `edit-customer` | L-3 | `note` | contact masked → 403 | `CustomerNoteSet { customer_id, has_note }` + text `customer_note` | `{ changed }` | 2 + 1 |
| L3 | `SetCustomerBirthday` | `edit-customer` | L-4 | — | contact masked → 403 | `CustomerBirthdaySet` | `{ changed }` | 2 |
| L4 | `ArchiveCustomer` | `blacklist-customer` (listed-only) | L-5 | — | already → `{ changed: false }`; ⚠️ Changed by 12r v0.10 (row C-1): `409 CUSTOMER_BLACKLISTED`, `409 CUSTOMER_HAS_OPEN_DELIVERY` | `CustomerArchived { customer_id, reason }` + texts deleted + 12's delivery texts and 12r's door payment numbers and pictures erased (files after the commit) | `{ changed }` | 2 + 4 erases; audit |

### 6.0 Event payloads (v1.1, as built)

All `stream_type: 'customer'`, `stream_id = customer_id`, `schema_version: 1`, strict objects. Times and the acting staff member come from the envelope (`occurred_at`, `actor`). `phone` is the typed digits (`parsePhone`); the projection derives `phone_key` with `phoneKey` — no event carries a key, a mobile number in another form is the same key.

| Event | Payload | Phase |
|---|---|---|
| `CustomerCreated` | `{ customer_id, name: string(1–40) \| null, phone, source: 'manual' \| 'order', order_id: string \| null }` | P |
| `CustomerNameSet` | `{ customer_id, name: string(1–40), source: 'manual' \| 'order' }` | P |
| `CustomerPhoneAdded` | `{ customer_id, phone }` | P |
| `CustomerPhoneRemoved` | `{ customer_id, phone }` (the projection removes `phoneKey(phone)`) | P |
| `CustomerPrimaryPhoneSet` | `{ customer_id, phone }` | P |
| `CustomerAddressSaved` | `{ customer_id, address_id, label: 'home' \| 'office' \| 'other', area_id: string \| null, area_name: string(≤ 60) \| null, has_landmark: boolean, mode: 'add' \| 'replace' }` | P |
| `CustomerAddressRemoved` | `{ customer_id, address_id, reason: 'removed' \| 'evicted' }` | P |
| `CustomerAddressUsed` | `{ customer_id, address_id, order_id }` | P (12) |
| `CustomerBlacklisted` | `{ customer_id, entry_id, reason: 'refused' \| 'not_found' \| 'wrong_address' \| 'fake_order' \| 'other', has_note: boolean, order_id: string \| null }` | P |
| `CustomerBlacklistLifted` | `{ customer_id, lift_id, entry_ids: string[] (≥ 1), has_note: true }` | P |
| `OrderCustomerLinked` | `{ customer_id, order_id }` | P |
| `CustomerTagged` / `CustomerUntagged` | `{ customer_id, tag_id }` | L |
| `CustomerNoteSet` | `{ customer_id, has_note: boolean }` | L |
| `CustomerBirthdaySet` | `{ customer_id, day: 1–31 \| null, month: 1–12 \| null, year: 1900–2100 \| null }` (all null = cleared) | L |
| `CustomerArchived` | `{ customer_id, reason: 'privacy_request' \| 'duplicate' \| 'other' }` | L |

`Phone` = `parsePhone`. Events on `stream_type: 'customer'`, `stream_id = customer_id`, `schema_version: 1`, files `packages/events/src/events/customer/<EventType>.v1.ts`; **L events (`CustomerTagged`, `CustomerUntagged`, `CustomerNoteSet`, `CustomerBirthdaySet`, `CustomerArchived`) are written in §11 step 2 too** (schemas cost nothing, and 06 can sync them). Test fixtures use plain object literals (there is no builder pattern in the repo; C2-m12).

**System events (through exports):** `CustomerCreated` / `CustomerNameSet` (source `order`), `OrderCustomerLinked` (02b submit, backfill); `CustomerAddressSaved` (`mode: 'add'`) / `CustomerAddressRemoved` (evicted) (12 via `addressDrafts`); `CustomerBlacklisted` (12 via `blacklistDrafts`); `CustomerAddressUsed` (12 dispatch).

### 6.1a Backfill (C2-n1, C2-m5)

`BackfillCustomers` links **unlinked orders**:

1. Read (1): up to **200** orders with `phone_key` not null, `cancelled_at` null, no `customer_orders` row, `placed_at >= cursor`, oldest first; `cursor` = the last `placed_at` handled, kept in the one-row hub-state table `customer_backfill (cursor_ms)`, so each call starts where the last ended instead of rescanning.
2. Read (1): the current owner of each distinct key among them.
3. For each order: key owned → `OrderCustomerLinked`; not owned → once per key `CustomerCreated { source: 'order', order_id, phone: the newest order's typed digits in this batch, name: the newest non-null order name in this batch }`, then link. **`CustomerNameSet`** only when the key's owner exists with a null name and the batch has a non-null name (once per key).
4. Read (1): `remaining` = count of unlinked orders with `placed_at >= cursor` (index `orders_placed`).

Bound: ≤ 200 orders → ≤ 200 links + ≤ 200 creates + ≤ 200 name sets = **≤ 600 events** in the worst case, typically ≈ 250. One command = one transaction. A freed key is safe; a customer created at submit after the migration gets its older orders linked; cancelled orders excluded.

### 6.2 Queries (`GET /queries/<name>`)

Common: staff session, `sessionKind: 'device'`; no writes; fixed statements; masking computed **on the hub** (`maskCard`); `phone` and `q` redacted in logged URLs (row H-1; Q1 / Q3 ship only after it).

**`CustomerCard`:**

```json
{
  "customer_id": "01JF0Q8ZK4M2N6P7R9S0T1V2W",
  "contact_visible": false,
  "name": "R•••",
  "phones": [{ "phone": "0300•••••67", "is_primary": true, "typed_by_you": false }],
  "addresses": [{ "address_id": "01JF…", "label": "home", "area_id": "01JE…", "area_name": "Lake City M-1", "address_text": "•••", "landmark": null, "last_used_at": 1764540000000 }],
  "blacklist": { "blacklisted": true, "open_entries": 2, "last_at": 1764300000000, "entries": [{ "reason": "refused", "at": 1764300000000 }, { "reason": "not_found", "at": 1764100000000 }] },
  "tags": [],
  "archived": false
}
```

`contact_visible` = full card (V-1 `branch`). Below `branch`, `name` and the phones with `typed_by_you: true` are in full; the rest masked (V-1, V-2). `tags` empty until L.

| # | Query | Permission | Input | Statements | Response `data` |
|---|---|---|---|---|---|
| Q1 | `customer-by-phone` | **one of** `take-order`, `view-customer-contact`, `edit-customer` (checked in the query handler; 403 otherwise) | `phone` (P-1, else `400` path `phone`, never echoed) | **1** not found; **3** found: (1) key → customer, + below `branch`: the caller's typed phones on linked orders (`json_group_array` over `customer_orders ⨝ orders WHERE placed_by = ?`); (2) phones + addresses `UNION ALL` (≤ 10 rows) with address text `LEFT JOIN customer_texts` (masked per V-2 after the read); (3) newest 5 open blacklist entries. **+1 after L** (tags) (C2-m4) | `{ customer: CustomerCard \| null }`; `countsAsActivity: true` (OQ-8) |
| Q2 | `customer-view` | one of `view-customer-contact`, `edit-customer`, `blacklist-customer` | `customer_id` | **5**: (1) customer + V-1 scope + the caller's typed phones (as Q1 (1); C2-m6); (2) phones + addresses + texts; (3) blacklist history newest **20** with `entry_note` / `lift_note` from `customer_texts` + `COUNT(*) OVER ()`; (4) last **5** linked orders by `placed_at DESC` with window totals (`orders_count`, `last_order_at`); (5) tags (L; none before) | `{ card, blacklist_history: { entries: Entry[], total }, last_orders: OrderRow[], totals: { orders_count, last_order_at, spent_minor: null } }`; `Entry` = `{ entry_id, reason, at, note, order_id, lifted_at, lift_note }` (notes masked unless contact visible); `OrderRow` = `{ order_id, order_type, token, placed_at }`; `404 CUSTOMER_NOT_FOUND` |
| Q3 | `customer-search` | **`blacklist-customer` on a listed device** (owner 13-Q1, C2-M5; checked in the handler with 05a's listed rule) | `q` (2–40, trimmed); `cursor?`, `limit?` (default 25, **max 50**) | **2**: (1) ids — `q` all digits (spaces, `+`, `-` stripped) and ≥ 4 → `DISTINCT customer_id` from `customer_phones` where `phone_key` is in the range of `kp` or of the raw digits (`kp` = `92` + rest when `q` starts with `0`, `92` + `q` when it starts with `3`, else `q`; P-4), keyset `phone_key`; digits < 4 → `400` (path `q`); otherwise name prefix on `customers_name (name COLLATE NOCASE, customer_id)`, keyset `(name, customer_id)` so pages come in name order with no temp sort (C2-m7); archived excluded; (2) primary phone + blacklist counter of the page (one `IN`) | `{ items: [{ customer_id, name, primary_phone, blacklisted, open_entries }] }` + `meta.next_cursor` |

Name search is a **prefix** match (index-backed); contains-match deferred.

---

## §7. Cross-cutting

| Item | Rule | Prevents |
|---|---|---|
| URL redaction | row H-1: `phone`, `q` | phones and names in journald / support bundles |
| `hashOmit` | per command, §6.1 | free text in `processed_commands` and echoes (HPA H-4) |
| Hub-only texts | notes in `customer_texts`, events carry `has_note` | notes in the replicated event log |
| No WS audience | V-5 | contact pushed to sockets |
| Audit ids only | §3.8 | phones in the audit log readable by `view-audit-log` holders |
| Fixed statements | pinned by `statementCounter` | N+1 on the delivery lookup |
| Backfill in chunks | ≤ 200 orders / ≤ 600 events per call (§6.1a) | a long write lock |
| Not built (YAGNI) | rate limits, caching, optimistic concurrency, soft delete beyond L archive | — |

---

## §8. Client contract

| Screen | Build | Behaviour |
|---|---|---|
| **Phone field** (takeaway / parking 02b-TK, Delivery 12) | P | After a valid phone, `customer-by-phone` (debounced 300 ms). Found → chip: name (or masked), red **Blacklisted** badge with the newest dates and reasons when blacklisted, Repeat (02b-TK). Not found → "New customer" (nothing written until Send). |
| **Customer sheet** | P | `customer-view`: phones (add / remove / make primary), addresses (add for everyone with `take-order`; a masked caller at 5 addresses sees "5 addresses saved, ask a manager"; edit / remove only when `contact_visible`; the masked picker shows label + area + last used, owner 13-Q3), blacklist history with **Blacklist** / **Lift** only for `blacklist-customer` on a listed device; every masked field shows **no** edit control (run 1 C-M6). After a command: refetch (no optimistic update). `CUSTOMER_PHONE_TAKEN` → "This number belongs to another customer" + **Open**. |
| **Manager tools → Customers** (05a row L-1) | P | `customer-search` list → sheet; shown only to `blacklist-customer` holders on their listed device (owner Q5, 13-Q1). Cashiers find a customer through the phone field. |
| **Hub admin → Backfill customers** (HPA row H-2) | P | runs #11 to the end. |
| Tags, note, birthday, totals | L | on the sheet. |
| **Archive** (⚠️ 12r v0.10, row C-1) | L | Manager tools → Customers: each found customer has **Archive…**. The confirm names what is erased, what stays (the name and number on old orders and in the hub's log, up to 30 days of riders' trails) and that it cannot be undone; the reason is picked, never prefilled. The customer sheet itself is not built yet. |

Strings: keys `cust.*` and `errors.CUSTOMER_*` in **every language the tenant uses** (D12; the pilot: English and Urdu, RTL; run 1 C-m9). Offline (hub unreachable): the chip shows "Customer info unavailable"; the order still queues (02b), and the link is made when the submit reaches the hub.

---

## §9. Error catalogue additions

| Code | Status | Details | When |
|---|---|---|---|
| `CUSTOMER_NOT_FOUND` | 404 | `{ customer_id }` | unknown id |
| `CUSTOMER_ALREADY_EXISTS` | 409 | `{ customer_id }` | #1 with a used id not owning the key |
| `CUSTOMER_PHONE_TAKEN` | 409 | `{ customer_id }` (the other one) | C-3 |
| `CUSTOMER_PHONE_LIMIT` | 409 | `{ limit }` | > 5 phones |
| `CUSTOMER_PHONE_NOT_FOUND` | 404 | `{}` | #4, #5 |
| `CUSTOMER_LAST_PHONE` | 409 | `{}` | C-2 |
| `CUSTOMER_ADDRESS_NOT_FOUND` | 404 | `{ address_id }` | #7, #8 |
| `CUSTOMER_ADDRESS_EXISTS` | 409 | `{ address_id }` | #6 (id on another customer) |
| `CUSTOMER_ADDRESS_LIMIT` | 409 | `{ limit }` | #6 only, masked caller at 5 (A-3); `addressDrafts` skips instead (A-5a) |
| `CUSTOMER_ORDER_MISMATCH` | 422 | `{ order_id }` | #9 |
| `CUSTOMER_BLACKLIST_ENTRY_EXISTS` | 409 | `{ entry_id }` | #9 (id on another customer) |
| `CUSTOMER_ARCHIVED` | 409 | `{ customer_id }` | edits on an archived customer (L) |
| `CUSTOMER_HAS_OPEN_DELIVERY` | 409 | `{ order_id, reason: 'open' \| 'door_payment' }` | L-5 (⚠️ 12r v0.10 §6.8) |
| `CUSTOMER_BLACKLISTED` | 409 | `{ open_entries }` | L-5 (⚠️ 12r v0.10 §6.8) |
| `CUSTOMER_TAG_INVALID` | 422 | `{ tag_id }` | L-2 |
| `CUSTOMER_TAG_LIMIT` | 409 | `{ limit }` | L-2 |

`403 PERMISSION_DENIED { reason: 'contact_masked' }` reuses the foundation code. Appended to Foundation §6.2 and `@pos/domain/src/errors.ts` (no bump needed).

---

## §10. Tests

Hub integration `apps/hub/test/customers/*.int.test.ts`, SQLite under `TMPDIR=/dev/shm`. Every command also gets the F §6.7 set (happy path, one test per code, retransmit identical with no new events): **test 25** runs the retransmit check over commands 1–11. Files: `apps/hub/test/customers/{commands,addresses,blacklist,queries,backfill,submit-link}.int.test.ts`, `apps/hub/test/log-redaction.int.test.ts`, `packages/events/src/events/alert/alert-raised-v10.test.ts`.

| # | Test |
|---|---|
| 1 | `CreateCustomer` → `CustomerCreated`, rows in `customers` + `customer_phones`; result has no contact; a retransmit with the same `command_id` and a **different `name`** is an `Idempotent-Replay` (hashOmit; C2-n4) |
| 2 | `CreateCustomer` with `0300 1234567` when `+92 300 1234567` exists on another → `409 CUSTOMER_PHONE_TAKEN` with the other id; same `customer_id` + same key (double tap, new `command_id`) → `{ changed: false }`; used id without the key → `409 CUSTOMER_ALREADY_EXISTS` |
| 3 | Two `CreateCustomer` for one phone from two devices, interleaved → one succeeds, the other `409` (C-3) |
| 4 | `SetCustomerName` same value → `{ changed: false }`, 0 events; by a caller with contact masked → `403 contact_masked`; manual name change → audit `customer_name_changed`, detail `{}` |
| 5 | `AddCustomerPhone`: 6th → `409 CUSTOMER_PHONE_LIMIT`; own key → `changed: false`; own key + `make_primary` when not primary → primary set, `changed: true`; other's key → `409` |
| 6 | `RemoveCustomerPhone`: only phone → `409 CUSTOMER_LAST_PHONE`; primary of two → the oldest other becomes primary; the key is free (a new customer can take it); audit `customer_phone_removed` has no phone |
| 7 | `AddCustomerAddress` under `take-order`: text only in `customer_texts`, event has `has_landmark` and `mode: 'add'`, **no audit row**; contact-visible caller's 6th → least recently used evicted, audited `customer_address_removed` (reason `evicted`); **masked caller's 6th → `409 CUSTOMER_ADDRESS_LIMIT`, nothing removed** (13-Q4); same `address_id` again → `{ changed: false }`; on another customer → `409 CUSTOMER_ADDRESS_EXISTS` |
| 8 | `SaveCustomerAddress` / `RemoveCustomerAddress` with contact masked → `403 contact_masked`; another customer's `address_id` → `404 CUSTOMER_ADDRESS_NOT_FOUND`; replace audited `customer_address_changed` (`mode: 'replace'`), remove audited, both `{ address_id }` only; remove deletes the texts |
| 9 | `BlacklistCustomer`: `other` without note → 400; unlinked `order_id` → `422 CUSTOMER_ORDER_MISMATCH`; same `entry_id` again → `{ changed: false }`, on another customer → `409 CUSTOMER_BLACKLIST_ENTRY_EXISTS`; same order twice → `{ changed: false }`; happy → `blacklist_open` 1; the event has `has_note`, the text only in `customer_texts (entry_id, 'entry_note')`; audit detail `{ entry_id, order_id }` |
| 10 | `LiftCustomerBlacklist` lifts all open entries in one event with `lift_id`, counter by `changes()`; the lift note in `customer_texts (lift_id, 'lift_note')` and replayable by its key; **audit row `customer_blacklist_lifted` asserted**; again (or the same `lift_id`) → `{ changed: false }` |
| 11 | Projection reset + replay of a mixed log → identical projection tables; `customer_texts` and `customer_backfill` untouched by the reset |
| 12 | Without `edit-customer` / `blacklist-customer` / `take-order` (per command) → `403`, nothing appended; `blacklist-customer` on an `everyone` device → refused (05a listed-only) |
| 13 | Logged URLs of `customer-by-phone?phone=…` and `customer-search?q=…` contain no digits or name (row H-1) |
| 14 | `[02b row Q-2]` takeaway with a new phone → `CustomerCreated` + `OrderCustomerLinked` in the submit's transaction; known phone → link only; typed name fills an empty name, never overwrites; no phone → no customer events; **with `print_slip: true`** the customer events are in the same appended batch before the slip job; **handler statements +1 pinned** for new / known / known-without-name (C2-M7) |
| 15 | `[02b row Q-2]` a forced failure after the customer drafts rolls back the whole submit |
| 16 | `customer-by-phone` with `view-customer-contact` `branch` → full card; with none → masked (`R•••`, `0300•••••67`, address `•••`, landmark null) and the blacklist block identical, incl. newest 5 `{ reason, at }` |
| 17 | `customer-by-phone` for an `own_tables` holder of a customer linked to their order: name + the phone they typed in full, other phones / addresses masked; a customer not linked to their orders → fully masked |
| 18 | `customer-by-phone` with none of the three permissions → 403; unknown phone → `{ customer: null }` |
| 19 | handler statements: Q1 found 3 / not found 1, Q2 5, Q3 2, `BackfillCustomers` 3 + 1 |
| 20 | `customer-search`: digits ≥ 4 → each customer once even with two matching phones; digits < 4 → 400; letters → name prefix, case-insensitive, pages in name order; keyset stable across an insert (the permission cases are test 34) (C3-6) |
| 21 | exports: `linkCustomerAtSubmit` returns the new id; `addressDrafts` evicts as A-3; `blacklistDrafts` refuses `other` without note and is idempotent per order; `blacklistState` entries newest 5; `addressUsedDrafts` moves the address to the top of Q1; `customerOfPhone` → `{ customer_id, name }` (1 read); `linkCustomerAtSubmit` with `known: null` creates with 0 reads; with `known` found + null stored name + typed name → `CustomerNameSet`, 0 reads; `known` absent → 1 read; `addressDrafts` for a masked caller at 5 → `skipped: 'limit'`, no throw |
| 22 | `BackfillCustomers`: 500 unlinked orders over 150 keys → 3 calls (200, 200, 100) then `{ 0, 0, 0 }`; the cursor advances (no rescan); a customer created at submit after the migration gets its older orders linked; a freed key causes no clash; cancelled orders not linked; ≤ 600 events per call; `CustomerNameSet` once per key when the owner has no name |
| 23 | `[02b row Q-3]` `customer-orders` with a customer's second phone finds visits placed under the first |
| 24 | masking is server-side: the masked body contains no stored digit beyond the first 4 / last 2 (raw JSON assert); always 5 bullets |
| 25 | retransmit of commands 1–11 with the same `command_id` → identical response, `Idempotent-Replay: true`, no new events |
| 26 | `AlertRaised` v10: v6–v9 schemas refuse each of the five new keys; v10 accepts each in `target`, `base_permission`, `range_permission`; v10 **refuses** a key outside its frozen list (a test-only extra permission); a v9 fixture upcasts unchanged (row D-1) |
| 27 | `CUSTOMER_NOT_FOUND` on every command with an unknown id (one parametrised test) |
| 28 | `SetPrimaryCustomerPhone`: happy → primary moved; not on this customer → `404 CUSTOMER_PHONE_NOT_FOUND`; already primary → `{ changed: false }`; contact masked → 403 |
| 29 | `RemoveCustomerPhone` a phone of another customer → `404 CUSTOMER_PHONE_NOT_FOUND` |
| 30 | `customer-view`: full vs masked (entry notes `•••`), the typed-phone rule below `branch`, `404 CUSTOMER_NOT_FOUND`, last orders ordered by `placed_at` after a backfill (C-m1) |
| 31 | `hashOmit` replays for #2, #6, #7, #9, #10: same `command_id`, different text → `Idempotent-Replay` |
| 32 | `customer-by-phone` counts as activity (the session idle clock resets; OQ-8) |
| 33 | an order taker (masked) picks a saved address at delivery intake → the picker body has `address_text: "•••"`, the order still gets the full text (13-Q3; with 12) |
| 34 | `customer-search` without a listed `blacklist-customer` device → 403; `limit` 51 → 400; name pages in name order (13-Q1) |
| 35 | drafts in the wrong order inside a test batch fold without a 500 (no FKs; C2-M8) |
| L2 | (L) `CUSTOMER_ARCHIVED` on an edit of an archived customer; archive deletes the customer's `customer_texts` rows |
| L1 | (L) tag / untag, inactive tag → 422, 11th tag → 409; note / birthday need contact visible; invalid date → 400; archive wipes contact, frees keys, keeps blacklist entries and links, audited |

**Acceptance (decision → tests):**

| Decision | Tests |
|---|---|
| G1-C1 one record, many phones | 1, 2, 3, 5, 6 |
| G1-C2 brand-wide, hub copy | 11; C-5 for 06 |
| G1-C3 auto on first phone order | 14, 15, 22 |
| G1-C4 masked, permissions | 12, 13, 16, 17, 18, 24, 30, 31, 33, 34 |
| G1-C5 tags (L) | L1 |
| G1-C6 same-phone merge only | 3, 6; merge in 06 |
| 12 G1-10 / G1-11 blacklist + history | 9, 10, 16, 21 |
| 12 G1-17 profile (addresses ≤ 5; notes, birthday L) | 7, 8, 21, L1 |
| Owner Q2 / Q3 / Q4 / Q6 / Q7 | 17 / 7, 8 / 12 / 4, 6, 8, 9 / 16 |
| Owner 13-Q1 / Q2 / Q3 / Q4 / Q5 | 34 / 7, 11 / 33 / 7 / 22 |
| Repeat by any phone (OQ-3) | 23 |

---

## §11. Build order (TDD, one task per commit)

1a. **Gate:** HPA H-1 URL redaction `phone`, `q` (test 13) — `apps/hub/src/server.ts`, `apps/hub/test/log-redaction.int.test.ts`.
1b. F-1 `stream_type` `'customer'` — `packages/events/src/envelope.ts`.
1c. §9 codes — `packages/domain/src/errors.ts` + client `errors.*` strings (en, ur).
1d. B-1 permissions + defaults + cloud backfill (+ `directory_version`) + 05a L-1 listed-only — `packages/domain/src/permissions.ts`, `apps/cloud/src/modules/staff-roles/default-roles.ts`, `apps/cloud/src/db/migrations/<next>.sql`, client `perm.*` strings.
1e. D-1 `AlertRaised` v10 + frozen v6–v9 list + readers (test 26) — `packages/events/src/events/alert/AlertRaised.v10.ts`, `packages/events/fixtures/AlertRaised.v10.json`, `packages/events/src/alerts.ts`, `apps/hub/src/alerts/{raise,targets}.ts`, `apps/hub/src/projections/alerts.ts`.
1f. Q-1 `phoneKey` + `parsePhone` appended to `packages/domain/src/phone.ts`; AU-1 audit actions in `packages/domain/src/audit.ts`.
2. Event schemas (P and L) + fixtures (`fixtures.test.ts` count updated) — `packages/events/src/events/customer/*.v1.ts`.
3. Hub migration (projections + `customer_texts` + `customer_backfill`) + projection `apps/hub/src/customers/projection.ts` registered after `orders` (test 11, 35).
4. Audit maps `apps/hub/src/customers/audit-map.ts` (statically imported) — **before** the commands, so tests 4, 6, 8–10 assert audit rows from the start (C2-m10).
5. Commands 1–5 + `visibility.ts` (contact visible) (tests 1–6, 12, 25, 27–29, 31).
6. Commands 6–8 (tests 7, 8).
7. Commands 9–10 (tests 9, 10).
8. Exports + `maskCard` + `writeCustomerTexts` (test 21).
9. 02b Q-2 in `SubmitOrder` (tests 14, 15) — **Cross**.
10. Queries Q1–Q3 (tests 16–20, 24, 30, 32–34).
11. `BackfillCustomers` + HPA H-2 page (test 22).
12. 02b Q-3 `customer-orders` after 02b-TK's build and H-1 (test 23) — **Cross**.
13. Client after a design hand-off (§8).
14. **L:** 01a A-1 tags; L1–L4; L4 calls 12's `eraseCustomerDeliveryTexts` (after 12's task 6; 12 test 56); 05 BL-L `spent_minor` (tests L1, L2).

---

## §12. Done, open questions, deferred, fix map

### 12.1 Definition of Done

Every §10 test exists once with its number and passes in the gate; statement counts pinned; fixtures; §4.3 rows applied with "⚠️ Changed by 13" markers; strings for every tenant language; on the pilot hub `BackfillCustomers` run to the end; manual check: a takeaway with a phone shows the chip on the next order; logged URLs checked for phones.

### 12.1a Endpoint checklist (statements = handler statements, §6.1 convention)

| Endpoint | Kind | Permission | Statements | Tests |
|---|---|---|---|---|
| `create-customer` | command | `edit-customer` | 2 | 1–3, 25 |
| `set-customer-name` | command | `edit-customer` | 2 | 4 |
| `add-customer-phone` | command | `edit-customer` | 2 | 5 |
| `remove-customer-phone` | command | `edit-customer` | 2 | 6 |
| `set-primary-customer-phone` | command | `edit-customer` | 2 | 28 |
| `add-customer-address` | command | `take-order` | 3 + 1–3 texts | 7 |
| `save-customer-address` | command | `edit-customer` | 3 + 1–2 texts | 8 |
| `remove-customer-address` | command | `edit-customer` | 2 + 1 delete | 8 |
| `blacklist-customer` | command | `blacklist-customer` (listed) | 3 + 0–1 text | 9 |
| `lift-customer-blacklist` | command | `blacklist-customer` (listed) | 1 + 1 text | 10 |
| `/admin/commands/backfill-customers` | admin command | `access-hub-admin` | 3 + 1 (≤ 600 events) | 22 |
| `customer-by-phone` | query | `take-order` / `view-customer-contact` / `edit-customer` | 1 or 3 | 16–19 |
| `customer-view` | query | contact / edit / blacklist | 5 | 19, 30 |
| `customer-search` | query | `blacklist-customer` (listed) | 2 | 20, 34 |
| L: tag, untag, note, birthday, archive | commands | §6.1 L1–L4 | 1–2 + 1–4 | L1 |

### 12.2 Decisions (owner)

| # | Question | Decision |
|---|---|---|
| OQ-1 | Phones per customer | 5 |
| OQ-2 | Pakistan-only phone key | country-aware before the first non-PK tenant, with a collision fold (P-3) |
| OQ-3 | `customer-orders` reads the customer record | yes, row Q-3 |
| OQ-4 | Privacy delete with immutable events | archive + projection wipe; log keeps the phone; revisit with 06 |
| OQ-5 | Address save by `take-order` | add only (owner Q3 refines) |
| OQ-6 | Same-phone merge | older id survives, union, audited |
| OQ-7 | `take-order` edits a name at the chip | no; a typed order name fills an empty name only |
| OQ-8 | `customer-by-phone` counts as activity | yes |
| Q1 (run 1) | Tags / notes / birthday | specified now, built L (§3.9) |
| Q2 (run 1) | Order taker sees | name + the phone they typed |
| Q3 (run 1) | `take-order` on saved addresses | add only |
| Q4 (run 1) | Blacklist on the manager's own device | yes, listed-only |
| Q5 (run 1) | Manager tools customer search in the pilot | yes |
| Q6 (run 1) | Audit name / address edits | yes, ids only |
| Q7 (run 1) | Banner shows dates | newest 5 `{ reason, at }` |

| 13-Q1 (run 2) | Customer search | only `blacklist-customer` on a listed device; page ≤ 50 |
| 13-Q2 (run 2) | Address text in events | no: hub-only `customer_texts`; the event says only that an address exists. **For 06:** addresses won't travel to other branches through the event stream; 06 needs its own encrypted copy of `customer_texts` (owner, noted 2026-12-01) |
| 13-Q3 (run 2) | Masked picker for the order taker | yes, label + area + last used |
| 13-Q4 (run 2) | 6th address by a masked caller | refused; eviction only for a visible caller, audited |
| 13-Q5 (run 2) | Backfill + admin page in the pilot | keep |
| 13-Q6 (run 2) | OQ-9 (archive under `blacklist-customer`), OQ-10 (notes out of events) | accepted |
| 13-Q7 (check) | 5 addresses + masked caller + Save at delivery intake | send the order without saving |
| 13-Q8 (check) | came-back blacklist note | kept on both the delivery and the customer entry |
| 13-Q9 (check) | v10 permission list | frozen now, incl. 12's three keys |
| 13-Q10 | delivery address copies before archive exists | normal document retention during the pilot; archive (after the pilot) erases them |

### 12.3 Deferred until needed

Same-phone merge (06); country-aware phone key (before the first non-PK tenant); contains-match search; manual merge (owner: no); loyalty, khata, marketing, auto tags, self-service; cloud customer list (07).

### 12.4 Fix map — hostile run 1 (`docs/reviews/13_v0.2_hostile_run1.md`)

| Finding | Fixed in |
|---|---|
| C-B1 lost §9 / tests 1–15 | §9, §10 tests 1–15 restored and extended |
| C-B2 URL redaction not built, `q` | §2, §7, row H-1, §11 step 1 gate, test 13 |
| C-M1 L slice | §3.9, §6.1 L1–L4, §5 L, row A-1, test L1 (owner Q1) |
| C-M2 Q2 count | §6.2 Q2 listed as 5 (window totals), test 19 |
| C-M3 two-permission command | §3.5 A-5 / A-6, §6.1 #6 / #7 split |
| C-M4 backfill | §5a, test 22 |
| C-M5 scope widening | §3.7 V-1, test 17 (owner Q2) |
| C-M6 blind overwrite | A-6, #7 / #8, §8, test 8 (owner Q3) |
| C-M7 audit mapping | §3.8, row AU-1, tests 6, 9 |
| C-M8 hashOmit | §2, §6.1 column, §7, test 1 |
| C-M9 missing rows | rows H-1, H-2, L-1, B-1 (pass, `directory_version`) |
| C-M10 edits audited | §3.8 (owner Q6), tests 4, 8 |
| C-M11 insertion point / bound | §3.4, row Q-2, test 14 |
| C-M12 exports | §4.2 (`linkCustomerAtSubmit → { customer_id, drafts }`, `addressDrafts`, `blacklistDrafts`), test 21 |
| C-M13 AlertRaised v10 | B-6, row D-1, test 26 |
| C-m1 order by `placed_at` | §5, Q2 |
| C-m2 counter | §5, test 10 |
| C-m3 banner dates | V-3, card shape, test 16 (owner Q7) |
| C-m4 entry id / same order | B-3, #9, unique index, test 9 |
| C-m5 422 | #9, §9 |
| C-m6 edge results | #1, #3, tests 2, 5 |
| C-m7 mask shapes, Entry / OrderRow | V-2, Q2 |
| C-m8 search duplicates, < 4 digits | Q3, test 20 |
| C-m9 pilot leaks | P-4, §8 strings, §5a neutral |
| C-m10 merge audited, 06 notes | C-5 |
| C-m11 Manager tools in pilot | owner Q5, §8, row L-1 |
| C-m12 refold collision | P-3 |
| C-m13 Q-3 dependency | row Q-3, §11 step 11 |
| C-n1 booleans | §6.1 common note |
| C-n2 YAGNI | `CustomersMerged` and `created_source` dropped; totals kept (one window statement, L screen) |
| C-n3 bullets | V-2 |
| C-n4 ULID departure | C-1 |
| C-n5 table layout | §4.2 single table |

### 12.5 Fix map — hostile run 2 (`docs/reviews/13_v0.3_hostile_run2.md`)

| Finding | Fixed in |
|---|---|
| C2-M1 `customer_texts` undefined | §2 hub state, §5 DDL (+ `lift_id`), §6.1 texts column, Q1 / Q2 joins, L-5, test 11 |
| C2-M2 v10 plan | B-6, row D-1, §11 1e, test 26 |
| C2-M3 add vs replace | `CustomerAddressSaved.mode`, §3.8, tests 7, 8 |
| C2-M4 eviction bypass | A-3, #6, `addressDrafts`, `CUSTOMER_ADDRESS_LIMIT`, test 7 (13-Q4) |
| C2-M5 search widened | Q3, row L-1, §8, test 34 (13-Q1) |
| C2-M6 address in events | A-1, §5, #6 / #7 events, 12 consistent (13-Q2) |
| C2-M7 statement convention | §6.1 convention, row Q-2 +1, test 14 |
| C2-M8 FKs + draft order | §2, §5 no FKs, §4.2 draft order rule, test 35 |
| C2-M9 tests | tests 27–34, checklist pointers |
| C2-m1 text writes counted | §6.1 handler statements column |
| C2-m2 phone.ts exists | §4.2, row Q-1 |
| C2-m3 double taps | §6.1 common, #6, #9 |
| C2-m4 Q1 tags | Q1 "+1 after L" |
| C2-m5 backfill NameSet, cursor | §6.1a |
| C2-m6 Q2 typed phones | Q2 (1), V-1, test 30 |
| C2-m7 search keyset | `customers_name (name, customer_id)`, Q3 |
| C2-m8 archive leftovers | L-5 lists untouched stores |
| C2-m9 step 1 split | §11 1a–1f |
| C2-m10 audit before commands | §11 step 4 |
| C2-m11 audit registration | §3.8 |
| C2-m12 small names | §5 migration note, projection name, §6.1 fixtures, §10 files |
| C2-m13 `Resolution` | §4.1 |
| C2-m14 `spent_minor` | L-6, row BL-L |
| C2-m15 backfill in pilot | 13-Q5 keep |
| C2-m16 masked picker | V-1, §8, test 33 (13-Q3) |
| C2-m17 untested items | tests 30, 32 |
| C2-n1 §5a numbering | §6.1a |
| C2-n2 §4.3 / §4.4 | §4.5 renumbered §4.3 |
| C2-n3 marker casing | row H-1 |
| C2-n4 trivial test 1 | test 1, 31 |
| C2-n5 card booleans | §6.1 common |

### 12.6 Fix map — targeted check (`docs/reviews/13_v0.4_targeted_check.md`)

| Finding | Fixed in |
|---|---|
| C3-1 limit refuses a whole order | `addressDrafts` `skipped: 'limit'`, `contactVisible`, A-5a (13-Q7); 12 v0.5 test 4b |
| C3-2 texts never written | 12 v0.5 §3.3 append row, D-4; 12 test 4 |
| C3-3 row #10 regressed | §6.1 row #10 restored; test 10 |
| C3-4 checklist numbers | §12.1a, test 19 |
| C3-5 backfill bound | §7 = §6.1a = checklist (200 / 600) |
| C3-6 test 20 | test 20 |
| C3-7 C-5 dedupe | C-5 (by `address_id`; 06 carries `customer_texts`) |
| C3-8 live v10 list | B-6, rows B-1, D-1, test 26 (13-Q9) |

### 12.7 Re-base notes (2026-12-08, `48e6769`)

| Item | Change |
|---|---|
| Insertion point | `submit-order.ts:347` / `:364` |
| Migration | first free `0042` |
| `customer-orders` | still unbuilt on the base; row Q-3 keeps its "with or after 02b-TK's build" condition |
| `AlertRaised` | still v9 on the base; row D-1's v10 stands |
| 12 contract | `customerOfPhone` shape, `known`, `addressDrafts` counts, A-5a error row, archive erase, Manager exclusion |

### 12.8 Fix map — 12 v0.6 targeted check, 13 part (`docs/reviews/12_v0.6_targeted_check.md`)

| Finding | Fixed in |
|---|---|
| D5-m6 archive erase | L-5 (own sentence, task 14), 13-Q10 retention |
| D5-m7 default grants, `[05 #90]` | B-1 |
| D5-m10 contract tests | test 21 |
| D5-n2 stale base | header row "Base / lane" |
| 12-Q30 | header (conditional approval) |

### 12.9 Fix map — 12 v0.7 re-check, 13 part

| Finding | Fixed in |
|---|---|
| D6-m6 erase wiring | task 14, L4 row, §4.1 row `12 (L)` |
| D6-n2 changelog order | changelog sorted oldest first |

### 12.10 Fix map — 12/13 full hostile run 4, 13 part

| Finding | Fixed in |
|---|---|
| H4-m6 export list | 12 §4.1 (13's §4.2 already exports all of them) |
| H4-m7 / 13-Q11 reason mapping | B-1 |
| 13-Q12 blacklist at the counter | B-1; 12 §8 |
| H4-n9 pointers | §2, §3.8 |
| H4-n10 v10 readers | row D-1 |
| H4-n11 rider default, backfill row | row B-1, §5 |

### 12.11 Base sync — `8836171` (2026-12-18)

| Item | Change |
|---|---|
| Base | header, "Base / lane" |
| Migrations | hub `0047`, cloud `0034` |
| Versions the rows take | header |
| Owner 10 Dec | addresses in English only (changelog) |

