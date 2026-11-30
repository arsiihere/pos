# 13 Customers — Module Spec

| | |
|---|---|
| Module | 13 Customers: one shared customer record per tenant (phones, saved addresses, blacklist; tags, notes, birthday, totals after the pilot), kept on each hub and linked to orders |
| Version | **v0.3 DRAFT (developer, 2026-12-01)** — hostile run 1 (`docs/reviews/13_v0.2_hostile_run1.md`, 2 B / 13 M / 13 m / 5 n) fixed, owner "all rec" on its Q1–Q9 (00:58 PKT) applied. Next: hostile run 2 in a fresh session, then owner approval |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk` @ `2eb9e677`); not redefined here |
| Depends on | Foundation v1.18 (§4.1, §6); **00 HPA v1.15** (command registry `defineCommand` + `hashOmit` H-4, sessions, request-log redaction H-16, hub admin); **01b v1.17** (permission catalogue, `ALLOWED_ONLY_PERMISSIONS`, `DEFAULT_KEYS`, default grants, `view-customer-contact` B-5); **01d v1.3.16** (`AlertRaised` v9, persisted permission enum); **02b v1.0.37** (§3.1 phone rules + `phoneKey` R1, `SubmitOrder` §3.2, `OrderContactSet`, §6.18b `customer-orders`); **04 v1.0.9** (`registerAuditAction`, `AUDIT_ACTIONS`); **05a v1.0.11** (`LISTED_ONLY_PERMISSIONS`, screen tabs, Manager tools) |
| Read by | **12 Delivery** (§4.2 exports), 02b (auto-link at submit, `customer-orders`), 06 (cloud copy + same-phone merge), 07 (owner customer list, later) |
| Stories | `docs/stories/13-customers-g1-decisions.md` G1-C1 – G1-C6, profile fields, pilot cut; `docs/stories/12-g1-decisions.md` G1-10, G1-11, G1-17, G1-18, G1-20; run-1 owner answers (§12.2) |
| Number | `13` proposed (12 = Delivery); lead to confirm. Other specs' bump numbers = next free at merge (05 v1.0.50 and 01d v1.3.17 are taken) |
| Base / lane | `origin/module-02b-tk` @ `2eb9e677`; `lane-05/delivery-spec` |
| Rigor | T2. The race that exists: two writers claiming one phone; closed by the hub's single writer + the `customer_phones` primary key (§3.2 C-3) |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-01 | First draft from the G1 decisions; stopped after batch 1 for owner review. |
| v0.2 | 2026-12-01 | Owner "all rec" on OQ-1 – OQ-6; batch 2 queries, §7, §8, §10–§12. **Lost v0.1's §9 and tests 1–15 by mistake** (run 1 C-B1). |
| v0.3 | 2026-12-01 | **Hostile run 1 fixed** (fix map §12.4) and **owner answers Q1–Q9** applied: §9 and tests 1–15 restored (C-B1); URL redaction of `phone` and `q` as an HPA row and a build gate (C-B2); L slice specified (tags, notes, birthday, archive; C-M1 / Q1); Q2 statements listed (C-M2); `SaveCustomerAddress` split into `AddCustomerAddress` (`take-order`, add only) and `SaveCustomerAddress` (`edit-customer` + contact visible) (C-M3, C-M6 / Q3); backfill driven by unlinked orders (C-M4); below-`branch` scope sees name + the typed phone only (C-M5 / Q2); audit by event type into `AUDIT_ACTIONS`, ids only, name and address edits included (C-M7, C-M10 / Q6); `hashOmit` per command (C-M8); rows for 00 HPA, 05a, 01b fixed (C-M9); insertion point in `SubmitOrder` + numeric bound (C-M11); exports `linkCustomerAtSubmit → { customer_id, drafts }`, `addressDrafts`, `blacklistDrafts` (C-M12); `blacklist-customer` listed-only and in the persisted alert permission enum via `AlertRaised` v10 (C-M13 / Q4); blacklist entries on the card (C-m3 / Q7); every MINOR and NIT. |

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
- **Free text** in command payloads is kept out of `payload_hash`, `processed_commands` and echoes by `hashOmit` (00 HPA H-4; precedent `apps/hub/src/billing/commands/discount.ts:296`). Every 13 command lists its `hashOmit` (§6.1).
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
| C-5 | **Same-phone merge (06 builds it):** when the cloud holds two customers from different hubs sharing a key, the **older `customer_id`** survives; phones, addresses, blacklist entries, tags and order links of the other are unioned into it; the survivor's name and primary win; duplicate addresses (same `address_text` + `area_id`, case- and space-insensitive) kept once. The merge is **audited** (`customers_merged`, G1-C6). **For 06:** a cloud-written merge event must carry the `branch_id` of each receiving hub (a hub folds only its own branch's stream today), and a hub that meets the second record's key before the merge arrives must hold, not throw (the PK clash). 13 reserves no event for it (YAGNI; run 1 C-n2). |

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

- **Insertion point (run 1 C-M11):** the drafts are spread into `SubmitOrder`'s `events` array **right after `OrderContactSet`, before the zone alerts and before step 10a's `ctx.tx.append(events)`** (`apps/hub/src/orders/commands/submit-order.ts:271-297`), so a `takeaway.print_slip` order appends them in the same batch as every other submit event.
- **Bound:** +1 statement (the read above) + the fold of 2–3 events (§6.1 fold counts: `CustomerCreated` 2, `CustomerNameSet` 1, `OrderCustomerLinked` 1) = **+3 or +4** on `SubmitOrder` when a phone is present, +0 without. The 02b row restates the number.
- Silent: no permission beyond the submit's; never refuses the order (a throw here is a bug and rolls the submit back, F §6.3 rule 5).
- A typed name never overwrites a stored name (staff type "bhai" or a nickname).
- **A blacklisted customer is not refused here.** The prepaid-only rule is 12's (G1-11).
- A takeaway addition (02b `adds_to_order_id`) is linked only when it carries its own phone (02b R-34).

### 3.5 Saved addresses

| Rule | Detail |
|---|---|
| A-1 | Fields: `label` (`home`, `office`, `other`; default `home`), `area_id` (nullable), `area_name` (nullable; the area's name as saved), `address_text` (1–200, trimmed), `landmark` (≤ 100, nullable). |
| A-2 | `area_id` is **not validated by 13** (areas are per branch, a customer is tenant-wide). 12 re-checks it against the branch config on every use; `area_name` lets screens show it without config. |
| A-3 | At most **5**. Adding a 6th removes the **least recently used** in the same command (`CustomerAddressRemoved { reason: 'evicted' }`). |
| A-4 | `last_used_at` = when saved, and when 12 dispatches an order to it (`CustomerAddressUsed` through `addressUsedDrafts`). Lists newest-used first. |
| A-5 | **Add** (`AddCustomerAddress`, `take-order`): always a new `address_id`; an `address_id` that already exists → `409 CUSTOMER_ADDRESS_EXISTS`. Whoever takes a delivery can save the address the customer dictates, without being able to read or change the others (owner Q3, run 1 C-M6). |
| A-6 | **Replace / remove** (`SaveCustomerAddress`, `RemoveCustomerAddress`, `edit-customer`): only when the caller's contact is **visible** for this customer (§3.7 V-1 at `branch` scope), else `403 PERMISSION_DENIED { reason: 'contact_masked' }`. No one overwrites what they cannot read. |

### 3.6 Blacklist (12 G1-10, G1-11)

| Rule | Detail |
|---|---|
| B-1 | Entry: `entry_id`, `reason` ∈ `refused`, `not_found`, `wrong_address`, `fake_order`, `other`; `note` (≤ 200; **required when `other`**); `order_id` (nullable, linked to this customer); `by` = actor; `at` = hub time. |
| B-2 | Blacklisted = ≥ 1 entry with `lifted_at` null. Entries are history, never removed. |
| B-3 | **One open entry per (customer, order):** blacklisting the same `order_id` again while its entry is open → `{ changed: false }` (two dispatchers tapping at once; run 1 C-m4). |
| B-4 | `LiftCustomerBlacklist` lifts **every** open entry with one required note. None open → `{ changed: false }`. |
| B-5 | **Who:** `blacklist-customer` — allowed only (`ALLOWED_ONLY_PERMISSIONS`), scope `branch`, and **listed-only**: usable only on a device listed to its holder (05a `LISTED_ONLY_PERMISSIONS`, as `hand-over-unpaid`; owner Q4; row L-1). |
| B-6 | It is also an **answer right**: 12's `blacklisted_cod` request is answered by its holders, so it joins the persisted alert permission enum → `AlertRaised` **v10** with an identity upcaster v9 → v10 (01d row D-1; run 1 C-M13). |
| B-7 | What blacklisted **means** is the consumer's (12: warning + prepaid only, manager override). 13 answers "blacklisted, with which entries". |
| B-8 | Audited (§3.8). |

### 3.7 Privacy (G1-C4; owner Q2, Q7)

| Rule | Detail |
|---|---|
| V-1 | **Who sees what.** `view-customer-contact` at scope **`branch`** → the full card. At `my_floors` / `own_tables` → for a customer linked to an order **the caller placed**: the **name** and **the phone(s) the caller typed on those orders** in full; every other phone, every saved address, notes and birthday masked (run 1 C-M5). Everyone else → everything masked. Delivery shows the address of the order in hand from 12's own copy on the order (12 row C-1 covers the rider slip and the rider app). |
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
| `CustomerAddressSaved` (replace only) | `customer_address_changed` | `customer` / `customer_id` | null | `{ address_id }` |
| `CustomerAddressRemoved` (reason `removed` only) | `customer_address_removed` | `customer` / `customer_id` | null | `{ address_id }` |
| `CustomerArchived` (L) | `customer_archived` | `customer` / `customer_id` | null | `{}` |

Auto-create, auto name fill, adds, evictions and phone adds are not audited (routine). Offline edits on two devices: last write wins per field (single writer), each audited as above (13 G1 Open).

### 3.9 L slice: tags, notes, birthday, archive (owner Q1; build after the pilot)

| Rule | Detail |
|---|---|
| L-1 | **Tag list** (01a, row A-1): per tenant, `tag_id`, `name` (1–30), `colour` (one of the kit's 8 tag colours), `is_active`, `sort`; owner app page "Customer tags". |
| L-2 | `TagCustomer { customer_id, tag_id }` / `UntagCustomer { customer_id, tag_id }` (`edit-customer`): tag must be active in the snapshot, else `422 CUSTOMER_TAG_INVALID`; already tagged / not tagged → `{ changed: false }`; ≤ 10 tags per customer → `409 CUSTOMER_TAG_LIMIT`. Tags are not contact (shown masked or not). |
| L-3 | `SetCustomerNote { customer_id, note: string(0–500) }` (empty = clear; `edit-customer` + contact visible; `hashOmit: ['note']`). |
| L-4 | `SetCustomerBirthday { customer_id, day: 1–31, month: 1–12, year?: 1900–2100 \| null }` or `{ customer_id, clear: true }` (`edit-customer` + contact visible); invalid date (31 Feb) → `400`. |
| L-5 | `ArchiveCustomer { customer_id, reason: 'privacy_request' \| 'duplicate' \| 'other' }` (permission **`blacklist-customer`**, listed-only: a manager right, one registry permission; OQ-9): projection wipes name, phones (rows deleted, keys freed), addresses, notes, birthday; keeps the id, blacklist entries (reasons, dates) and order links; the record shows as "Archived customer". Audited `customer_archived`. The event log keeps what it held (OQ-4). |
| L-6 | Totals (`orders_count`, `last_order_at`, `spent_minor`) on the customer sheet; `spent_minor` via a 05 row at L time (billing frozen now). |

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| Foundation §4.1 | envelope, `stream_type` + `'customer'` (row F-1) | 13's events |
| 00 HPA | `defineCommand` (`hashOmit`), `defineQuery`, `ctx.ids`, `ctx.clock`, guards, URL redaction (row H-1), hub admin page (row H-2) | every command / query |
| 01b | `ctx.directory.resolve(staff_id, permission)` → scope or null | V-1, every command |
| 01d | `AlertRaised` v10 enum (row D-1) | B-6 |
| 02b | `SubmitOrder` (row Q-2); `orders.placed_by`, `orders.phone`, `orders.phone_key`, `orders.placed_at`, `orders.cancelled_at` (V-1, backfill, Q2); `phoneKey` + `parsePhone` (row Q-1) | §3.3, §3.4, §5 |
| 04 | `registerAuditAction`, `AUDIT_ACTIONS` (row AU-1) | §3.8 |
| 05a | listed-only enforcement (row L-1) | B-5 |

### 4.2 Exposes (later modules may rely only on these)

| Export (`apps/hub/src/customers/exports.ts` unless noted) | Shape | Reads | For |
|---|---|---|---|
| `linkCustomerAtSubmit(tx, { order_id, phone, customer_name }, ctx)` | `{ customer_id, drafts: EventDraft[] }` (§3.4) | 1 | 02b `SubmitOrder` (all types incl. delivery: **12 reuses this one call**, never a second link) |
| `customerOfPhone(tx, phone)` | `{ customer_id } \| null` | 1 | 12 |
| `blacklistState(tx, customer_id)` | `{ blacklisted, open_entries, last_at, entries: [{ reason, at }] (newest 5) }` | 1 | 12 G1-11 |
| `savedAddress(tx, customer_id, address_id)` | address row or null | 1 | 12 (copy onto the order) |
| `addressDrafts(tx, { customer_id, address_id, label, area_id, area_name, address_text, landmark })` | `{ drafts, evicted_address_id }` — **add only** (A-5), with A-3 eviction | 2 | 12 submit `save_address` (run 1 C-M12 b) |
| `blacklistDrafts(tx, { customer_id, entry_id, reason, note, order_id, actor })` | `{ drafts, changed }` — B-1 / B-3 checks, the counter and the audit come from the events | 2 | 12 came-back (run 1 C-M12 c); the caller has checked `blacklist-customer` |
| `addressUsedDrafts(customer_id, address_id, order_id)` | `EventDraft[]` (`CustomerAddressUsed`) | 0 | 12 dispatch (A-4) |
| `maskCard(card, visibility)` (`@pos/domain`) | masked card (V-2) | 0 | 12 board / slips choose what to show |
| Queries `customer-by-phone`, `customer-view`, `customer-search` | §6.2 | — | staff screens |
| Events `packages/events/src/events/customer/*.v1.ts` | §6.1 | — | 06, 07 |
| `phoneKey`, `parsePhone` (`@pos/domain/src/phone.ts`) | moved, unchanged | — | 02b, 12 |

### 4.5 Changes to other specs (applied on approval; numbers = next free at merge, lead assigns)

| Row | Spec | Change |
|---|---|---|
| **F-1** | Foundation | §4.1 `stream_type` gains **`'customer'`** (stream id = `customer_id`); replayed by 13's projection only. Zod enum only (`packages/events/src/envelope.ts`), no DB CHECK (as 05 F-1, 08d F-1). §6.2 gains 13's codes (no bump needed for codes). |
| **H-1** | 00 HPA | **Build H-16 now and widen it:** `redactQueryToken` (`apps/hub/src/server.ts:379-380`) redacts the query keys **`phone` and `q`** as it does `t`; tests as HPA #200 for both keys. **Gate:** 13's queries do not ship before this (§11 step 1). (run 1 C-B2) |
| **H-2** | 00 HPA | Hub admin page **Backfill customers** (`/admin/customers/backfill/`, `access-hub-admin`, side-nav under Tools): runs `BackfillCustomers` until `remaining = 0`, shows "N customers made from past orders". (run 1 C-M9 a) |
| **B-1** | 01b | Catalogue: `edit-customer` (group `orders`, scope `branch`, **allowed only**, not listed-only, not money); `blacklist-customer` (group `orders`, scope `branch`, **allowed only**, **listed-only**, not money). Defaults by `default_key`: owner, manager both; cashier `edit-customer`; order_taker, waiter, cook, **pass** none (and 12's `rider` none). Running tenants get them by a cloud backfill migration that also bumps `tenants.directory_version` (the `0022_takeaway_role_grants.sql` pattern). (run 1 C-M9 c) |
| **L-1** | 05a | `LISTED_ONLY_PERMISSIONS` gains `blacklist-customer` (owner Q4); Manager tools gains a **Customers** entry (search → customer sheet) shown to `view-customer-contact` at `branch`. (run 1 C-M9 b) |
| **D-1** | 01d | `AlertRaised` **v10**: the persisted permission enums (`request.base_permission`, `range_permission`) gain `blacklist-customer` (12 `blacklisted_cod` answer right); identity upcaster v9 → v10; fixtures. One v10 for 13 and 12 together (12 row D-1 points here). (run 1 C-M13) |
| **Q-1** | 02b | `phoneKey` and the phone validator move to `@pos/domain/src/phone.ts` (`phoneKey`, `parsePhone`), unchanged; `apps/hub/src/orders/phone-key.ts` re-exports; §3.1 points to the new home. No behaviour, wire or migration change. |
| **Q-2** | 02b | §3.2: `SubmitOrder` spreads `linkCustomerAtSubmit`'s drafts into `events` right after `OrderContactSet` (before zone alerts, before step 10a), when the order has a phone; statement bound +3 / +4 (§3.4). Tests 14, 15 (incl. `print_slip: true`). |
| **Q-3** | 02b | §6.18b `customer-orders`: statement 1 matches orders **linked to the customer** that owns `phoneKey(phone)` (`customer_phones` ⨝ `customer_orders` ⨝ `orders`) **or** orders with that `phone_key` and no link; `name` = the customer's name, else the newest order name; statements unchanged (2). **Lands with or after 02b-TK's `customer-orders` build** (not built on `module-02b-tk`; run 1 C-m13) and after H-1. |
| **AU-1** | 04 | `AUDIT_ACTIONS` gains `customer_blacklisted`, `customer_blacklist_lifted`, `customer_phone_removed`, `customer_name_changed`, `customer_address_changed`, `customer_address_removed`, `customer_archived` (L); 13 registers the maps of §3.8 at boot, before the seal. |
| **A-1** | 01a (L) | Cloud `customer_tags` (tenant: `tag_id`, `name`, `colour`, `is_active`, `sort`), routes under `/v1/admin/customer-tags`, `config_audit` entity, optional snapshot key `customer_tags` (R29 additive), owner app page. |

---

## §5. Data model and migrations

Hub migration **`NNNN_customers.sql`** (next free at merge; last today `0034`). Projections only; rebuildable from the `customer` stream; a projection checkpoint row as the other hub projections (00 H-2).

```sql
CREATE TABLE customers (
  customer_id       TEXT PRIMARY KEY,
  name              TEXT,                       -- NULL until someone types one
  primary_phone_key TEXT,                       -- NULL only once archived (L)
  created_at        INTEGER NOT NULL,
  blacklist_open    INTEGER NOT NULL DEFAULT 0 CHECK (blacklist_open >= 0),
  archived_at       INTEGER                      -- L
);
CREATE INDEX customers_name ON customers (name COLLATE NOCASE) WHERE name IS NOT NULL;      -- Q3 name prefix

CREATE TABLE customer_phones (
  phone_key   TEXT PRIMARY KEY,                -- C-3
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  phone       TEXT NOT NULL,                    -- digits as typed (display)
  added_at    INTEGER NOT NULL
);
CREATE INDEX customer_phones_customer ON customer_phones (customer_id);                      -- card, C-2 count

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
CREATE INDEX customer_addresses_recent ON customer_addresses (customer_id, last_used_at DESC); -- A-3, A-4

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
CREATE INDEX customer_blacklist_customer ON customer_blacklist (customer_id, at DESC);         -- history, card entries
CREATE UNIQUE INDEX customer_blacklist_open_order ON customer_blacklist (customer_id, order_id)
  WHERE lifted_at IS NULL AND order_id IS NOT NULL;                                            -- B-3

CREATE TABLE customer_orders (
  order_id    TEXT PRIMARY KEY,                -- an order links to one customer
  customer_id TEXT NOT NULL REFERENCES customers(customer_id),
  linked_at   INTEGER NOT NULL
);
CREATE INDEX customer_orders_customer ON customer_orders (customer_id);                        -- Q2 last orders, V-1 scope
```

- `blacklist_open` is folded: +1 on `CustomerBlacklisted`; on `CustomerBlacklistLifted` `blacklist_open = blacklist_open - changes()` of the same fold's entry update (run 1 C-m2), so entries another hub adds later (06) keep the counter right.
- Last orders and totals order by **`orders.placed_at`**, never `linked_at` (a backfill links many orders at one time; run 1 C-m1).
- No `orders.customer_id` column: 02b's `orders` and its refolds stay untouched.
- **L (later migration):** `customer_tag_links (customer_id, tag_id, PRIMARY KEY (customer_id, tag_id))`; `customers.note TEXT`, `customers.birth_day`, `birth_month`, `birth_year INTEGER`.

---

## §6. Commands, events, queries

### 6.1 Commands (staff, `POST /commands/<name>`; #10 hub admin)

Common to every staff command:
- `sessionKind: 'device'`; `countsAsActivity: true`; **not queueable** (each needs its answer).
- Script ⊆ F §6.3 rule 4: idempotency → `BEGIN IMMEDIATE` → re-check → permission → preconditions → events + `processed_commands` → fold → `COMMIT` → respond. No engine call, no WS frame.
- Unknown customer → `404 CUSTOMER_NOT_FOUND { customer_id }`. An archived customer (L) → `409 CUSTOMER_ARCHIVED` for every edit.
- `result` never carries contact (V-4). `changed` follows the existing `{ changed }` result pattern (05 / 01d), an accepted exception to F §6.6's `is_` / `has_` rule (run 1 C-n1); payload flags `make_primary`, `clear` likewise.
- Retransmit with the same `command_id` → identical response, `Idempotent-Replay: true`, nothing appended (D32).
- "+ fold" = the fold statements of the events written (§6.1 table at the end).

| # | Command | Permission | Payload (Zod, strict) | `hashOmit` | Preconditions → result / errors | Events | Result | Statements |
|---|---|---|---|---|---|---|---|---|
| 1 | `CreateCustomer` | `edit-customer` | `{ customer_id: ulid, phone: Phone, name?: string(1–40, trimmed) }` | `name` | invalid phone → `400 VALIDATION_FAILED` (path `phone`, value never echoed); `customer_id` exists **and owns this key** → `{ changed: false }` (double tap; run 1 C-m6 b); key owned by another → `409 CUSTOMER_PHONE_TAKEN { customer_id }`; `customer_id` exists without this key → `409 CUSTOMER_ALREADY_EXISTS { customer_id }` | `CustomerCreated { customer_id, name, phone, source: 'manual', order_id: null }` | `{ customer_id, changed }` | 2 reads + fold 2 |
| 2 | `SetCustomerName` | `edit-customer` | `{ customer_id, name: string(1–40, trimmed) }` | `name` | contact masked for the caller → `403 PERMISSION_DENIED { reason: 'contact_masked' }`; same name → `{ changed: false }` | `CustomerNameSet { customer_id, name, source: 'manual' }` | `{ changed }` | 2 reads + fold 1 |
| 3 | `AddCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone, make_primary?: boolean }` | — | key already on this customer: `make_primary` and not primary → sets primary, `{ changed: true }`, else `{ changed: false }` (run 1 C-m6 a); key on another → `409 CUSTOMER_PHONE_TAKEN`; 5 phones → `409 CUSTOMER_PHONE_LIMIT { limit: 5 }` | `CustomerPhoneAdded { customer_id, phone }` (+ `CustomerPrimaryPhoneSet { customer_id, phone }`) | `{ changed }` | 2 reads + fold 1–2 |
| 4 | `RemoveCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone }` | — | contact masked → 403 (as #2); key not on this customer → `404 CUSTOMER_PHONE_NOT_FOUND`; only phone → `409 CUSTOMER_LAST_PHONE` | `CustomerPhoneRemoved { customer_id, phone }` (+ `CustomerPrimaryPhoneSet` for the **oldest remaining** phone when the primary is removed) | `{ changed: true }` | 2 reads + fold 1–2; audit |
| 5 | `SetPrimaryCustomerPhone` | `edit-customer` | `{ customer_id, phone: Phone }` | — | contact masked → 403; not on this customer → 404 `CUSTOMER_PHONE_NOT_FOUND`; already primary → `{ changed: false }` | `CustomerPrimaryPhoneSet { customer_id, phone }` | `{ changed }` | 2 reads + fold 1 |
| 6 | `AddCustomerAddress` | **`take-order`** | `{ customer_id, address_id: ulid, label?, area_id?: string\|null, area_name?: string(≤ 60)\|null, address_text: string(1–200), landmark?: string(≤ 100)\|null }` | `address_text`, `landmark` | `address_id` exists (any customer) → `409 CUSTOMER_ADDRESS_EXISTS { address_id }`; 6th → evict (A-3) | `CustomerAddressSaved { customer_id, address_id, label, area_id, area_name, address_text, landmark }` (+ `CustomerAddressRemoved { reason: 'evicted' }`) | `{ address_id, evicted_address_id }` | 2 reads + fold 1–2 |
| 7 | `SaveCustomerAddress` (replace) | `edit-customer` | as #6 | as #6 | contact masked → `403 { reason: 'contact_masked' }` (A-6); `address_id` not this customer's → `404 CUSTOMER_ADDRESS_NOT_FOUND`; identical → `{ changed: false }` | `CustomerAddressSaved` | `{ changed }` | 2 reads + fold 1; audit |
| 8 | `RemoveCustomerAddress` | `edit-customer` | `{ customer_id, address_id }` | — | contact masked → 403; not this customer's → 404 | `CustomerAddressRemoved { customer_id, address_id, reason: 'removed' }` | `{ changed: true }` | 2 reads + fold 1; audit |
| 9 | `BlacklistCustomer` | `blacklist-customer` (listed-only) | `{ customer_id, entry_id: ulid, reason: Reason, note?: string(≤ 200), order_id?: string }` | `note` | `other` without note → `400` (path `note`); `entry_id` exists → `409 CUSTOMER_BLACKLIST_ENTRY_EXISTS`; `order_id` not linked to this customer → `422 CUSTOMER_ORDER_MISMATCH { order_id }` (run 1 C-m5); open entry for this order → `{ changed: false }` (B-3) | `CustomerBlacklisted { customer_id, entry_id, reason, has_note, order_id }`; note text in `customer_blacklist.note` via the fold of the **hub-only** `customer_texts` write (as 05 `bill_texts`, below) | `{ changed, open_entries }` | 3 reads + fold 2; audit |
| 10 | `LiftCustomerBlacklist` | `blacklist-customer` (listed-only) | `{ customer_id, note: string(1–200) }` | `note` | none open → `{ changed: false }` | `CustomerBlacklistLifted { customer_id, entry_ids, has_note }` | `{ changed, lifted }` | 1 read + fold 2; audit |
| 11 | `BackfillCustomers` (hub admin `POST /admin/commands/backfill-customers`, `X-Admin-Session`) | `access-hub-admin` | `{}` | — | §5a; nothing left → `{ linked: 0, created: 0, remaining: 0 }` | `CustomerCreated` / `CustomerNameSet` / `OrderCustomerLinked` | `{ created, linked, remaining }` | 3 reads + fold ≤ 500 events |
| L1 | `TagCustomer` / `UntagCustomer` | `edit-customer` | §3.9 L-2 | — | L-2 | `CustomerTagged` / `CustomerUntagged { customer_id, tag_id }` | `{ changed }` | 2 reads + fold 1 |
| L2 | `SetCustomerNote` | `edit-customer` | L-3 | `note` | contact masked → 403 | `CustomerNoteSet { customer_id, has_note }` (text in `customer_texts`) | `{ changed }` | 2 reads + fold 1 |
| L3 | `SetCustomerBirthday` | `edit-customer` | L-4 | — | contact masked → 403 | `CustomerBirthdaySet { customer_id, day, month, year }` (all null = cleared) | `{ changed }` | 2 reads + fold 1 |
| L4 | `ArchiveCustomer` | `blacklist-customer` (listed-only) | L-5 | — | already archived → `{ changed: false }` | `CustomerArchived { customer_id, reason }` | `{ changed }` | 1 read + fold 4; audit |

`Phone` = `parsePhone` (P-1). `Reason` = B-1 enum. Free-text notes are not in events: the event carries `has_note`, the text goes to a hub-only table **`customer_texts (text_id, customer_id, kind, text)`** written in the same transaction (05's `bill_texts` pattern, H3-5); the blacklist note and lift note are read from it by Q2. (So the event log keeps no note; the phone and name still are in `CustomerCreated` / `CustomerPhoneAdded` / `CustomerNameSet`, as `OrderContactSet` today.)

**System events (no 13 command; written through exports):**

| Event | Written by | Payload |
|---|---|---|
| `CustomerCreated` (source `order`) | 02b `SubmitOrder` / backfill | `{ customer_id, name, phone, source: 'order', order_id }` |
| `CustomerNameSet` (source `order`) | same | `{ customer_id, name, source: 'order' }` |
| `OrderCustomerLinked` | same | `{ order_id, customer_id }` |
| `CustomerAddressSaved` / `CustomerAddressRemoved` (evicted) | 12 submit via `addressDrafts` | as #6 |
| `CustomerBlacklisted` | 12 came-back via `blacklistDrafts` | as #9 |
| `CustomerAddressUsed` | 12 dispatch via `addressUsedDrafts` | `{ customer_id, address_id, order_id }` |

All on `stream_type: 'customer'`, `stream_id = customer_id`, `schema_version: 1`, files `packages/events/src/events/customer/<EventType>.v1.ts`. `actor_id` = the staff member (the submitter for system events).

**Fold statements:** `CustomerCreated` 2 (customer + phone), `CustomerPhoneAdded` 1, `CustomerPhoneRemoved` 1, `CustomerPrimaryPhoneSet` 1, `CustomerNameSet` 1, `CustomerAddressSaved` 1 (upsert), `CustomerAddressRemoved` 1, `CustomerAddressUsed` 1, `CustomerBlacklisted` 2 (entry + counter), `CustomerBlacklistLifted` 2 (entries + counter by `changes()`), `OrderCustomerLinked` 1, L: tag 1, note 1, birthday 1, archive 4 (customer, phones, addresses, tags).

### 5a. Backfill (run 1 C-M4)

`BackfillCustomers` links **unlinked orders**, not unclaimed keys:

1. Read (1): up to **250** orders with `phone_key` not null, `cancelled_at` null, and no `customer_orders` row (`LEFT JOIN … IS NULL`), oldest `placed_at` first.
2. Read (1): the current owner of each distinct key among them (`customer_phones`).
3. For each order in order: key owned → `OrderCustomerLinked` to the owner; not owned → `CustomerCreated { source: 'order', order_id, phone: the newest order's typed digits for that key in this batch, name: the newest non-null order name in this batch }` once per key, then link.
4. Read (1): count of unlinked orders left → `remaining`.

≤ 250 orders → ≤ 500 events per call (one command = one transaction, F §6.3 rule 5; short write lock). A key freed by `RemoveCustomerPhone` after its orders were linked is safe (only unlinked orders are read). A customer created at submit after the migration still gets their past orders linked (they are unlinked). Cancelled orders are excluded (as 02b §6.18b).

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
| Q1 | `customer-by-phone` | **one of** `take-order`, `view-customer-contact`, `edit-customer` (a query may check in its handler; queries have no registry single-permission rule; 403 otherwise) | `phone` (P-1, else `400` path `phone`, never echoed) | **1** when not found; **3** when found: (1) key → customer (+ when the caller's contact scope is below `branch`: the caller's typed phones on linked orders, as a correlated `EXISTS` / `json_group_array` over `customer_orders ⨝ orders WHERE placed_by = ?`); (2) phones + addresses `UNION ALL` (≤ 10 rows); (3) newest 5 open blacklist entries | `{ customer: CustomerCard \| null }`; `countsAsActivity: true` (OQ-8) |
| Q2 | `customer-view` | one of `view-customer-contact`, `edit-customer`, `blacklist-customer` | `customer_id` | **5**: (1) customer + V-1 scope check; (2) phones + addresses; (3) blacklist history newest **20** entries with notes from `customer_texts` + `COUNT(*) OVER ()` as total; (4) last **5** linked orders with window totals (`COUNT(*) OVER ()` = `orders_count`, `MAX(placed_at) OVER ()` = `last_order_at`) over `customer_orders ⨝ orders` ordered by `placed_at DESC`; (5) tags (L; returns none before) — run 1 C-M2 | `{ card, blacklist_history: { entries: Entry[], total }, last_orders: OrderRow[], totals: { orders_count, last_order_at, spent_minor: null } }`. `Entry` = `{ entry_id, reason, at, note, order_id, lifted_at, lift_note }` (notes masked unless contact visible); `OrderRow` = `{ order_id, order_type, token, placed_at }`. `404 CUSTOMER_NOT_FOUND` |
| Q3 | `customer-search` | `view-customer-contact` at **`branch`** | `q` (2–40, trimmed); `cursor?`, `limit?` (default 50, max 200) | **2**: (1) ids: `q` all digits (spaces, `+`, `-` stripped) and **≥ 4** → `DISTINCT customer_id` from `customer_phones` where `phone_key` in the range of `kp` **or** of the raw digits (`kp` = `92` + rest when `q` starts with `0`, `92` + `q` when it starts with `3`, else `q`; P-4) on the primary key; digits **< 4** → `400 VALIDATION_FAILED` (path `q`); otherwise name prefix `COLLATE NOCASE` on `customers_name`; keyset by `customer_id`, archived excluded; (2) primary phone + blacklist counter of the page (one `IN`) — run 1 C-m8 | `{ items: [{ customer_id, name, primary_phone, blacklisted, open_entries }] }` + `meta.next_cursor` |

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
| Backfill in chunks | ≤ 250 orders / ≤ 500 events per call | a long write lock |
| Not built (YAGNI) | rate limits, caching, optimistic concurrency, soft delete beyond L archive | — |

---

## §8. Client contract

| Screen | Build | Behaviour |
|---|---|---|
| **Phone field** (takeaway / parking 02b-TK, Delivery 12) | P | After a valid phone, `customer-by-phone` (debounced 300 ms). Found → chip: name (or masked), red **Blacklisted** badge with the newest dates and reasons when blacklisted, Repeat (02b-TK). Not found → "New customer" (nothing written until Send). |
| **Customer sheet** | P | `customer-view`: phones (add / remove / make primary), addresses (add for everyone with `take-order`; edit / remove only when `contact_visible`), blacklist history with **Blacklist** / **Lift** only for `blacklist-customer` on a listed device; every masked field shows **no** edit control (run 1 C-M6). After a command: refetch (no optimistic update). `CUSTOMER_PHONE_TAKEN` → "This number belongs to another customer" + **Open**. |
| **Manager tools → Customers** (05a row L-1) | P | `customer-search` list → sheet (owner Q5). |
| **Hub admin → Backfill customers** (HPA row H-2) | P | runs #11 to the end. |
| Tags, note, birthday, totals, archive | L | on the sheet. |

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
| `CUSTOMER_ADDRESS_EXISTS` | 409 | `{ address_id }` | #6 |
| `CUSTOMER_ORDER_MISMATCH` | 422 | `{ order_id }` | #9 |
| `CUSTOMER_BLACKLIST_ENTRY_EXISTS` | 409 | `{ entry_id }` | #9 |
| `CUSTOMER_ARCHIVED` | 409 | `{ customer_id }` | edits on an archived customer (L) |
| `CUSTOMER_TAG_INVALID` | 422 | `{ tag_id }` | L-2 |
| `CUSTOMER_TAG_LIMIT` | 409 | `{ limit }` | L-2 |

`403 PERMISSION_DENIED { reason: 'contact_masked' }` reuses the foundation code. Appended to Foundation §6.2 and `@pos/domain/src/errors.ts` (no bump needed).

---

## §10. Tests

Hub integration `apps/hub/test/customers/*.int.test.ts`, SQLite under `TMPDIR=/dev/shm`. Every command also gets the F §6.7 set (happy path, one test per code, retransmit identical with no new events): **test 25** runs the retransmit check over commands 1–11.

| # | Test |
|---|---|
| 1 | `CreateCustomer` → `CustomerCreated`, rows in `customers` + `customer_phones`; result has no contact; the stored `payload_hash` / `processed_commands` row holds no `name` (hashOmit) |
| 2 | `CreateCustomer` with `0300 1234567` when `+92 300 1234567` exists on another → `409 CUSTOMER_PHONE_TAKEN` with the other id; same `customer_id` + same key (double tap, new `command_id`) → `{ changed: false }`; used id without the key → `409 CUSTOMER_ALREADY_EXISTS` |
| 3 | Two `CreateCustomer` for one phone from two devices, interleaved → one succeeds, the other `409` (C-3) |
| 4 | `SetCustomerName` same value → `{ changed: false }`, 0 events; by a caller with contact masked → `403 contact_masked`; manual name change → audit `customer_name_changed`, detail `{}` |
| 5 | `AddCustomerPhone`: 6th → `409 CUSTOMER_PHONE_LIMIT`; own key → `changed: false`; own key + `make_primary` when not primary → primary set, `changed: true`; other's key → `409` |
| 6 | `RemoveCustomerPhone`: only phone → `409 CUSTOMER_LAST_PHONE`; primary of two → the oldest other becomes primary; the key is free (a new customer can take it); audit `customer_phone_removed` has no phone |
| 7 | `AddCustomerAddress` under `take-order` only: 6th → least recently used evicted in the same transaction, result names it; existing `address_id` → `409 CUSTOMER_ADDRESS_EXISTS` |
| 8 | `SaveCustomerAddress` / `RemoveCustomerAddress` with contact masked → `403 contact_masked` (no overwrite of a masked address); another customer's `address_id` → `404`; replace and remove audited with `{ address_id }` only |
| 9 | `BlacklistCustomer`: `other` without note → 400; unlinked `order_id` → `422 CUSTOMER_ORDER_MISMATCH`; reused `entry_id` → `409`; same order twice → second `{ changed: false }`; happy → `blacklist_open` 1; the event has `has_note`, the text only in `customer_texts`; audit detail `{ entry_id, order_id }` |
| 10 | `LiftCustomerBlacklist` lifts all open entries in one event, counter by `changes()`; again → `{ changed: false }` |
| 11 | Projection reset + replay of a mixed log → identical tables |
| 12 | Without `edit-customer` / `blacklist-customer` / `take-order` (per command) → `403`, nothing appended; `blacklist-customer` on an `everyone` device → refused (05a listed-only) |
| 13 | Logged URLs of `customer-by-phone?phone=…` and `customer-search?q=…` contain no digits or name (row H-1) |
| 14 | `[02b row Q-2]` takeaway with a new phone → `CustomerCreated` + `OrderCustomerLinked` in the submit's transaction; known phone → link only; typed name fills an empty name, never overwrites; no phone → no customer events; **with `print_slip: true`** the customer events are in the same appended batch before the slip job; statements +3 / +4 pinned |
| 15 | `[02b row Q-2]` a forced failure after the customer drafts rolls back the whole submit |
| 16 | `customer-by-phone` with `view-customer-contact` `branch` → full card; with none → masked (`R•••`, `0300•••••67`, address `•••`, landmark null) and the blacklist block identical, incl. newest 5 `{ reason, at }` |
| 17 | `customer-by-phone` for an `own_tables` holder of a customer linked to their order: name + the phone they typed in full, other phones / addresses masked; a customer not linked to their orders → fully masked |
| 18 | `customer-by-phone` with none of the three permissions → 403; unknown phone → `{ customer: null }` |
| 19 | statement counts: Q1 found 3 / not found 1, Q2 5, Q3 2, `BackfillCustomers` 3 + fold |
| 20 | `customer-search`: digits ≥ 4 → each customer once even with two matching phones; digits < 4 → 400; letters → name prefix, case-insensitive; keyset stable across an insert; without `branch` contact → 403 |
| 21 | exports: `linkCustomerAtSubmit` returns the new id; `addressDrafts` evicts as A-3; `blacklistDrafts` refuses `other` without note and is idempotent per order; `blacklistState` entries newest 5; `addressUsedDrafts` moves the address to the top of Q1 |
| 22 | `BackfillCustomers`: 600 unlinked orders over 150 keys → 3 calls (250, 250, 100) then `{ 0, 0, 0 }`; a customer created at submit after the migration gets its older orders linked; a key freed after linking causes no PK clash; cancelled orders not linked; ≤ 500 events per call |
| 23 | `[02b row Q-3]` `customer-orders` with a customer's second phone finds visits placed under the first |
| 24 | masking is server-side: the masked body contains no stored digit beyond the first 4 / last 2 (raw JSON assert); always 5 bullets |
| 25 | retransmit of commands 1–11 with the same `command_id` → identical response, `Idempotent-Replay: true`, no new events |
| 26 | `AlertRaised` v10 fixture: a v9 event upcasts unchanged; `blacklist-customer` accepted as `base_permission` (row D-1) |
| L1 | (L) tag / untag, inactive tag → 422, 11th tag → 409; note / birthday need contact visible; invalid date → 400; archive wipes contact, frees keys, keeps blacklist entries and links, audited |

**Acceptance (decision → tests):**

| Decision | Tests |
|---|---|
| G1-C1 one record, many phones | 1, 2, 3, 5, 6 |
| G1-C2 brand-wide, hub copy | 11; C-5 for 06 |
| G1-C3 auto on first phone order | 14, 15, 22 |
| G1-C4 masked, permissions | 12, 13, 16, 17, 18, 24 |
| G1-C5 tags (L) | L1 |
| G1-C6 same-phone merge only | 3, 6; merge in 06 |
| 12 G1-10 / G1-11 blacklist + history | 9, 10, 16, 21 |
| 12 G1-17 profile (addresses ≤ 5; notes, birthday L) | 7, 8, 21, L1 |
| Owner Q2 / Q3 / Q4 / Q6 / Q7 | 17 / 7, 8 / 12 / 4, 6, 8, 9 / 16 |
| Repeat by any phone (OQ-3) | 23 |

---

## §11. Build order (TDD, one task per commit)

1. **Gate first:** HPA H-1 (`phone`, `q` URL redaction, test 13) — `apps/hub/src/server.ts`. Then F-1 `stream_type`, B-1 permissions + cloud backfill + `directory_version`, 05a L-1 listed-only, D-1 `AlertRaised` v10, Q-1 phone move, codes (§9) — `packages/events/src/envelope.ts`, `packages/events/src/events/alert/AlertRaised.v10.ts`, `packages/domain/src/{permissions,phone,errors,audit}.ts`, `apps/cloud/src/db/migrations/NNNN_customer_permissions.sql`.
2. Event schemas + fixtures + builders: `packages/events/src/events/customer/*.v1.ts`.
3. Hub migration `NNNN_customers.sql` (+ `customer_texts`) + projection `apps/hub/src/customers/projection.ts` + checkpoint (test 11).
4. Commands 1–5 (test 1–6, 12, 25).
5. Commands 6–8 (tests 7, 8).
6. Commands 9–10 + audit maps (AU-1) (tests 9, 10).
7. Exports + `maskCard` (test 21).
8. 02b Q-2: `linkCustomerAtSubmit` in `SubmitOrder` (tests 14, 15) — **Cross**.
9. Queries Q1–Q3 (tests 16–20, 24).
10. `BackfillCustomers` + HPA H-2 page (test 22).
11. 02b Q-3 `customer-orders` — **after** 02b-TK's `customer-orders` build and H-1 (test 23) — **Cross**.
12. Client after a design hand-off for the chip, sheet and Manager tools list (§8).
13. **L:** 01a A-1 tag list; L1–L4 commands; totals with a 05 row (test L1).

---

## §12. Done, open questions, deferred, fix map

### 12.1 Definition of Done

Every §10 test exists once with its number and passes in the gate; statement counts pinned; fixtures; §4.5 rows applied with "⚠️ Changed by 13" markers; strings for every tenant language; on the pilot hub `BackfillCustomers` run to the end; manual check: a takeaway with a phone shows the chip on the next order; logged URLs checked for phones.

### 12.1a Endpoint checklist

| Endpoint | Kind | Permission | Statements | Tests |
|---|---|---|---|---|
| `create-customer` | command | `edit-customer` | 2 + 2 | 1–3, 25 |
| `set-customer-name` | command | `edit-customer` | 2 + 1 | 4 |
| `add-customer-phone` | command | `edit-customer` | 2 + 1–2 | 5 |
| `remove-customer-phone` | command | `edit-customer` | 2 + 1–2 | 6 |
| `set-primary-customer-phone` | command | `edit-customer` | 2 + 1 | 6 |
| `add-customer-address` | command | `take-order` | 2 + 1–2 | 7 |
| `save-customer-address` | command | `edit-customer` | 2 + 1 | 8 |
| `remove-customer-address` | command | `edit-customer` | 2 + 1 | 8 |
| `blacklist-customer` | command | `blacklist-customer` (listed) | 3 + 2 | 9 |
| `lift-customer-blacklist` | command | `blacklist-customer` (listed) | 1 + 2 | 10 |
| `/admin/commands/backfill-customers` | admin command | `access-hub-admin` | 3 + ≤ 500 | 22 |
| `customer-by-phone` | query | `take-order` / `view-customer-contact` / `edit-customer` | 1 or 3 | 16–19 |
| `customer-view` | query | contact / edit / blacklist | 5 | 16, 19 |
| `customer-search` | query | `view-customer-contact` `branch` | 2 | 20 |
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

New for run 2: **OQ-9** `ArchiveCustomer` permission = `blacklist-customer` (one registry permission; a manager right) — Rec yes. **OQ-10** notes moved out of events into `customer_texts` (as 05 `bill_texts`) — Rec yes.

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
