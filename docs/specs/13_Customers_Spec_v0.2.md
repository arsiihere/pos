# 13 Customers — Module Spec

| | |
|---|---|
| Module | 13 Customers: one shared customer record per tenant (phones, saved addresses, blacklist; tags, notes, birthday, totals after the pilot), kept on each hub and linked to orders |
| Version | **v0.2 DRAFT (developer, 2026-12-01), complete; pending hostile review in a fresh session, then owner approval.** v0.1 batch 1 reviewed by the owner ("all rec", 00:31 PKT): OQ-1 – OQ-6 take their Rec (§12.2) |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `2eb9e677`); not redefined here |
| Depends on | Foundation v1.18 (§4.1 envelope, `stream_type`; §6); **00 HPA v1.15** (command registry, `defineCommand`, sessions, `phone` log redaction from v1.13); **01b v1.17** (permission catalogue `packages/domain/src/permissions.ts`, default grants by `default_key`, `view-customer-contact` B-5); **02b v1.0.37** (§3.1 phone rules + `phoneKey` R1, `SubmitOrder` §3.2, `OrderContactSet`, §6.18b `customer-orders`, masked display R3); **04 v1.0.9** (`registerAuditAction`) |
| Read by | **12 Delivery** (find a customer, saved addresses, blacklist, "prepaid only"), 02b (auto-link at submit, `customer-orders`), 06 (cloud copy + same-phone merge), 07 (owner customer list, later) |
| Stories | `docs/stories/13-customers-g1-decisions.md` G1-C1 – G1-C6 + profile fields + pilot cut; `docs/stories/12-g1-decisions.md` G1-10, G1-11, G1-17, G1-18, G1-20 |
| Number | `13` proposed (12 = Delivery; 09 / 10 / 11 taken in the roadmap). **Lead to confirm.** Bump numbers of other specs (§4.5) are "next free at merge", assigned by the lead (05 v1.0.50 and 01d v1.3.17 are taken) |
| Base / lane | `origin/module-02b-tk` @ `2eb9e677`; `lane-05/delivery-spec` |
| Rigor | T2 (CLAUDE.md). The race that exists: two devices (or a submit and a manual add) claiming the same phone; solved by the hub's single writer + a unique key (§3.4), no extra pattern |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-01 | First draft from the G1 decisions. Stops after the first command batch for owner review. |
| v0.2 | 2026-12-01 | Owner "all rec" on OQ-1 – OQ-6 (§12.2 now **Decided**). Adds §6.2 queries (`customer-by-phone`, `customer-view`, `customer-search`) and the masking shape, §7, §8, §10 batch 2 + acceptance table, §11 build order, §12 DoD / checklist / deferred; §4.5 row **Q-3** (02b `customer-orders` reads the customer record, OQ-3); index `customers_name`; P-3 phone key country-aware **before the first non-PK tenant** (OQ-2), not in the pilot. |

---

## §1. Header

### In scope (all specified here; **P** = in the 28 Feb 2027 pilot, **L** = right after the pilot, 12 G1-20)

- **P** A customer record per tenant: name, one or more phones (one primary), each phone on exactly one customer (G1-C1).
- **P** Auto find-or-create from any order with a phone (takeaway, parking, delivery), inside `SubmitOrder` (G1-C3); the order is linked to the customer.
- **P** Manual create and edit by staff with `edit-customer`.
- **P** Saved addresses (≤ 5, most recently used first) for delivery (12).
- **P** Blacklist entries (date, reason, order, who) and lifting them, `blacklist-customer` (G1-10, G1-11).
- **P** Masking: contact shown only with `view-customer-contact` (G1-C4).
- **L** Tags from an owner-defined list (G1-C5), notes, birthday, order totals on screen.
- **L** Cross-branch merge rule on the same phone (G1-C6): **defined here, run by 06** (cloud).

### Out of scope / deferred (§12.3)

Manual merge (G1-C6: owner chose auto on same phone only). Loyalty, khata / credit, marketing messages (SMS / WhatsApp). Auto tags (Regular / Lapsed). Linking dine-in guests (no phone taken at the table). Customer self-service (the customer seeing / editing their profile). The owner's cloud customer list (07). Charge rules that read tags (12 G1-14: area and amount only in v1).

---

## §2. Existing architecture that must not change

- One writer per hub, every write a command → events → projections in one `BEGIN IMMEDIATE` transaction (F §6.3 rule 4, 5). 13 adds commands and a projection; no new write path.
- Events are never updated or deleted (F §4.1, D52). **Consequence:** a phone or name written to an event stays in the hub's log and the cloud replica. This is already true for `OrderContactSet` (02b O17); 13 does not make it worse, and a privacy wipe (§12.2 OQ-4) is a projection-level wipe + a later 06 decision.
- `phone` is redacted from hub request logs (00 HPA v1.13). 13's commands and queries carry phones in bodies and query strings; they are covered by the same redaction (no new rule; §7 in v0.2 lists the field names).
- The phone match key is 02b's `phoneKey` (02b §3.1 R1): computed on the hub, **never sent** in a body, frame or catch-up. 13 keeps that rule for its own tables.
- Permissions are data (01b): 13 adds names to the catalogue and default grants by `default_key`; no role-named behaviour.
- No new dependency, no new top-level folder.

---

## §3. Domain rules

### 3.1 Words

**Customer** = one person (or household) the restaurant knows by phone. **Phone key** = `phoneKey(phone)` (02b §3.1). **Primary phone** = the number shown first and used on slips. **Saved address** = one delivery address of a customer. **Blacklist entry** = one recorded incident (refused, not found, wrong address, fake order, other). A customer is **blacklisted** while at least one entry is not lifted.

### 3.2 Identity and scope (G1-C1, G1-C2)

| Rule | Detail |
|---|---|
| C-1 | `customer_id` = ULID, made by the device (manual create) or the hub (auto-create at submit). Unique across the tenant without coordination, so two hubs never collide on an id. |
| C-2 | A customer has **1 – 5 phones** [ASSUMPTION: 5, §12.2 OQ-1]; exactly one is primary. A customer always has at least one phone. |
| C-3 | **A phone key belongs to at most one customer on a hub** (hub-enforced, `customer_phones` primary key). Adding a phone whose key is already on another customer is refused `409 CUSTOMER_PHONE_TAKEN { customer_id }` (the other customer's id, so the screen can open it; never its name or phone unless the caller sees contact). |
| C-4 | Records are **tenant-wide in meaning, hub-local in storage** (G1-C2): each hub creates and edits its own copy offline; events carry the hub's `branch_id` as every event does. Until 06 exists, a customer made at Lake City is unknown to another branch. |
| C-5 | **Same-phone merge (run by 06, defined here, G1-C6):** when the cloud receives two customers from different hubs whose phone sets share a key, the **older `customer_id`** (ULID order) survives; phones, addresses, blacklist entries and order links of the other are unioned into it; a name / primary conflict keeps the survivor's; an address duplicate (same `address_text` + `area_id`, case- and space-insensitive) is kept once. The merge is one cloud-written event `CustomersMerged { into_customer_id, from_customer_id }` replicated to the hubs, which fold it. **Not built by 13**; 13's projection shape (§5) must make the fold a fixed set of statements (§12.2 OQ-6). In the pilot C-3 makes a merge impossible on one hub. |

### 3.3 Phone validation and key (product, not Pakistan-only)

| Rule | Detail |
|---|---|
| P-1 | A phone is validated exactly as 02b `SubmitOrder` (§3.1: `^\+?[\d\s-]+$`, 10–13 digits, stored as digits only). One validator, exported from `@pos/domain` (§4.5 row Q-1), so 13 and 02b never disagree. |
| P-2 | The key is `phoneKey(phone)`, moved from `apps/hub/src/orders/phone-key.ts` to `@pos/domain/src/phone.ts` **unchanged** (§4.5 row Q-1). |
| P-3 | **Known limit (flagged, not fixed in v0.1):** `phoneKey`'s rules 2, 3, 3a, 3b are Pakistan's (`0` / `92` prefixes). For a tenant in another country they fall through to rule 4 (digits as typed), so `050 123 4567` and `+971 50 123 4567` would be two keys in the UAE. **Decided (OQ-2 Rec):** before the first tenant outside Pakistan, `phoneKey(phone, country_calling_code)` from the tenant's country, as its own spec bump + one hub migration that refolds `orders.phone_key` and `customer_phones`. Not in the pilot (one PK tenant). |

### 3.4 Auto find-or-create at submit (G1-C3; built as a 02b bump, §4.5 row Q-2)

Inside `SubmitOrder`'s transaction, after 02b's checks and only when the order carries a `phone` (takeaway, parking; delivery later):

```
key = phoneKey(phone)
row = SELECT customer_id, name FROM customer_phones JOIN customers … WHERE phone_key = key   -- 1 statement
row is null  → CustomerCreated { customer_id: ids.next(), name: customer_name, phone, source: 'order', order_id }
row found    → if row.name IS NULL and customer_name non-null → CustomerNameSet { customer_id, name: customer_name, source: 'order' }
             → (a typed name never overwrites an existing name: staff often type "bhai" or a nickname)
always       → OrderCustomerLinked { order_id, customer_id }
```

- Silent: no permission beyond `take-order` (the person already typed the phone). No alert. Never refuses the order: if anything in this block throws, it is a bug, not a user error, and the whole submit rolls back as any handler error does (F §6.3 rule 5).
- **A blacklisted customer is not refused here.** Takeaway / parking are paid at the counter; the "prepaid only" rule is delivery's (12 G1-11), read through 13's export (§6.3, v0.2).
- A takeaway **addition** (02b Q-6, `adds_to_order_id`) carries its own contact only (R-34); it is linked only when it has its own phone.
- Statement cost on `SubmitOrder`: **+1** read, + the projection writes of 2 – 3 events (§5). The 02b statement bound for `SubmitOrder` is restated in the row.

### 3.5 Saved addresses (for 12)

| Rule | Detail |
|---|---|
| A-1 | Fields: `label` (`home`, `office`, `other`; default `home`), `area_id` (nullable), `area_name` (nullable, the area's name **as it was** when saved), `address_text` (1 – 200 chars, trimmed, required), `landmark` (≤ 100, nullable). |
| A-2 | `area_id` is **not validated by 13**: areas are per-branch delivery config (12 / 01a) while a customer is tenant-wide, so an area saved at one branch may not exist at another. 12 re-checks the area against the branch config every time it uses an address. `area_name` lets any screen show it without the config. |
| A-3 | At most **5** addresses (story "≤ 5"). Saving a 6th removes the **least recently used** one in the same command (`CustomerAddressRemoved { reason: 'evicted' }`). |
| A-4 | "Recently used" = `last_used_at`, set when saved and when 12 dispatches an order to it (`CustomerAddressUsed`, written through 13's export by 12). Lists are newest-used first. |
| A-5 | Saving with an existing `address_id` replaces that address (`CustomerAddressSaved` is the full new value: one fact, "this address now reads…"); a new `address_id` adds one. `address_id` is device-made (ULID). |

### 3.6 Blacklist (12 G1-10, G1-11)

| Rule | Detail |
|---|---|
| B-1 | An entry: `entry_id`, `reason` ∈ `refused`, `not_found`, `wrong_address`, `fake_order`, `other`; `note` (≤ 200; **required when `other`**); `order_id` (nullable: the order it happened on); `by` = the actor; `at` = hub time. |
| B-2 | **Blacklisted** = ≥ 1 entry with `lifted_at` null. Entries are history and never removed; lifting sets `lifted_at`, `lifted_by`, `lift_note`. |
| B-3 | `LiftCustomerBlacklist` lifts **every** open entry of the customer at once with one required note (a manager clears a person, not an incident). No open entry → `200 { changed: false }`, nothing appended. |
| B-4 | Who: `blacklist-customer` (scope `branch`, `allowed` only; default Owner, Manager). Not a 01d request in v1: the owner's rule is "manager", and the manager does it on their own device. 12's came-back flow calls the same command for the dispatcher **only if** the dispatcher holds the permission; otherwise the dispatcher's screen shows "Ask a manager to blacklist" (12 spec decides the screen; §12.2 OQ-5). |
| B-5 | What blacklisted **means** is the consumer's: 12 = warning + prepaid only, manager override (G1-11). 13 only answers "is this customer blacklisted, with which entries". |
| B-6 | Audited: every `CustomerBlacklisted` and `CustomerBlacklistLifted` gets a 04 audit action (`customer.blacklist`, `customer.blacklist_lift`), so the owner sees who blacklisted whom. |

### 3.7 Privacy (G1-C4)

| Rule | Detail |
|---|---|
| V-1 | Contact = name, phones, addresses, notes, birthday. Shown in full only to a caller holding `view-customer-contact`, with 02b's scope meaning: `branch` = every customer; `my_floors` / `own_tables` = only customers linked to an order **the caller placed** (same as 02b §6.18b). Everyone else gets masked values: name `A•••` (first letter + `•••`), phone `0300•••••67` (first 4 + last 2 of the stored digits), address `•••` + area name only. |
| V-2 | Blacklist **state and reasons** are not contact: anyone who can take a delivery order sees "Blacklisted · refused 2× · last 28 Nov" (12 G1-11 needs it at the order screen). Notes on entries are contact-masked. |
| V-3 | Commands never echo contact in `result` (ids and `changed` only), so a cashier without `view-customer-contact` can still add a phone a customer dictates without then reading the record. |
| V-4 | No WS audience for `customer` events (they carry contact). Screens refetch 13's queries after their own command or on a 12 frame. YAGNI: no screen needs live customer pushes in the pilot. |
| V-5 | Phones never appear in logs (00 HPA redaction, field names in §7 v0.2); error `details` carry ids, never a phone. |

### 3.8 Totals (L; G1-17)

`orders_count`, `spent_minor` (sum of billed totals of linked orders) and `last_order_at` are **computed by the query** from `customer_orders` ⨝ 02b / 05 read models, never stored as typed values and never sent in an event. Defined in §6.2 (v0.2); not shown in the pilot.

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| Foundation §4.1 | envelope, `stream_type` + **`'customer'`** (row F-1) | 13's events |
| 00 HPA | `defineCommand`, `defineQuery`, command registry, `ctx.ids`, `ctx.clock` (hub time), session + permission guard, request-log redaction | every command / query |
| 01b | `ctx.directory.resolve(staff_id, permission)` → scope or null | §3.7 V-1, B-4, every command |
| 02b | `SubmitOrder` handler (calls 13's `linkCustomerAtSubmit`, row Q-2); `orders.placed_by` (V-1 scope); `phoneKey` + phone validator (moved to `@pos/domain`, row Q-1) | §3.3, §3.4 |
| 04 | `registerAuditAction` | B-6 |

### 4.2 Exposes (later modules may rely only on these)

| Export | Shape | For |
|---|---|---|
| `linkCustomerAtSubmit(tx, { order_id, phone, customer_name }, ctx)` (`apps/hub/src/customers/exports.ts`) | `EventDraft[]` (§3.4); 1 read | 02b `SubmitOrder` (row Q-2); 12's delivery submit |
| `customerOfPhone(tx, phone)` | `{ customer_id } \| null`; 1 read | 12 (order screen lookup inside a command) |
| `blacklistState(tx, customer_id)` | `{ blacklisted: boolean, open_entries: number, last_at: number \| null, reasons: Reason[] }`; 1 read | 12 G1-11 (prepaid only), any later consumer |
| `addressUsedDrafts(customer_id, address_id, order_id)` | `EventDraft[]` (`CustomerAddressUsed`); 0 reads (12 has checked the address) | 12 dispatch (A-4) |
| `savedAddress(tx, customer_id, address_id)` | address row or null; 1 read | 12 (copy the address onto the order at submit) |
| Event schemas in `@pos/events/src/events/customer/*` | §6.1 | 06 sync, 07 |
| `phoneKey`, `parsePhone` in `@pos/domain/src/phone.ts` | moved, unchanged | 02b, 12 |

| Queries `customer-by-phone`, `customer-view`, `customer-search` | §6.2 | staff screens (02b takeaway / parking phone field, 12 Delivery, Manager tools) |

### 4.5 Changes to other specs (applied on approval; numbers = next free at merge, lead assigns)

| Row | Spec | Change |
|---|---|---|
| **F-1** | Foundation (next) | §4.1 `stream_type` gains **`'customer'`** (stream id = `customer_id`); replayed by 13's projection only, never by the engine. Zod enum only (`packages/events/src/envelope.ts`), no DB CHECK (as 05 F-1, 08d F-1). §6.2 gains 13's codes (no bump needed for codes). |
| **B-1** | 01b (next) | Catalogue: `edit-customer` (group `orders`, scope `branch`, allowed only), `blacklist-customer` (group `orders`, scope `branch`, allowed only). Default grants by `default_key`: owner and manager both; cashier `edit-customer`; order_taker, waiter, cook none. Running tenants get them by a cloud backfill migration (04 `0013` pattern). Persisted alert permission enums are not touched (neither permission is a request kind). |
| **Q-1** | 02b (next) | `phoneKey` and the phone validator move to `@pos/domain/src/phone.ts`, unchanged; `apps/hub/src/orders/phone-key.ts` re-exports or is deleted; §3.1 points to the new home. No behaviour, wire or migration change. |
| **Q-2** | 02b (next) | §3.2: after the contact step, `SubmitOrder` appends `linkCustomerAtSubmit`'s drafts when the order has a phone (§3.4 here). Statement bound +1 read (+ 13's projection writes). Test: takeaway with a new phone creates + links; with a known phone links only; name rule. 02b §6.18b `customer-orders` unchanged in v1 (it matches on `orders.phone_key`; switching it to the customer record is §12.2 OQ-3). |
| **Q-3** | 02b (next) | §6.18b `customer-orders` (OQ-3 Rec): statement 1 matches orders **linked to the customer** that owns `phoneKey(phone)` (`customer_phones` ⨝ `customer_orders` ⨝ `orders`), so any of a customer's phones finds every visit; an order with a phone but no link (placed before 13's migration) still matches by `orders.phone_key` (`OR`, same statement). `name` = the customer's name, else the newest order name. Statements unchanged (2); scope rule unchanged. Needs the `customer_orders` backfill (§5). |
| **AU-1** | 04 (next) | `registerAuditAction` for `customer.blacklist`, `customer.blacklist_lift`, `customer.phone_remove` (13 registers them; 04 text lists them). |

---

## §5. Data model and migrations

Hub migration **`NNNN_customers.sql`** (next free number at merge; today's last is `0034`). Projections only; the truth is the `customer` stream. A projection checkpoint row like the other hub projections (00 H-2).

```sql
-- 13 §5. All rows are folded from `customer` events (and OrderCustomerLinked); rebuildable by replay.
CREATE TABLE customers (
  customer_id       TEXT PRIMARY KEY,
  name              TEXT,                    -- NULL until someone types one
  primary_phone_key TEXT NOT NULL,
  created_at        INTEGER NOT NULL,        -- recorded_at of CustomerCreated
  created_source    TEXT NOT NULL CHECK (created_source IN ('order','manual')),
  blacklist_open    INTEGER NOT NULL DEFAULT 0 CHECK (blacklist_open >= 0)  -- count of open entries (B-2)
);

CREATE TABLE customer_phones (
  phone_key   TEXT PRIMARY KEY,              -- C-3: one customer per key on this hub
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  phone       TEXT NOT NULL,                 -- digits as typed (display)
  added_at    INTEGER NOT NULL
);
CREATE INDEX customer_phones_customer ON customer_phones (customer_id);         -- phones of a customer (view, C-2 count)

CREATE TABLE customer_addresses (
  address_id   TEXT PRIMARY KEY,
  customer_id  TEXT NOT NULL REFERENCES customers(customer_id),
  label        TEXT NOT NULL CHECK (label IN ('home','office','other')),
  area_id      TEXT,
  area_name    TEXT,
  address_text TEXT NOT NULL,
  landmark     TEXT,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX customer_addresses_recent ON customer_addresses (customer_id, last_used_at DESC);  -- A-3 eviction, A-4 list

CREATE TABLE customer_blacklist (
  entry_id    TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  reason      TEXT NOT NULL CHECK (reason IN ('refused','not_found','wrong_address','fake_order','other')),
  note        TEXT,
  order_id    TEXT,
  by_staff_id TEXT,
  at          INTEGER NOT NULL,
  lifted_at   INTEGER,
  lifted_by   TEXT,
  lift_note   TEXT
);
CREATE INDEX customer_blacklist_customer ON customer_blacklist (customer_id, at DESC);       -- history, open entries (B-3)

CREATE TABLE customer_orders (
  order_id    TEXT PRIMARY KEY,              -- an order links to one customer
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  linked_at   INTEGER NOT NULL
);
CREATE INDEX customer_orders_customer ON customer_orders (customer_id, linked_at DESC);    -- totals, last orders (§3.8)
CREATE INDEX customers_name ON customers (name COLLATE NOCASE) WHERE name IS NOT NULL;      -- customer-search name prefix (§6.2)
```

**Backfill (same migration, Q-3):** none of the event log is rewritten. A one-time **hub boot step after the migration** (13's projection catch-up, 00 H-2 pattern) does not invent events either; instead the first run of a new `BackfillCustomers` admin command (§6.1 #10) turns past phone orders into customers: for each distinct `orders.phone_key` with no `customer_phones` row, oldest order first, it appends `CustomerCreated { source: 'order' }` + `OrderCustomerLinked` for every order of that key, in batches of 500 keys per transaction. Justification: Arif Chatkhara's takeaway orders since 02b-TK already carry phones; without it the first weeks of delivery would see every regular as new.

- `customers.blacklist_open` is a counter kept by the fold (+1 on `CustomerBlacklisted`, set to 0 on `CustomerBlacklistLifted`), so `blacklistState` and every list read it without a `COUNT` (hot path: the delivery order screen). Justification: 12's lookup runs on every phone typed at the Delivery screen.
- No `orders.customer_id` column: the link lives in `customer_orders`, so 02b's `orders` table and its refolds are untouched (fewer cross-spec changes).
- No `tenant_id` column on hub tables (one tenant per hub, as every hub projection).
- **L** tables (`customer_tags`, notes / birthday columns) come with the post-pilot slice in a later migration; not created now (YAGNI: no reader in the pilot).

---

## §6. Commands and events

### 6.1 Batch 1 — commands (staff, `POST /commands/<name>`) and their events

Common to every command in this batch:
- `sessionKind: 'device'` staff session; `countsAsActivity: true`; **not queueable** (a deliberate edit needs its answer; no `X-Queued-At`).
- Script is a subset of F §6.3 rule 4: idempotency → `BEGIN IMMEDIATE` → re-check → permission → preconditions → events + `processed_commands` → `customers` projection → `COMMIT` → respond. No engine call, no WS frame (V-4).
- `customer_id` not found → `404 CUSTOMER_NOT_FOUND { customer_id }`.
- `result` never carries contact (V-3).
- Retransmit with the same `command_id` → identical response, `Idempotent-Replay: true`, nothing appended (F §6.1, D32).

| # | Command | Permission | Payload (Zod, strict) | Preconditions → errors | Events | Result | Statements |
|---|---|---|---|---|---|---|---|
| 1 | `CreateCustomer` | `edit-customer` | `{ customer_id: ulid, phone: Phone, name?: string(1–40, trimmed) }` | phone invalid → `400 VALIDATION_FAILED` (path `phone`, value never echoed); key taken → `409 CUSTOMER_PHONE_TAKEN { customer_id }`; `customer_id` already exists (a different command reusing an id) → `409 CUSTOMER_ALREADY_EXISTS` | `CustomerCreated { customer_id, name: name ?? null, phone, source: 'manual', order_id: null }` | `{ customer_id }` | 2 reads (key, id) + fold |
| 2 | `SetCustomerName` | `edit-customer` | `{ customer_id, name: string(1–40, trimmed) }` | same name → `200 { changed: false }`, nothing appended | `CustomerNameSet { customer_id, name, source: 'manual' }` | `{ changed }` | 1 read + fold |
| 3 | `AddCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone, make_primary?: boolean }` | key on **this** customer → `200 { changed: false }`; key on another → `409 CUSTOMER_PHONE_TAKEN { customer_id: other }`; already 5 phones → `409 CUSTOMER_PHONE_LIMIT { limit: 5 }` | `CustomerPhoneAdded { customer_id, phone }` (+ `CustomerPrimaryPhoneSet { customer_id, phone }` when `make_primary`) | `{ changed }` | 2 reads + fold |
| 4 | `RemoveCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone }` | key not on this customer → `404 CUSTOMER_PHONE_NOT_FOUND`; it is the only phone → `409 CUSTOMER_LAST_PHONE` (C-2) | `CustomerPhoneRemoved { customer_id, phone }`; removing the primary also appends `CustomerPrimaryPhoneSet` for the **oldest remaining** phone (deterministic) | `{ changed: true }` | 1 read + fold; audit `customer.phone_remove` |
| 5 | `SetPrimaryCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone }` | not on this customer → `404 CUSTOMER_PHONE_NOT_FOUND`; already primary → `{ changed: false }` | `CustomerPrimaryPhoneSet { customer_id, phone }` | `{ changed }` | 1 read + fold |
| 6 | `SaveCustomerAddress` | `edit-customer` **or** `take-order` (the person taking a delivery saves the address the customer dictates; §12.2 OQ-5) | `{ customer_id, address_id: ulid, label?: 'home'\|'office'\|'other', area_id?: string\|null, area_name?: string(≤ 60)\|null, address_text: string(1–200, trimmed), landmark?: string(≤ 100)\|null }` | `address_id` on another customer → `404 CUSTOMER_ADDRESS_NOT_FOUND` (never move an address); identical to the stored value → `{ changed: false }`; a new address when 5 exist → evict the least recently used (A-3) | `CustomerAddressSaved { customer_id, address_id, label, area_id, area_name, address_text, landmark }` (+ `CustomerAddressRemoved { customer_id, address_id, reason: 'evicted' }`) | `{ changed, evicted_address_id: string \| null }` | 2 reads + fold |
| 7 | `RemoveCustomerAddress` | `edit-customer` | `{ customer_id, address_id }` | not this customer's → `404 CUSTOMER_ADDRESS_NOT_FOUND` | `CustomerAddressRemoved { customer_id, address_id, reason: 'removed' }` | `{ changed: true }` | 1 read + fold |
| 8 | `BlacklistCustomer` | `blacklist-customer` | `{ customer_id, entry_id: ulid, reason: Reason, note?: string(≤ 200), order_id?: string }` | `reason: 'other'` without `note` → `400 VALIDATION_FAILED` (path `note`); `order_id` given and not linked to this customer → `409 CUSTOMER_ORDER_MISMATCH { order_id }` | `CustomerBlacklisted { customer_id, entry_id, reason, note, order_id }` | `{ customer_id, open_entries }` | 2 reads + fold; audit `customer.blacklist` |
| 9 | `LiftCustomerBlacklist` | `blacklist-customer` | `{ customer_id, note: string(1–200) }` | no open entry → `{ changed: false }` (B-3) | `CustomerBlacklistLifted { customer_id, entry_ids: string[], note }` (one event, every open entry) | `{ changed, lifted: number }` | 1 read + fold; audit `customer.blacklist_lift` |
| 10 | `BackfillCustomers` (**hub admin**: `POST /admin/commands/backfill-customers`, `X-Admin-Session`) | `access-hub-admin` | `{}` | none left → `{ created: 0, remaining: 0 }`, nothing appended | per key (≤ 500 keys, oldest first): `CustomerCreated { source: 'order', order_id: oldest }` + `OrderCustomerLinked` per order of the key; `CustomerNameSet` from the newest non-null order name | `{ created, linked, remaining }`; the admin page repeats the call until `remaining = 0` (one command = one transaction, F §6.3 rule 5) | 3 reads (keys page, orders of those keys, remaining count) + fold |

`Phone` = the shared validator (P-1). `Reason` = the B-1 enum. Ids typed `ulid` are checked as ULIDs.

**System events (no command of 13; appended through exports):**

| Event | Written by | Payload |
|---|---|---|
| `CustomerCreated` (source `order`) | 02b `SubmitOrder` via `linkCustomerAtSubmit` | as #1 with `source: 'order'`, `order_id` |
| `CustomerNameSet` (source `order`) | same | `{ customer_id, name, source: 'order' }` |
| `OrderCustomerLinked` | same | `{ order_id, customer_id }` |
| `CustomerAddressUsed` | 12 dispatch via `addressUsedDrafts` | `{ customer_id, address_id, order_id }` |
| `CustomersMerged` | 06 (cloud), later | `{ into_customer_id, from_customer_id }` — schema reserved, fold in 06 |

All on `stream_type: 'customer'`, `stream_id = customer_id`, `schema_version: 1`, files `packages/events/src/events/customer/<EventType>.v1.ts` (F §6.6). `actor_id` = the staff member (the submitter for system events from `SubmitOrder`).

**Projection fold (`apps/hub/src/customers/projection.ts`):** one statement per event except `CustomerBlacklistLifted` (one `UPDATE … WHERE entry_id IN (…)` + one counter reset = 2) and `CustomerPrimaryPhoneSet` (1: `customers.primary_phone_key`). `CustomerPhoneRemoved` deletes the `customer_phones` row (the key becomes free on this hub; the event history keeps it).


### 6.2 Batch 2 — queries (`GET /queries/<name>`)

Common: staff session, `sessionKind: 'device'`; no transaction, no writes; a fixed number of statements; masked values per §3.7 V-1 computed **in the hub**, never by the client (the client cannot be trusted to hide what it received). `phone` and `q` query values are redacted in logs (§7).

**Masked shape** (`CustomerCard`, shared by the three queries):

```json
{
  "customer_id": "01JF0Q8ZK4M2N6P7R9S0T1V2W",
  "contact_visible": false,
  "name": "R•••",
  "phones": [{ "phone": "0300•••••67", "is_primary": true }],
  "addresses": [{ "address_id": "01JF…", "label": "home", "area_id": "01JE…", "area_name": "Lake City M-1", "address_text": "•••", "landmark": null, "last_used_at": 1764540000000 }],
  "blacklist": { "blacklisted": true, "open_entries": 2, "last_at": 1764300000000, "reasons": ["refused", "not_found"] },
  "created_source": "order"
}
```

With `contact_visible: true` the same keys carry the real values. `reasons` = the distinct reasons of open entries, newest first (V-2: not contact). A phone `0300•••••67` keeps the first 4 and last 2 digits of the stored phone; a phone of < 8 digits shows `•••` + last 2.

| # | Query | Permission | Input | Statements | Response `data` |
|---|---|---|---|---|---|
| Q1 | `customer-by-phone` | **any of** `take-order`, `view-customer-contact`, `edit-customer` (the order screens look up while typing; 403 otherwise) | `phone` (validated as P-1, else `400 VALIDATION_FAILED` path `phone`, never echoed) | **3**: (1) `customer_phones` ⨝ `customers` on `phone_key` + the V-1 scope check as an `EXISTS` on `customer_orders` ⨝ `orders.placed_by` (only when the caller's contact scope is not `branch`); (2) phones + addresses of that customer (`UNION ALL`, ≤ 10 rows); (3) open blacklist reasons. Statements 2–3 run only when (1) found one | `{ customer: CustomerCard \| null }`. `countsAsActivity: true` (a deliberate lookup) |
| Q2 | `customer-view` | `view-customer-contact` **or** `edit-customer` **or** `blacklist-customer` (else 403) | `customer_id` | **5**: card (1–3 as Q1 by id), blacklist history (newest **20** entries + total count), last **5** linked orders (`customer_orders` ⨝ `orders`: `order_id`, `order_type`, `placed_at`, `token`), **totals** (`orders_count`, `spent_minor` = **null until the L slice**, when a 05 row (next 05 number from the cash-desk lead) adds the one statement over 05's closed-bill read model of linked orders, `last_order_at`) | `{ card: CustomerCard, blacklist_history: { entries: Entry[], total }, last_orders: [...], totals: { orders_count, spent_minor, last_order_at } }`; `404 CUSTOMER_NOT_FOUND`. Entry notes masked unless contact visible. **Totals are L** (pilot screens don't show them; the field is returned so the post-pilot screen needs no hub change) |
| Q3 | `customer-search` | `view-customer-contact` at scope **`branch`** (searching by name reveals who exists; else 403) | `q` (2–40 chars, trimmed); `cursor?`, `limit?` (F §6.3: default 50, max 200) | **2**: matches (`q` all digits (spaces / `+` / `-` stripped), ≥ 4 → key prefix `kp` = `92` + rest when `q` starts with `0`, `92` + `q` when it starts with `3`, else `q` (the prefix form of P-2's rules 2 / 3b; country-aware with OQ-2), range `phone_key >= kp AND phone_key < kp || ':'` on the `customer_phones` primary key; otherwise `customers.name` prefix `COLLATE NOCASE` on `customers_name`), keyset by `customer_id`; then phones + blacklist counters of the page (one `IN` statement) | `{ items: [{ customer_id, name, primary_phone, blacklisted, open_entries }] }` + `meta.next_cursor`. Full values (the permission already shows contact) |

Name search is a **prefix** match (index-backed). A contains-match ("…ali…") is deferred (§12.3): a full scan grows with the customer count and the pilot has no need.

### 6.3 Exports — final

As §4.2. Each export runs inside the caller's transaction (`tx`), never opens its own, and is covered by tests 14, 15 and 21.

---

## §7. Cross-cutting (this module only; each item names what it prevents)

| Item | Rule | Prevents |
|---|---|---|
| Log redaction | 00 HPA's request-log redaction covers the body fields `phone`, `name`, `address_text`, `landmark`, `note` of 13's commands and the query keys `phone`, `q` | customer contact in hub logs and support bundles (G1-C4) |
| No WS audience | `customer` events are not broadcast (V-4) | contact pushed to every socket on the floor |
| Permission data, not roles | B-1 grants by `default_key` | role-named behaviour (01b) |
| Fixed statements | every command and query lists its count; the count is pinned by `statementCounter` tests | N+1 on the hot delivery lookup |
| Backfill in chunks | ≤ 500 keys per command | a multi-second write lock at boot on a busy hub |
| Not built (YAGNI) | rate limit (staff-only LAN, already guarded by sessions), caching (SQLite + index is sub-ms), soft delete (archive is L), optimistic concurrency (single writer, edits are rare and whole-field) | — |

---

## §8. Client contract

| Screen | Pilot? | Behaviour |
|---|---|---|
| **Phone field** on takeaway / parking (02b-TK) and Delivery (12) | P | After a valid phone, `customer-by-phone` (debounced 300 ms). Found → a chip under the field: name (or masked), "Blacklisted · 2" red badge when blacklisted, "Repeat" (02b-TK, unchanged), addresses list on Delivery. Not found → "New customer" (nothing written until the order is sent, §3.4). |
| **Customer sheet** (opened from the chip) | P | `customer-view`: phones (add / remove / make primary), addresses (edit / remove), blacklist history with **Blacklist** / **Lift** buttons shown only with `blacklist-customer`; every edit button only with `edit-customer`. Masked text when `contact_visible: false`. After any command: refetch the view (no optimistic update: edits are rare and each needs the hub's answer, e.g. `CUSTOMER_PHONE_TAKEN` → "This number belongs to another customer" with "Open" to that customer). |
| **Customers** in Manager tools (05a context slot) | P | `customer-search` list; opens the sheet. Needed in the pilot so a manager can find and lift a blacklist without an order in hand. |
| Hub admin **Backfill customers** button | P | runs `BackfillCustomers` until `remaining = 0`, shows "N customers made from past orders". |
| Tags, notes, birthday, totals | L | — |

**Errors** → `errors.<code>` strings (en + ur, D12): `errors.CUSTOMER_PHONE_TAKEN` "This number belongs to another customer" / "یہ نمبر کسی اور کسٹمر کا ہے"; the rest in the strings table of the design hand-off. **Urdu RTL** everywhere (owner 2026-11-24); new namespace `cust.*`. **Offline** (hub unreachable): the chip shows "Customer info unavailable"; the order can still be built and is queued by 02b as today (the link is made when the submit reaches the hub).

---

## §10. Tests — batch 2 and acceptance

| # | Test |
|---|---|
| 16 | `customer-by-phone` with `view-customer-contact` `branch` → full card; without → masked (`R•••`, `0300•••••67`, address `•••` + area name); blacklist block identical in both (V-2) |
| 17 | `customer-by-phone` for an `own_tables` holder: full only for a customer linked to an order the caller placed; masked otherwise |
| 18 | `customer-by-phone` with none of the three permissions → 403; unknown phone → `{ customer: null }` with 1 statement |
| 19 | statement counts pinned: Q1 found 3 / not found 1, Q2 5, Q3 2 (`statementCounter`) |
| 20 | `customer-search` digits → phone matches; letters → name prefix, case-insensitive; keyset cursor stable across an insert; without `branch` contact scope → 403 |
| 21 | exports: `blacklistState`, `customerOfPhone`, `savedAddress`, `addressUsedDrafts` (the used address moves to the top of Q1's list) |
| 22 | `BackfillCustomers`: 1 200 past keys → 3 calls (500, 500, 200), `remaining` 700 → 200 → 0; a 4th call → `{ created: 0 }`; orders of a key all linked; newest non-null name used |
| 23 | `[02b row Q-3]` `customer-orders` with a customer's second phone finds visits placed under the first |
| 24 | masking is server-side: the masked response body contains no stored digit beyond the first 4 / last 2 (assert on the raw JSON) |

**Acceptance (story → test):**

| Story / decision | Tests |
|---|---|
| G1-C1 one record, many phones, one customer per phone | 1, 2, 3, 5, 6 |
| G1-C2 brand-wide, hub copy | 11 (rebuild), C-5 defined (06) |
| G1-C3 auto on first phone order | 14, 15, 22 |
| G1-C4 masked by default, permissions | 12, 13, 16, 17, 18, 24 |
| G1-C5 tags | L (not in v0.2 tests) |
| G1-C6 same-phone merge only | C-3 (3, 6); merge itself in 06 |
| 12 G1-10 / G1-11 blacklist, history | 9, 10, 16, 21 |
| 12 G1-17 profile: addresses ≤ 5 | 7, 8, 21 |
| Repeat by any phone (OQ-3) | 23 |

---

## §11. Build order (each item cites its sections; TDD, one task per commit)

1. Spec rows applied: Foundation `stream_type` `'customer'` (F-1); 01b permissions + defaults + cloud backfill migration (B-1); `@pos/domain/src/phone.ts` move (Q-1); 13's codes in `errors.ts` (§9). Files: `packages/events/src/envelope.ts`, `packages/domain/src/{permissions,phone,errors}.ts`, `apps/cloud/src/db/migrations/NNNN_customer_permissions.sql`.
2. Event schemas + fixtures + builders: `packages/events/src/events/customer/*.v1.ts`, `packages/events/fixtures/Customer*.v1.json` (§6.1).
3. Hub migration `NNNN_customers.sql` + projection `apps/hub/src/customers/projection.ts` + checkpoint registration (§5; tests 11).
4. Commands 1–5 (phones, name): `apps/hub/src/customers/commands/*.ts` (§6.1; tests 1–6, 12, 13).
5. Commands 6–7 (addresses) (§3.5; tests 7, 8).
6. Commands 8–9 (blacklist) + audit actions (§3.6, AU-1; tests 9, 10).
7. Exports `apps/hub/src/customers/exports.ts` (§4.2; test 21).
8. 02b row Q-2: `linkCustomerAtSubmit` in `SubmitOrder` (§3.4; tests 14, 15) — **Cross** (02b file).
9. Queries Q1–Q3 + masking `apps/hub/src/customers/queries/*.ts`, `mask.ts` (§6.2; tests 16–20, 24).
10. `BackfillCustomers` admin command (§5 backfill; test 22).
11. 02b row Q-3: `customer-orders` reads the link (test 23) — **Cross**.
12. Client (after a design hand-off for the chip, sheet and Manager tools list): `apps/client/src/features/customers/**` (§8).

---

## §12. Done, open questions, deferred

### 12.1 Definition of Done

Every §10 test exists once with its number in the name and passes in the gate; statement counts pinned; `customer` events have fixtures; §4.5 rows applied to their specs with "⚠️ Changed by 13" markers; the 02b `SubmitOrder` statement bound restated; Urdu strings for every `cust.*` and `errors.CUSTOMER_*` key; on the pilot hub `BackfillCustomers` run once; a manual check that a takeaway with a phone shows the chip on the next order.

### 12.1a Endpoint checklist

| Endpoint | Kind | Permission | Statements | Tests |
|---|---|---|---|---|
| `create-customer` | command | `edit-customer` | 2 + fold | 1–3, 12 |
| `set-customer-name` | command | `edit-customer` | 1 + fold | 4 |
| `add-customer-phone` | command | `edit-customer` | 2 + fold | 5 |
| `remove-customer-phone` | command | `edit-customer` | 1 + fold | 6 |
| `set-primary-customer-phone` | command | `edit-customer` | 1 + fold | 6 |
| `save-customer-address` | command | `edit-customer` or `take-order` | 2 + fold | 7, 8 |
| `remove-customer-address` | command | `edit-customer` | 1 + fold | 8 |
| `blacklist-customer` | command | `blacklist-customer` | 2 + fold | 9 |
| `lift-customer-blacklist` | command | `blacklist-customer` | 1 + fold | 10 |
| `/admin/commands/backfill-customers` | admin command | `access-hub-admin` | 3 + fold | 22 |
| `customer-by-phone` | query | `take-order` / `view-customer-contact` / `edit-customer` | 1 or 3 | 16–19 |
| `customer-view` | query | contact / edit / blacklist | 5 | 16, 19 |
| `customer-search` | query | `view-customer-contact` `branch` | 2 | 20 |

### 12.2 Open questions — **Decided** (owner "all rec", 2026-12-01 00:31 PKT)

| # | Question | Decision |
|---|---|---|
| OQ-1 | Phones per customer | **5** |
| OQ-2 | Phone key is Pakistan-only (P-3) | **Country-aware `phoneKey(phone, country_calling_code)` before the first non-PK tenant**; own bump + refold migration; not in the pilot |
| OQ-3 | `customer-orders` reads the customer record | **Yes**, 02b row Q-3 |
| OQ-4 | Privacy delete with immutable events | **Archive + wipe projection contact, order links anonymised; the event log keeps the phone; revisit with 06.** `ArchiveCustomer` is L |
| OQ-5 | Address save from the order screen by `take-order`; blacklist only `blacklist-customer` | **As drafted** |
| OQ-6 | Same-phone merge keeps the older id, unions everything | **Yes** (06 builds it) |

New, for the hostile review to test (Rec in brackets): OQ-7 is a customer's name editable by `take-order` at the phone chip? [no, `edit-customer` only; the order's typed name still fills an empty name]. OQ-8 should `customer-by-phone` count against the idle clock? [yes, as 02b `customer-orders`].

### 12.3 Deferred until needed

| Item | When |
|---|---|
| Tags (`TagCustomer` / `UntagCustomer`, 01a tag list), notes, birthday, totals on screen, `ArchiveCustomer` | L, right after the pilot |
| Same-phone merge fold `CustomersMerged` | 06 |
| Country-aware phone key | before the first non-PK tenant (OQ-2) |
| Contains-match name search | when a restaurant asks (a full scan, measure first) |
| Manual merge | owner chose not to (G1-C6) |
| Loyalty, khata, marketing messages, auto tags, customer self-service | own modules later |
| Cloud owner customer list | 07 |
