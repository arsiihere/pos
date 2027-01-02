# POS — Foundation Spec v1.25

## 17 Tasks and forms row (17 v0.4 §9) — v1.25

**v1.25 — APPROVED (owner 2026-12-30, "Phase 9 OK, Foundation haan", with 17 Tasks and forms).** Applied on the Phase 9 build branch (08e Phase 9). v1.24's text is unchanged below, but for the marker in §4.1.

| Row | Change |
|---|---|
| F-1 | §4.1: `stream_type` `'audit'` also holds `DayFormsTaken`, `FormFieldAnswered` and `FormSubmitted` (stream id = `business_day_id`), so that what was filled in a form can never be deleted. No new `stream_type`, no table, not replayed by the engine, no Activity log entry. |


## 15 Purchase orders row (15 v0.2 §4) — v1.24

**v1.24 — APPROVED (owner 2026-12-28, "design OK, Foundation haan", with 15 Purchase orders).** Applied on the 8A build branch (08e Phase 8). v1.23's text is unchanged below, but for the marker in §4.1.

| Row | Change |
|---|---|
| F-1 | §4.1 `stream_type` gains **`'purchase'`** (stream id = `order_id`; from 8B on also `join_id`); `PurchaseOrder…` events are replayed by 15's projection, `PettyCashJoined` and `PettyCashUnjoined` (8B) by 14's. Zod enum only (`packages/events/src/envelope.ts`), no DB CHECK. |

## 14 Suppliers row (14 v0.3 §4) — v1.23

**v1.23 — APPROVED (owner 2026-12-28, "Foundation haan", with 14 Suppliers and khata v0.3).** Applied by lane `lane-05/inventory-08e`. v1.22's text is unchanged below, but for the marker in §4.1.

| Row | Change |
|---|---|
| F-1 | §4.1 `stream_type` gains **`'supplier'`** (stream id = `supplier_id`); replayed by 14's projection only. Zod enum only (`packages/events/src/envelope.ts`), no DB CHECK. |

## 12 Delivery rows (12 v1.3 §4.3) — v1.22

**v1.22 — APPROVED (owner, with 12 Delivery v1.2 on 2026-12-08; carried by 12 v1.3, base sync 2026-12-18).** Applied by lane `lane-05/delivery-12`. Markers "⚠️ Changed by 12 v1.3 (row X)" sit in the code and in every section a row names. The §6.2 codes are appended in §6.2 (no bump, R34).

| Row | Change |
|---|---|
| F-1 | `stream_type` `'delivery'` (stream ids: root `order_id` for `DeliveryDetailsSet` / `DeliveryAddressSet` / `DeliveryDelivered` / `DeliveryCameBack` / `DoorPaymentRecorded`, `DoorPaymentOwedBack` (L); `trip_id`; `settlement_id`; `receivable_id` for `RiderShortBooked` / `RiderShortRepaid` / `RiderShortWrittenOff`; `alert_id` for the permit events). §6.2 gains §9's codes (no bump needed). |

## 13 Customers rows (13 v1.0 §4.3) — v1.22

**v1.22 — APPROVED (owner 2026-12-08, with 13 Customers v0.9; carried by 13 v1.0, base sync 2026-12-18).** Applied by lane `lane-05/customers-13`. Markers "⚠️ Changed by 13 v1.0 (row X)" sit in the code and in every section a row names.

| Row | Change |
|---|---|
| F-1 | §4.1 `stream_type` gains **`'customer'`** (stream id = `customer_id`); replayed by 13's projection only. Zod enum only (`packages/events/src/envelope.ts`), no DB CHECK. §6.2 gains 13's codes. |
| §6.2 | 13's error codes (13 §9) appended to the catalogue (an appended module code needs no bump; listed here because F-1 bumps the foundation anyway). |

## Run 3 reconcile

| Item | Change | Where |
|---|---|---|
| d / D28 | Gate the D28 status link on a successful public bind. Tier 1 returns null. | §5.7 |

| Field | Value |
|-------|-------|
| Doc type | Foundation Spec — Phase 0–1 |
| Version | **v1.20** — APPROVED (owner 2026-12-16, for 09 Cloud Deploy v0.12): v1.19 + rows F-1 – F-9 below (cloud on Amazon Lightsail Singapore, migrations at boot, `apps/cloud/deploy/`). Earlier: **v1.19** — APPROVED (owner 2026-12-12, for 07 Owner View v0.9.1): v1.18 + rows F-1, F-2 below (a hub route that calls the cloud on its request path; `PAYLOAD_TOO_LARGE` 413). Earlier: **v1.18** — DRAFT (pending hostile review + owner): 02b-TK owner rulings R3, R5, R7 (`docs/plans/02b-tk-rulings.md`) with 00 Hub Platform & Access v1.13 and 05a Device Access + Screens v1.0.7, rows F-1 – F-12 (~~rows F-1 – F-8~~, ⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-1)); hostile run 1 (`docs/reviews/00_v1.13_hostile_run1.md`) and hostile run 2 (`docs/reviews/00_Foundation_v1.18_hostile_run2.md`) fixed in place; owner review 24 Nov 2026 (OR-1; OD-1 – OD-10 accepted); **folds** 03a v1.2.11 rows F-R4-1 – F-R4-6 (R4 pickup: §4.7) and 05c v0.2 rows F-2, F-3 (cloud payment webhooks: §6.4, D54, D53 note) as rows F-9 – F-11 (the `display` session kind for the TV pickup board; the customer status page on its own public listener, the main listener keeping the guest-network guard on every route (~~on a `public` route group exempt from the guest-network guard~~, ⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-1)); §6.2 codes; the 05c rows are **carried when 05c is approved** (not normative before; not built before 05c is approved), ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)). **v1.17** — 08 Inventory & Costing v1.2 Part D (08d v1.0) §4.5 rows F-1 – F-3 (`stream_type` `'inventory'`; D50 note; §6.2 codes). **v1.16** — 05b Staff Tablet App v1.0 §4.5 row F-1 (Android row: Capacitor shell loading the hub-served `/staff/` page, native alert service, UI by `ship-client`, APK by the hub; `X-Client-Version` sent by the app's native calls; the Android SQLite command queue moves to 06). **v1.15** — STAB-7 hostile review M-1 (03a Timing Engine v1.2.8 §3.5.7, `docs/reviews/stab-6-7_hostile_review.md`): a line made **priority** by its max delay may displace other orders' waiting lines, a second, bounded displacement beside boost (§4.7). **v1.14** — changes driven by 05 Billing v1.0 (05 §4.5, rows F-1–F-6; F-5 error codes of 05 §9). **v1.13** — changes driven by 04 Voids + Audit v1.0 (04 §4.5, rows F-1–F-3; F-4 error codes of 04 §9). **v1.12** — changes driven by 03b KDS + Pass v1.0.1 and 03c Printing v1.0.1 (03c §4.4, rows F-1, F-2; error codes of 03b §9 / 03c §9). **v1.11** — changes driven by 02b Ordering v1.0 (02b §4.5, row F-1; F-2 editorial, F-3 error codes). **v1.10** — changes driven by 02a Tables v1.0 (02a §4.5, rows F-1–F-3). **v1.9** — changes driven by 03a Timing Engine v1.0 (03a §4.5, rows F-1–F-20). **v1.8** — changes driven by 01d Notifications and requests v1.0 (01d §4.5 C-F, rows F-1–F-9), the first foundation bump under README R34. v1.7 was the "final foundation version" (D64); R34 replaces that freeze with versioned bumps |
| Date | 2026-12-12 (v1.19); 2026-11-24 (v1.18 DRAFT, v1.17); 2026-11-23 (v1.16, v1.15); 2026-11-19 (v1.14); 2026-11-12 (v1.13); 2026-11-11 (v1.12); 2026-11-07 (v1.11, v1.10); 2026-11-03 (v1.9); 2026-11-01 (v1.8); 2026-10-23 (v1.7) |
| Tier | T2 Production |
| Status | **v1.19 APPROVED (owner ruling 2026-12-12, for 07 Owner View v0.9.1: rows F-1, F-2 of "Changes in v1.19"; v1.19 carries v1.18's text, so it is approved with it)**. **v1.18 DRAFT (pending hostile review + owner)**, 2026-11-24. **v1.17 APPROVED (owner 2026-11-24 00:23 PKT, "8d approve!", with 08d v1.0 / module 08 v1.2: every §4.5 row)**. **v1.16 APPROVED (owner, 2026-11-23 12:24 PKT, with 05b v1.0, "approve": every §4.5 row, applied by the 05b plan's phase 0 after 05a merged)**. **v1.15 APPROVED (owner 2026-11-23, "sab recommendations", on the STAB-6/7 hostile review: M-1)**. **v1.14 APPROVED (owner, 2026-11-18, with 05 v1.0, 16:33 PKT, rows F-1–F-6 of 05 §4.5; text as in 05 v1.0.2; applied by 05 phase 0 task P0.2a, 2026-11-19)**. **v1.13 APPROVED (owner, 2026-11-12, with 04 v1.0, 11:58 PKT, and the 04 gap rulings, 13:17; applied by 04 phase 0 task P0.2 / spec task 0)**. v1.12 APPROVED (owner, 2026-11-11, with 03b v1.0.1 and 03c v1.0.1; applied by 03b phase 0 task P0.13 / 0d). **v1.11 APPROVED** (developer as the owner's proxy, 2026-11-07, with 02b v1.0). **v1.10 APPROVED** (developer as the owner's proxy, 2026-11-07, with 02a v1.0). **v1.9 APPROVED** (developer as the owner's proxy, 2026-11-03, with 03a v1.0). **v1.8 APPROVED** (developer, 2026-11-01, with 01d v1.0). v1.7 APPROVED — FINAL (2026-10-23). The engine (core and overrun handling) is specified by 03a v1.0; OQ4 is closed (F-11), so overrun handling no longer waits for a field test |
| Author | Arslan Ahmed Arif |

> **Changing the foundation (README R34, replaces the D64 freeze).** The foundation changes only through a version bump approved by the owner, with a changelog entry and "Changed by" markers at each edited section, like any module spec (R26). A module spec that needs a foundation-level change lists it in its own "Changes to other specs" table. Appending an error code that a module spec defines (§6.2) needs no bump.
>
> ⚠️ Changed by 01d v1.0 (R-5, README R34): was "**Foundation freeze (D64).** v1.7 is the final version of the foundation spec. Issues found later are handled in the module specs (`docs/specs/README.md`) or as unit tests; they do not reopen this document. A module spec that needs a foundation-level change records it as a decision in its own spec, citing the section it overrides."

### Changes in v1.20 (09 Cloud Deploy v0.12)

Bump under README R34. **v1.20 — 2026-12-16 — APPROVED (owner, with 09 v0.12).** The cloud's hosting is decided (design `docs/design/deploy/cloud-deploy-design.md` v1.7, spec `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` §4.3), and the migration rule now matches the code, which has always migrated at boot.

| Row | Change | Where |
|---|---|---|
| F-1 | Stack: cloud hosting Amazon Lightsail ap-southeast-1 (Singapore); cloud database Lightsail managed PostgreSQL 16, Standard plan. | §1 Stack |
| F-2 | Cloud diagram: Fastify API runs as a systemd service with Node 22 behind Caddy; region label Lightsail Singapore. | §5.3 |
| F-3 | "Kubernetes / ECS" deferral: one systemd service on one Lightsail instance. | §8 |
| F-4 | D57 deferral row: Singapore; Lightsail HA plan and load balancer deferred; single-AZ rests on 06 (event copy, USB backup) plus 09's off-AWS encrypted dump. | §8 |
| F-5 | OQ10, OQ11 answered. | §7 |
| F-6 | Cloud base `https://pos.linecard.co/v1`; owner pages same origin at `/owner/`. | §6.4 |
| F-7 | OQ10, OQ11 dropped from the "resolve before module spec 1" list. | §9 |
| F-8 | Cloud migrations run at app boot before `listen`; `-- migrate:no-transaction` not supported yet; `-- data-migration` marker. | §6.8 |
| F-9 | Folder layout gains `apps/cloud/deploy/` and lists `apps/hub/deploy/`. | §6.9 |

### Changes in v1.19 (07 Owner View v0.9.1)

Bump under README R34. **v1.19 — 2026-12-12 — APPROVED (owner ruling 2026-12-12, for 07).** 07's "Reset owner sync" is the one hub route that waits on the cloud on its request path, so §6.2's 503 row no longer holds as "cloud only"; and 07's gzip ingest adds the catalogue's first 413 code. Nothing else changes.

| Row | Change | Where |
|---|---|---|
| F-1 | The 503 rule "cloud only; the hub has no remote dependency on its request path" gains one named exception: the hub admin route `POST /admin/owner-sync/reset` (`close-business-day`; 07 v0.9.1 §6.2) calls the cloud on its request path; it answers `503 SERVICE_UNAVAILABLE` when the cloud is unreachable (or the wait or the call times out) and changes nothing. No other hub route depends on the cloud. | §6.2 HTTP status map (503 row) |
| F-2 | Code appended: 413 `PAYLOAD_TOO_LARGE` (`{ limit_bytes }`; 07 v0.9.1 §9, owner R3-m-2), the first 413 row of the status map: the cloud owner-days ingest's compressed body limit (1 048 576) or decoded limit (8 388 608). | §6.2 HTTP status map, catalogue |

### Changes in v1.18 (02b-TK owner rulings R3, R5, R7; 00 Hub Platform & Access v1.13, 05a Device Access + Screens v1.0.7)

Bump under README R34. **v1.18 — 2026-11-24 — DRAFT (pending hostile review + owner).** The owner's 02b-TK rulings (24 Nov 2026): **R7** the pickup board is a **display session kind** on a paired device with no person, not a new device type; **R3** the TV shows **tokens only**; **R5** the customer status page is **in the pilot**: a public LAN route with a guest-network exemption, an HMAC-signed link and an in-memory rate limiter. The rules live in 00 HPA v1.13 (M96–M100, §6.39–§6.41) and 05a v1.0.7 (screen key `board`, `GET /queries/pickup-board`); this bump states them at foundation level. Each changed place carries "⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-n)".

| Row | Change | Where |
|---|---|---|
| F-1 | D28 network separation: "customer-facing routes (order tracking pages) … separate path with no staff auth" becomes the **customer status page** `GET /t/<order_id>.<mac>` and its JSON read on a **separate public listener** (`public_status.port`); the main listener keeps the guest-network guard on every route; link = order id + 80-bit truncated HMAC-SHA256 under the hub secret `status_link_key`; limiter: valid links per order, invalid links per IP (00 v1.13 §7.12) (~~route group `public`: the **only** routes exempt from the guest-network guard (besides `/health`'s reduced body); per-IP and global rate limit~~, ⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-1)); read-only; shows token, stage, ~ready time, item names and quantities; never prices, customer name or phone (00 v1.13 M97–M100) | §5.7 network separation |
| F-2 | Session kinds named at foundation level: `staff` (PIN, idle TTL), `admin` (PIN, `/admin/*`), `station` (KDS, no person, bound to a station), **`display`** (the pickup board: a paired `cashier_kiosk` ~~or `tablet`~~ (⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-3)) whose 05a profile is `board`; no person, no PIN, no idle TTL; reads its own query and a hint-only socket) ⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-2): `cashier_kiosk` only in the pilot | §5.7 |
| F-3 | Device pairing note: every device type pairs by request (05a, 00 v1.12.3); the token flow below is history; a board is a **profile** (`screens = ['board']`) on an ordinary paired device, never a device type (R7) | §5.6 |
| F-4 | WS: a **display-mode** socket gets a role-free `catch_up` and `display_hint` frames carrying order ids only, never event payloads (R3: names and phones never reach a shared screen) | §5.4, §6.5 |
| F-5 | Route groups table: `POST /auth/station`, `POST /auth/display`, `GET /t/<order_id>.<mac>` (+ `/status`) added; `POST /devices/pair` struck (removed by 05a; editorial) | §6.3 |
| F-6 | Stack: pickup board (hub-served React at `/board/`) and customer status page (one hub-rendered page) rows | §1 Stack |
| F-7 | Codes appended (append only): 403 `DISPLAY_NOT_ENABLED`, 404 `TRACKING_LINK_INVALID`, 429 `RATE_LIMITED` (00 v1.13 §9); new reason `display_device` on 403 `DEVICE_ACCESS_DENIED` (05a v1.0.7 §9) | §6.2 |
| F-8 | Scope: customer-facing routes are P2 **except** the takeaway status page (R5) | §1 Out of scope |
| F-9 | **Folded from 03a v1.2.11 §4.5 rows F-R4-1 – F-R4-6** (owner ruling R4, the whole pickup order lands at `pickup_at_ms`; 03a owns the text, copied exactly): §4.7 hold-and-fire intro, pseudo-code step 2 comment and step 4, batch join rule, lifecycle rows "Order placed — immediate item" and "Boost (D3)" (Boost clears the pickup). No text change to D62 (03a bumps `ENGINE_STATE_VERSION` 5 → 6 by the rule as written) | §4.7 |
| F-10 | **Folded from 05c v0.2 §4.5 row F-2**, **carried when 05c is approved** (not normative before; not built before 05c is approved) (⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)): §6.4 "Auth groups" gains `/v1/payments/webhooks/:endpoint_id` with a webhook endpoint credential; D53 note: hub backups carry `fiscal_credentials` and `payment_credentials` | §6.4, §5.8 nightly backup |
| F-11 | **Folded from 05c v0.2 §4.5 row F-3**, **carried when 05c is approved** (not normative before; not built before 05c is approved) (⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)): the D54 tenant-scope credential types gain `webhook-endpoint` | §3.4 |
| F-12 | ⚠️ Changed by Foundation v1.18 (integration, 02b-TK) — **Integration pass (02b-TK cross-spec rows)**: (a) §6.5 close code `4413` `DISPLAY_DEVICE` (01d v1.3.7 row C-F-37); (b) §6.2 appends (no bump of their own, R34): 02b v1.0.25 `PICKUP_TIME_INVALID` (row TK-1), 01a v2.11 `SHORT_CODE_IN_USE`, 03c v1.0.16 `TAKEAWAY_SLIP_NOT_ALLOWED`, 05c v0.2 §9 (row F-1; 9 hub + 2 cloud codes; **carried when 05c is approved** (not normative before; not built before 05c is approved), ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)); (c) rows F-9 – F-11 checked against 03a v1.2.11 F-R4-1 – F-R4-6 and 05c v0.2 F-2, F-3 (present) | §6.5, §6.2 |

No envelope, stream type or money change. Events: `SessionStarted` / `SessionEnded` **v2**: `kind` gains `'display'`; identity upcaster v1 → v2 and v2 fixtures (D46 enum rule) (~~(v1, added enum value)~~, ⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-4)), `DeviceProfileSet` v2 (05a). Migrations (00 v1.13 §5.1, 05a v1.0.7 §5.4): `00NN_display_sessions.sql` and `00NN_device_profiles_board.sql`, numbered at merge.

#### Hostile run 1 fixes (`docs/reviews/00_v1.13_hostile_run1.md`)

| Finding | Resolution here | Where |
|---|---|---|
| B-1 | The board and status reads consume 02b v1.0.25 §4.2 `takeawayProgress` (2 statements, 02b's one line-readiness rule); no foundation text restates it | — (00, 05a) |
| M-2 | Session kinds: a board is a `cashier_kiosk` only in the pilot (tablet boards deferred; owner decision OD-2, R33); boards are never alert recipients (01d v1.3.7 D-5) | §5.7 session kinds, §5.6 note, §1 Stack |
| M-3 | ⚠️ Changed by run 3 reconcile (d): `statusLink` requires a successfully bound, active public listener on a provisioned hub. Tier 1 returns `null`. | §5.7 D28 |
| M-4 | The status page has **its own listener** (`public_status.port`); the main listener keeps the guest guard on every route; the router opens only the public port to guests | §5.7 D28, §6.3 table, §1 Stack |
| M-5 | `RATE_LIMITED.scope` values `ip`, `invalid`, `order`, `valid` | §6.2 append |
| m-3 | Link lifetime ceiling `min(day close + 2 h, business day + 36 h)` | §5.7 D28 |
| m-13 | Clear-HTTP link on shared guest Wi-Fi recorded as an accepted leak (owner OD-4) | §5.7 D28 |
| m-16 | On approval, the two §1 Stack rows go into CLAUDE.md's Stack table in the same commit | §1 Stack note |
| others | 00 HPA v1.13 / 05a v1.0.7 | — |

#### Hostile run 2 fixes (`docs/reviews/00_Foundation_v1.18_hostile_run2.md`)

| Finding | Resolution here | Where |
|---|---|---|
| R2-m-1 | Header "rows F-1 – F-12"; header and row F-1 reworded to the run-1 design (own public listener, main listener keeps the guest guard on every route, valid links per order / invalid per IP); §5.4 "after each commit that touches the board" | Version row, F-1, §5.4 |
| R2-m-2 | "Owner review (24 Nov 2026)" sub-section added below (OR-1 row; OD-1 – OD-10 accepted) | Changes in v1.18 |
| R2-m-3 | "or `tablet`" struck in row F-2 | F-2 |
| R2-m-4 | Option (a), consistent with the code (`packages/events`: `AdminBootstrapTokenIssued` v2, `StaffDirectoryApplied` v2, `AlertRaised` v3 – v5 all add enum values or fields under a new version with an identity upcaster; no enum value was ever added at v1): D46 states "adding an enum value is a shape change → new version, identity upcaster, own fixture"; `SessionStarted` / `SessionEnded` go to **v2** (00 HPA v1.13 §4.2 and test 169 follow) | §4.1 D46, Events line |
| 05c R2-M-7 | Rows F-10, F-11, the F-12(b) 05c codes and their body text (§3.4 D54, §5.8 backup note, §6.2 table and appends, §6.4 auth groups) marked **carried when 05c is approved** (not normative before, not built before then); D54 cites HPA M55 **(g)** | F-10, F-11, F-12, §3.4, §5.8, §6.2, §6.4 |

#### Owner review (24 Nov 2026, `docs/plans/02b-tk-rulings.md` "Owner review")

| Row | Change | Where |
|---|---|---|
| OR-1 | Pickup board voice is **English only**, no Urdu clips: the token number is composed from 31 recorded pieces (chime, "token number", one – nineteen, twenty … ninety, "hundred", "thousand"); 05a v1.0.7 §8 owns the composer (⚠️ Changed by Foundation v1.18 owner review (OR-1)) | §1 Stack, pickup board row |
| OD-1 – OD-10 | Every recommended default of 00 HPA v1.13 §12.3 accepted (OD-7 answered by OR-1); no further foundation text | — (00 HPA v1.13) |

### Changes in v1.17 (08d A-item daily sheet v1.0, `docs/specs/08_Inventory_Costing_Spec_v1.2.md` Part D §4.5)

Bump under README R34. **v1.17 — 2026-11-24 — 08d §4.5 rows F-1 – F-3, approved with 08d v1.0 (owner 2026-11-24 00:23 PKT).**

| Row | Change | Where |
|---|---|---|
| F-1 | `stream_type` gains `'inventory'` (stream ids `grn:<id>`, `xfer:<id>`, `waste:<id>`, `sheet:<business_day_id>`, plus the count / reversal streams of 08 Part D S1) for purchased-inventory events (`GoodsReceived`, `StockTransferReceived`, `WasteRecorded`, `CountRecorded`, `InventoryEntryReversed`, `DailySheetClosed`); Zod enum only, no DB CHECK; not in any engine reducer list (F §5.8 replay lists unchanged) | §4.1 envelope, `packages/events/src/envelope.ts` |
| F-2 | D50 note: "one stock projection" is the engine's **pre-cooked** stock; purchased inventory (`ingredient`, `packet` stock items) is a separate hub projection on the `inventory` stream that the engine never reads | §3.1 Authority table, row "Pre-cooked stock (D50)" |
| F-3 | 08 Part D §9 codes appended to the §6.2 list (append only) | §6.2 |

### Changes in v1.16 (05b Staff Tablet App v1.0, `docs/specs/05b_Staff_Tablet_App_Spec_v1.0.md` §4.5)

Ninth bump under README R34. **v1.16 — 2026-11-23 — approved by the owner with 05b v1.0 (12:24 PKT, "approve", every §4.5 row).** 05b replaces 01d batch 9b: the Android app is a Capacitor shell that loads the hub's own `/staff/` page (05b O-10), with a native foreground service holding the 01d alert-mode socket.

| Row | Change | Where |
|---|---|---|
| F-1 | Android row → "Capacitor shell loading the hub-served `/staff/` page (05b O-10); native alert service in its own process; restaurant tablets device owner with lock task (R33); native updates by APK from the hub, UI by `ship-client`". The local SQLite command queue is not built for P1 (no device queue exists, 01d AD-2) and moves to 06's Android work | §1 Stack; §5 command flow; §6 `X-Client-Version`; §6 folder tree |

No envelope, stream, event, error code, permission or schema change.

### Changes in v1.15 (STAB-7 review M-1; 03a Timing Engine v1.2.8 §3.5.7)

Eighth bump under README R34. **v1.15 — 2026-11-23 — approved by the owner 2026-11-23 ("sab recommendations": every recommendation of `docs/reviews/stab-6-7_hostile_review.md`, here M-1).** STAB-7 (03a v1.2.8 §3.5.7, stabilization row STAB-7 in `docs/plans/stab-bugs.md`) gives each menu item a **max delay**. When a group's planned ready time has moved past its engine target by more than that, the `fires_alerts` tick writes `LinePrioritized` and the fold re-places the group's waiting lines first. That can push other orders' waiting lines later, which before this version only a boost could do. The review found that the STAB-6 reading F-1 ("re-planned within slack") does not cover it, so the foundation records it. Each changed section carries a "⚠️ Changed by v1.15 (owner 2026-11-23, STAB-7 review M-1)" marker with the old text kept.

| Row | Change | Where |
|---|---|---|
| P-1 | Reservation lifecycle gains the row **Priority (03a §3.5.7)**: a group late by more than its max delay is re-placed first; other orders' **waiting (hidden)** reservations may move later; frozen, fired and COOKING reservations never move; the group's `target_land_time` and promise are unchanged; no slip of its own (displaced orders past the threshold slip as after a boost). Boost stays the one human-triggered promise-breaker | §4.7 reservation lifecycle |
| P-2 | Station policy paragraph: items also carry `max_delay_ms` (a branch default, an item value or "no limit" = 30 min, 03a PR-1); priority is a second, bounded displacement beside boost, by reference to 03a §3.5.7 | §4.7 station policy, item knobs |
| P-3 | Tick mutations: `fires_alerts` also writes `LinePrioritized`, in its own transaction after the slips | §4.7 tick mutations (D44) |
| P-4 | Hold-and-fire step 3 comment: a re-plan also re-places priority groups first | §4.7 hold-and-fire step 3 |

No envelope, stream, error code, permission or schema change in the foundation (`LinePrioritized` is a 03a event on the `order` stream, 03a §4.2).

### Changes in v1.14 (05 Billing v1.0, `docs/specs/05_Billing_Spec_v1.0.2.md` §4.5)

Seventh bump under README R34. **v1.14 — 2026-11-19 — 05 §4.5 rows F-1–F-6 (F-5 = the 05 §9 error codes), approved with 05 v1.0 (owner 2026-11-18 16:33 PKT); text as in 05 v1.0.2 (owner rulings of 2026-11-19); applied by 05 phase 0 task P0.2a.** Each changed section carries a "⚠️ Changed by 05 (row F-n)" marker.

| Row | Change | Where |
|---|---|---|
| F-1 | `stream_type` gains `'bill'` (stream id = `bill_id`) for bill, split, payment, invoice, credit, reopen and fiscal-answer events; `shift` keeps shifts, petty cash, counts, drawer opens; `hub` gets `ZReportIssued`, `OrdersCarriedOver`. No DB CHECK exists; Zod enum only. | §4.1 envelope |
| F-2 | BILLED is set by `OrdersBilled` (every order type); `BillClosed { seating_id }` only drives the table's NEEDS_CLEANING; a bill reopen writes `OrdersUnbilled` (02b). Diagram label "bill close" stays. | §4.4 |
| F-3 | Tax-authority integration answered: the PRA adapter ships live in the pilot behind 05's fiscal port; bill close never waits for the authority; receipt prints first, fiscal number posts later through the hub fiscal outbox (05 §3.15). OQ15 answered. "Fiscal integration beyond PRA" row → one port, an adapter per authority, jurisdiction data per branch. "Transactional outbox" row gains the fiscal-outbox exception. | §3.5, §7 OQ15, §8 |
| F-4 | Shift = one person's money period; drawer belongs to one open shift; taken-by vs shift (05 B11); day close also refused while an order is neither billed, cancelled nor carried over (05 B25); Z = Σ sale invoices − Σ credit invoices of the day, and Σ shift takings = Z net + carried forward − brought forward, both counted on open splits (05 §6.26; property test). Money note: rounds once, at the split total (05 §3.5). | §4.6, §4.1 Money (D47) |
| F-5 | 05 §9 codes appended (31 codes: 7 × 404, 16 × 409, 8 × 422). An append needs no bump on its own (R34); it is marked here because it lands in the same change. | §6.2 status map |
| F-6 | Money stays integer minor units; the currency stays per tenant; one major unit = `10^exponent` minor units, the exponent being the currency's ISO 4217 minor-unit digits (PKR 2), from `currencyExponent(code)` (`@pos/domain`); 05's billing code never assumes 100. No envelope, event or schema change. | §4.1 Money (D47) |

### Changes in v1.13 (04 Voids + Audit v1.0, `docs/specs/04_Voids_Audit_Spec_v1.0.1.md` §4.5)

Sixth bump under README R34. **v1.13 — 2026-11-12 — 04 §4.5 rows F-1, F-2, F-3 (and F-4), approved with 04 v1.0 (owner 2026-11-12 11:58 PKT) and gap rulings (13:17).** Each changed section carries a "⚠️ Changed by 04 (row F-n)" marker.

| Row | Change | Where |
|---|---|---|
| F-1 | A void past stage 1 has a per-line **disposition** (`moved` / `wastage` / `staff_meal` / `other`; `null` for a part never started); `moved` = `ItemMovedToStock` then `ItemVoided` in one transaction (04 V4); `move-item-to-stock` is the allowed-only right to choose `moved`, not a separate refund path. Diagram labels unchanged. | §4.2 |
| F-2 | OVERRIDDEN **not built** (owner Q9, 04 §12.4): a pending void ends by approve / reject / withdraw; the states table keeps the row, marked "deferred". REJECTED: the table's order taker is notified through 01d `result_also_to` (01d v1.2.5 row D-2). PENDING is not in 02b `seatingTotals`; 05 subtracts `pendingVoids(…).refund_minor`. Day close is refused while a void is PENDING (04 Q-DC, 01a v2.5 row A-1). | §4.5, §4.6 |
| F-3 | Audit log on the hub = projection `audit`, an events-only read model of a curated action list (04 §3.6); the cloud replica is built by 06 from synced events with the same map (`toAuditEntry`). | §3.1 audit row |
| F-4 | 04 §9 codes appended: 409 `VOID_NOT_ALLOWED`, 409 `DAY_CLOSE_BLOCKED`; `VOID_PENDING` (exists, D11) gets its details `{ alert_id, order_item_id }` from 04 §9. An append needs no bump on its own (R34); it is marked here because it lands in the same change. | §6.2 status map |

### Changes in v1.12 (03b KDS + Pass v1.0.1 and 03c Printing v1.0.1, `docs/specs/03c_Printing_Spec_v1.0.1.md` §4.4)

Fifth bump under README R34. Approved with 03b / 03c v1.0.1 (owner, 2026-11-11). Each changed section carries a "⚠️ Changed by 03c v1.0.1 (F-n)" marker.

| Row | Change | Where |
|---|---|---|
| F-1 | `print_jobs` DDL replaced by 03c §5 (hub migration `0015_print.sql`); boot step 5: a sent-not-acked job → `is_reprint = 1`, `sent_at = NULL`, re-sent in order; ack = D4 (flushed within the timeout; suspect recovery, 03c §3.5). D24 kept. | §5.8 step 5, print queue schema |
| F-2 | OQ14 answered (03c P14): USB through a child process and a udev symlink, LAN preferred, no library. | §8 OQ14 |
| F-3 | 03b §9 and 03c §9 error codes appended (no bump needed on its own) | §6.2 status map |

### Changes in v1.11 (02b Ordering v1.0, `docs/specs/02b_Ordering_Spec_v1.0.md` §4.5 "Changes to other specs")

Fourth bump under README R34. Approved with 02b v1.0 (developer as the owner's proxy, 2026-11-07). Each changed section carries a "⚠️ Changed by 02b v1.0 (F-n)" marker.

| Row | Change | Where |
|---|---|---|
| F-1 | CANCELLED = every line removed or voided; remove = `take-order` + the lock (not "adder"), fired-not-started lines included, zone-served lines removable within `zone_undo_ms`; Served only from a fired stage, never from unfired `added`; D39 lock-free list adds release, boost, return, comp, weight and zone stock; §5.9 step 4 → 02a `requireLock`, step 10 → 02b §3.2 step 11, step 11 → KDS gets 03a station frames, not `ItemAdded` | §4.2, §4.3 D39, §4.4, §5.9 |
| F-2 | Editorial: FOOD_ON_TABLE is reached on the first **food** line served (02b `OrderFoodServed`; ready items such as bottled water never turn a table green); the rule lives in 02a v1.1 P-1d | §4.3 diagram |
| F-3 | 02b §9 error codes appended (no bump needed on its own) | §6.2 status map |

### Changes in v1.10 (02a Tables v1.0, `docs/specs/02a_Tables_Spec_v1.0.md` §4.5 "Changes to other specs")

Third bump under README R34. Approved with 02a v1.0 (developer as the owner's proxy, 2026-11-07). Each changed section carries a "⚠️ Changed by 02a v1.0 (F-n)" marker.

| Row | Change | Where |
|---|---|---|
| F-1 | Opening a table is the command `OpenTable`; FREE → SEATED happens inside it (no separate Seated step); the lock belongs to (staff, device) and moves to the same staff's other device; the whole lock model is 02a §3.2–§3.4 | §4.3 diagram and conflict-prevention text |
| F-2 | Session-end release uses the role's idle TTL from 01b (Order taker 15 min), not "5 min" (R21) | §4.3 D51 |
| F-3 | 02a §9 error codes appended (no bump needed on its own) | §6.2 status map |


### Changes in v1.9 (03a Timing Engine v1.0, `docs/specs/03a_Timing_Engine_Spec_v1.0.md` §4.5 "Foundation v1.8 → v1.9")

Second bump under README R34. Approved with 03a v1.0 (developer as the owner's proxy, 2026-11-03). Each changed section carries a "⚠️ Changed by 03a v1.0 (F-n)" marker. Where a row replaces a whole model (state shape, station policy, packing), the foundation states the rule and points to the 03a section that owns the detail.

| Row | Change | Where |
|---|---|---|
| F-1 | Engine state: `stock: Record<StockItemId, StockEntry>`; `tableLocks` removed; the shape is 03a §3.3 (`ENGINE_STATE_VERSION = 3`) | §4.7 engine state |
| F-2 | `TableLockReleased` leaves the engine (02's own tick); `FireDispatched` gains `reason`; `SlipWarned` per table key; the `fires` tick and the `fires_alerts` tick each write in their own transaction; `GiveMeMore` and `StartItem` write `FireDispatched { reason: 'pulled' }` and `ReservationsShifted { cause: 'late_start' }` | §4.7 `TickIntent`, tick mutations; §4.3 D51; §5.2 |
| F-3 | Re-plan on every submit within slack; the promise never moves; target and promise travel in `OrderPlaced` | §4.7 hold-and-fire step 3, reservation lifecycle |
| F-4 | Station policy, item knobs, weights, padding, keep, overload, routing, freeze and auto-fill, by reference to 03a §3.5 | §4.7 (new paragraph) |
| F-5 | Slip: `estimated_land_time > target_land_time + slip_threshold_ms` (was `original_promise`); one warning per table key | §4.7 estimated land time, cascade |
| F-6 | `ItemsReleased` (send what's ready); station pressure | §4.7 (new paragraph) |
| F-7 | READY = every sync item Done | §4.4 |
| F-8 | Replay filters by `(stream_type, event_type)` lists; index `events_branch_stream (branch_id, stream_type, seq)` | §5.8 step 3 |
| F-9 | Missed fires on the first tick (dry count at step 6), dispatched as ordinary fires; `StockReserved { stock_item_id, order_item_id, quantity }` per draw; `OrderPlaced` carries groups, lines, target, promise | §5.8 steps 6, 8; §5.9 steps 5, 7 |
| F-10 | Day-close checkpoint `engine_checkpoints`, written only when no order is in the engine; full replay from it | §5.8 snapshot schedule |
| F-11 | OQ4 closed: taps mandatory, `two_tap` default, tap rate measured from events in the first two pilot weeks | §7 OQ4, §9 |
| F-12 | "`setInterval` for fire-schedule ticks" → "the hub tick (01d `registerTick`)" | §5.1 |
| F-13 | Return to kitchen: `fix` and `remake` modes, no reason in the pilot, permission `mark-item-returned` | §4.2 |
| F-14 | Transition events keyed `order_item_id`; `previous_stage`, `next_stage`, `reason` are fields of the writing module | §4.2 |
| F-15 | The KDS learns fire times from 03a's `station_plan` catch-up part and frame | §5.9 step 11 |
| F-16 | Live capacity through `SetStationCapacity` (`manage-stations`, or the station's own KDS session for lane Off / On) | §4.7 live station capacity |
| F-17 | Test 11: the slip appears on the next `getAlertIntents` | §4.7 required tests |
| F-18 | Move to stock adds the portion to ready stock (`StockAdded { reason: 'moved' }` per draw + `StockReleased { reason: 'moved' }`), then reserves for waiting lines | §4.2 |
| F-19 | "Stock update" defined: `StockSet` below reserved, or `StockAdded` reserving for hidden full-cook lines | §4.7 hold-and-fire step 3 |
| F-20 | Fired-not-started items packed per station; packed Start `s`; estimate `s + prep + cook + carry` | §4.7 overrun handling |

### Changes in v1.8 (01d Notifications and requests v1.0, `docs/specs/01d_Notifications_Requests_Spec_v1.0.md` §4.5 C-F)

First bump under README R34. Approved with 01d v1.0 (developer, 2026-11-01). Each changed section carries a "Changed by 01d v1.0" marker.

| Row | Change | Where |
|---|---|---|
| F-1 | Void states mapped to 01d requests: PENDING raises a void approval request (in-range approvers first, then escalation); REJECTED notifies the table's order taker; OVERRIDDEN closes the request (04). Diagram unchanged | §4.5 |
| F-2 | "Warn waiters before an order slips" → "Warn the table's order taker …" (G0 N9) | §2 |
| F-3 | Android row: bundled assets + SQLite command queue; restaurant tablets in lock-task mode as device owner, updated from the hub (README R33) | §1 Stack |
| F-4 | Codes `ALERT_NOT_FOUND` (404), `REQUEST_NOT_PENDING` (409), `REQUEST_PIN_REQUIRED` (422) appended (01d §9); the "Adding codes" rule restated under R34 | §6.2 |
| F-5 | `GET /ws` auth: device token + session, or device token only (alert mode) | §6.3 |
| F-6 | Alert-mode connection described below the diagram | §5.4 |
| F-7 | Alert frames (`alerts_open`, `alert`, `alert_seen`, `alert_closed`) and the device → hub `receipt` frame | §6.5 |
| F-8 | Diagram box: hub tick (500 ms, `registerTick`): fires (03a) and alert steps (01d), each in its own transaction | §5.2 |
| F-9 | Replay reads only the stream types the engine reducers use, served by a `(branch_id, stream_type, seq)` index; `audit` receipts not replayed | §5.8 step 3 |
| — | Freeze note (D64) replaced by the R34 rule | header, §6.2, §9 |

### Changes in v1.7 (second independent review of v1.6)

| Review item | Decision | Where |
|---|---|---|
| 1 — Shared Standards + spec index | D59 | §6, `docs/specs/README.md` |
| 2 — inferred ItemDone intent; single_tap start in same txn | D60 | §4.7 |
| 3 — lock loss during BUILDING | D61 | §4.3, §4.7 |
| 4 — engine_version on snapshots | D62 | §5.8 |
| 5 — §8 RLS row, §5.2 diagram, §5.8 step 4, chrony-wait, backup hour | D63 (backup hour); rest editorial | §8, §5.2, §5.8 |
| 6 — OQ15 offline billing today | — (open question) | §7 OQ15 |
| 7 — final-version note | D64 | header |

Sections renumbered: Shared Standards is the new §6; Open questions, Deferred and What comes next are now §7, §8, §9.

### Changes in v1.6 (independent review of v1.5)

| Review item | Decision | Where |
|---|---|---|
| 1, 15 — OQ4 tap dependency | D43 | §4.7 completion facts, §7 OQ4, §9 field test |
| 2 — tick mutations as events, no re-fire | D44 | §4.7, §5.8 step 6 |
| 3 — swap engine state after COMMIT | D45 | §5.9 steps 8–9a |
| 4 — schema_version + upcasters; integer money | D46, D47 | §4.1 |
| 5 — clock guard, cloud offset, RTC battery | D48 | §4.7, §4.1, §5.5, §5.8 |
| 6 — batch 3(b) prep; load compatibility | D49 | §4.7 |
| 7 — single stock authority | D50 | §3.1, §4.7, §5.9 step 5 |
| 8 — table lock auto-release + TTL | D51 | §4.3, §5.9 step 4 |
| 9 — immutable events, sync cursor, contiguity | D52 | §4.1, §5.5 |
| 10 — hub replacement/restore + USB backup | D53 | §5.6, §5.8, §5.10 |
| 11 — mechanical tenant scoping | D54 | §3.4 |
| 12 — YAGNI: one framework, kiosk, cheapest cloud | D55, D56, D57 | §1, §5.1, §5.3, §8 |
| 13, 16 — PRA requirements; P1 blocker | D58 | §3.5, §7 OQ15 |
| 14 — Test 2 wording; §9 OQ list; status line | editorial (no decision) | §4.7 test 2, §9, header |

---

## §1. Header

### Stack

Decided in Phase 0. Recorded in CLAUDE.md. Summary:

| Layer | Technology |
|-------|------------|
| Monorepo | pnpm + Turborepo |
| Hub runtime | Node.js 22 LTS + Fastify 5 |
| Hub database | SQLite 3 — WAL mode, `PRAGMA synchronous = FULL` — via `better-sqlite3` |
| Hub deployment | systemd service, headless Ubuntu LTS mini PC; no Docker on restaurant hardware |
| Cloud runtime | Fastify 5 — same framework as the hub (D55) |
| Cloud database | Amazon Lightsail managed PostgreSQL 16, Standard plan (private mode) — ⚠️ Changed by 09 v0.12 (F-1): was "PostgreSQL 16 — smallest managed tier; free tier or credits where the account qualifies (D57)" |
| Cloud hosting | Amazon Lightsail, ap-southeast-1 (Singapore) — owner 2026-12-16 (README R40); ⚠️ Changed by 09 v0.12 (F-1): was "AWS ap-south-1 (Mumbai) — chosen on cost (D57); owner confirms in OQ10" |
| Real-time — LAN | WebSocket (`ws://`) hub ↔ devices; plain HTTP/WS on LAN (no TLS required on LAN) |
| Real-time — cloud | `@fastify/websocket` (`wss://`) for owner dashboard (D55) |
| Client — Android tablets | Capacitor shell loading the hub-served `/staff/` page (05b O-10); native alert service in its own process; restaurant tablets in lock-task mode as device owner (README R33); native updates by APK from the hub, UI by `ship-client` |
| Client — Windows cashier | Hub-served React app in Chrome or Edge kiosk mode; auto-start on Windows login; IndexedDB command queue (D56) |
| Client — KDS screens | React served directly by hub (`ws://hub-ip:port`); no offline shell |
| Client — pickup board (TV) | React served by the hub at `/board/` in Chrome / Edge kiosk mode on a paired kiosk PC whose profile is `board` (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-2): no tablet board in the pilot); display session, no person; recorded number clips as static assets, no TTS (⚠️ Changed by Foundation v1.18 owner review (OR-1): English only, 31 pieces composed into the token number) (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-6); 05a v1.0.7, 00 HPA v1.13 M96) |
| Customer status page | One hub-rendered page at `/t/<order_id>.<mac>` on the hub's separate public port (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-4)), on the customer's own phone over guest Wi-Fi; polls every 10 s (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-6); 00 HPA v1.13 M97, M98) |

> ⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, m-16): when v1.18 is approved, the same commit adds these two rows to the CLAUDE.md Stack table.
| Shared packages | `@pos/domain`, `@pos/events`, `@pos/engine` |
| Event IDs | ULID (`ulid` npm package — time-ordered, 128-bit random suffix) |
| Schema validation | Zod — all shared event and command schemas in `@pos/events` |
| Language | TypeScript throughout |

> ⚠️ Changed by 05b v1.0 (F-1): Android row was "React + Capacitor (bundled assets + local SQLite command queue); restaurant tablets in lock-task mode as device owner, updated from the hub (README R33)".
> ⚠️ Changed by 01d v1.0 (F-3): Android row was "React + Capacitor; assets bundled on device; local SQLite event queue".

### Tier rationale — T2 Production

Concrete races and invariants that T2 is needed to protect:

| Risk | T2 pattern used |
|------|-----------------|
| Two orders claim the last pre-cooked stock unit simultaneously (D7) | SQLite single-writer: stock check against the event-sourced stock projection inside `BEGIN IMMEDIATE`, then `StockReserved` event (D50) |
| Two order takers open the same table at the same time (D5) | Hub serialises events; second open rejected with current locker info |
| Void approved while cashier closes the bill (D11) | Hub rejects bill-close if any void is PENDING; state checked in same transaction |
| Power loss mid-write drops an event (D24) | `synchronous=FULL` + WAL; device retries until ack received |
| Cloud sync delivers duplicate events on retry | `INSERT … ON CONFLICT (event_id) DO NOTHING` (idempotent by ULID) |
| Sensitive actions untraceable | Immutable append-only audit log (required by E6 story); `events` is INSERT-only, enforced by SQLite triggers (D52) |
| Device retransmits a command already processed (D32) | `processed_commands` table: INSERT command_id + response in same transaction as event INSERT; repeated command_id returns stored response without writing new events |

T3 patterns (RLS, sagas, outbox per-table, stampede protection, load tests) are not justified at P1 scale (3 branches, ~10 concurrent devices per branch, ~200 orders/rush) and fail the YAGNI test. They are listed under §8 Deferred.

### Already implemented

Nothing. Greenfield.

### In scope — this spec

- Monorepo structure and shared package contracts
- Event store design (append-only, hub + cloud schemas)
- Sync protocol (hub → cloud, outbox via events table)
- Device pairing and hub discovery
- Authentication model (PIN + session + device token)
- Hub startup, snapshot, and power-loss recovery (D24)
- All key domain state machines (item lifecycle, table, order, void approval, timing engine)
- Timing engine architecture and state shape (`@pos/engine`)
- Cashier shift model (D21)
- Event schema versioning and money representation (D46, D47)
- Clock guard (D48), nightly local backup and hub replacement/restore (D53)
- Shared Standards for all modules: envelope, errors, endpoints, WS, naming, tests, migrations, folders (§6, D59)

### Out of scope — covered in per-module specs

- Full endpoint specs (Phase 3, one spec per module)
- Column-level data models with indexes (Phase 2, per module)
- UI and client implementation details
- Third-party integrations (FBR, WhatsApp, card terminals — post-pilot)
- E7–E14 stories (P2–P4). ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-8): **except** the takeaway customer status page (owner ruling R5, 24 Nov 2026: in the pilot; 00 HPA v1.13 §6.40, §6.41)

---

## §2. Objective

Every P1 capability, as bullets:

- Define floors, tables, kitchen stations (slot and batch types), and menus with cook times, serve modes, and pre-cooked stock
- Accept orders for dine-in, takeaway, parking, and delivery; calculate per-item ETAs from a deterministic timing engine before the order taker submits
- Lock tables while order takers are working; prevent concurrent edits to the same table
- Dispatch hold-and-fire events to kitchen display screens and thermal printers; coordinate sync items so they land at the table together
- Warn the table's order taker before an order slips past its promise; surface "X min late" on customer-facing pages without silently changing the original time
- Enforce role-based void and approval workflows with an item lifecycle state machine (five stages)
- Take cash, card (manual entry), and mixed-split payments; produce tax-compliant receipts
- Manage cashier shifts: float, petty cash, blind cash count, and shift variance; aggregate into a day-close Z report (D21)
- Provide a read-only remote owner view with sales, voids, discounts, payment method breakdown, sync status, and backup time — per branch and combined (D22)
- Run fully offline on local WiFi; sync events to cloud when internet returns
- Recover from a power cut in ≤ 90 seconds with no manual action (D24)
- Log every sensitive action in an immutable append-only audit trail
- Serve multiple branches of one tenant (P1 pilot: 3 branches of Arif Chatkhara)

> ⚠️ Changed by 01d v1.0 (F-2, G0 N9): "Warn waiters" → "Warn the table's order taker". The engine text (§4.7 `SlipWarned`, D3 boost row) is unchanged; who receives the warning is 03a's kind (01d §4.3).

---

## §3. Critical decisions and authority model

### 3.1 Authority table

| Domain | Single authority | Hub owns (live) | Cloud owns (canonical) | Must NEVER |
|--------|-----------------|-----------------|----------------------|------------|
| Live orders, ETAs, item stages | Hub (per branch) | Open orders, stage transitions, fire schedules, ETA state | Historical order records (replicated from events) | Cloud override live hub order state |
| Table locks | Hub (per branch) | Lock state, opener identity, last activity; auto-release on session expiry or lock TTL (D51) | (ephemeral; logged to audit) | Cloud release or create a table lock |
| Station queues and engine state | Hub (per branch) | Queue state, fire schedule, `EngineState` projection | (none) | Cloud dispatch `FireNow` events to a station |
| Live station capacity | Hub (per branch) | `capacityOverride` per station (manager setting, works offline — D37); capacity change is a recalculation trigger | (none) | Cloud modify live station capacity |
| Pre-cooked stock (D50) | Hub (per branch) | One stock projection derived from `StockSet` / `StockReserved` / `StockReleased` events; no separate stock table | Daily stock-setting history (from synced events) | Cloud decrement live stock; any hub code change a stock count except by appending one of those events ⚠️ Changed by 08d v1.0 (row F-2): this is the engine's **pre-cooked** stock only; purchased inventory (`ingredient`, `packet`) is a separate hub projection on the `inventory` stream (08 Part D) that the engine never reads |
| Print queue | Hub (per branch) | Queue, sent/acked state, reprint flags | (none) | Cloud add to or clear the print queue |
| Menu catalog | Cloud | Cached copy (read-only; refreshed on push) | Canonical menu, prices, station routes, combos | Hub write to the menu catalog |
| Item availability, live overrides | Hub (per branch) | Toggle per item (available/unavailable), live pre-cooked stock, scheduled overrides in effect | (availability events synced to cloud) | Cloud directly flip availability state on a live hub |
| Roles and permissions | Cloud | Cached copy (refreshed on push) | Canonical role definitions and staff-role assignments | Hub modify role definitions |
| Events | Shared | All events for its branch (INSERT-only); `sync_cursor.last_acked_seq` (D52) | All events for all branches (replicated) | Anyone UPDATE or DELETE an event row, hub or cloud |
| Staff PINs (D40) | Cloud | Cached argon2id hashes pushed from cloud, for offline PIN verification | Canonical argon2id hashes; PIN set and reset (requires internet — P1 limitation) | Hub create or modify a PIN hash; anyone store or transmit a plaintext PIN beyond the setting device |
| Cashier shift records | Hub (primary), Cloud (replica) | Live shift state, drawer amounts | Aggregated shift history | Anyone edit a closed shift record |
| Audit log | Hub (primary), Cloud (replica) | All audit entries for its branch | Aggregate across branches | Anyone delete or modify any audit entry |

> ⚠️ Changed by 04 (row F-3): on the hub the audit log is the projection `audit`, an **events-only** read model of a curated action list (04 §3.6, map `toAuditEntry` in `@pos/domain`); it is rebuilt from the event log and never edited. The cloud replica is built by 06 from synced events with the same map and the same events-only lookups (04 §4.3 To 06). Names are joined at read (00 v1.10 `staff_names`), never stored in the fold.

### 3.2 Multi-tenancy

Every persistent record carries `tenant_id` (subscription / restaurant group) and `branch_id` (physical location). The P1 pilot: one tenant (`arif-chatkhara`), three branch IDs. The hub process knows its `branch_id` from a startup config file and refuses all requests for other branches. Cloud APIs enforce both dimensions via JWT claims resolved from PostgreSQL.

### 3.3 Menu and config push

Menu items, station configs, and role definitions are canonical on the cloud. The hub caches them in SQLite. On change, the cloud adds a record to `hub_push_queue`; the hub fetches it on the next sync poll and hot-reloads in-memory state. If the hub is offline, the change queues and applies on reconnect.

**Config snapshot (D25):** every `OrderPlaced` event snapshots the config values for every item in the order — cook time, station, serve mode, prep buffer, batch `program_id` / `stock_program_id` (D49), `price_minor` (D47), tax class — into the event payload. Those snapshotted values are the source of truth for that order's ETA and billing for its entire lifetime. Any subsequent menu change applies only to future orders. There is no conflict rule blocking menu edits while open orders exist.

### 3.4 Mandatory tenant scoping (D30, D54)

Every cloud route that reads or writes tenant data is tenant-scoped from P1: the pilot already has three branches, and P3 adds paying tenants to the same database. D54 makes scoping **mechanical**, so it does not rely on code review:

1. **Default-on guard.** The cloud registers a root `onRoute` hook that attaches the tenant-scope `preHandler` to **every** route. The guard resolves `tenant_id` and `branch_id` from the authenticated JWT claims (owner routes) or the branch API key (sync routes) (⚠️ Changed by 05c v0.2 (row F-3), **carried when 05c is approved** (not normative before; not built before 05c is approved), ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7): or a **`webhook-endpoint`** credential, the tenant resolved from the endpoint id, for payment webhooks; 00 HPA v1.13 M55 (g)) and puts a frozen `TenantContext` on the request. A route opts out only by declaring `config: { tenantScope: 'none' }`; the only routes allowed to opt out are listed in one allowlist file (`/auth/login`, `/auth/refresh`, `/health`).
2. **Repository base class.** All data access goes through subclasses of `TenantScopedRepository`, whose constructor requires a `TenantContext`. Its query helpers always add `tenant_id = $1 AND branch_id = ANY($2)` to every WHERE clause. The raw database client is not exported from the data-access module, and a lint rule (`no-restricted-imports`) blocks importing it anywhere else.
3. **Tests that fail on a gap.** (a) A route-inventory test boots the app, collects every registered route through `onRoute`, and fails if any route lacks the guard and is not in the allowlist. (b) A repository test asserts that constructing a repository without a `TenantContext` throws. (c) A cross-tenant test calls every scoped route with tenant A's token and asserts that no tenant B row is ever returned.

### 3.5 Tax-authority integration (D9, D58)

D9 keeps all tax-authority transmission out of P1. D58 adds one conditional exception: **PRA (Punjab Revenue Authority) e-IMS integration is a P1 blocker if the pilot restaurant is required to issue PRA-integrated invoices** (OQ15).

What was checked (2026-10-23, secondary sources only; no PRA primary notice was found online, so it must be confirmed in OQ15):
- In late 2024 Punjab announced a phased integration of PRA's electronic invoice monitoring system (e-IMS) with restaurant POS systems, restaurants first. PRA reported about 2,500 restaurants registered and about 300 sales points integrated in that fiscal year.
- POS vendors describe the integration as mandatory for registered restaurants under the Punjab Sales Tax on Services Act 2012. Each invoice is posted to PRA and the receipt carries a PRA invoice number and a QR code that customers can verify in PRA's app.

Foundation impact, whatever the answer: bill close produces an `InvoiceIssued` event with integer-minor amounts (D47) and tax breakdown. If PRA is in P1, a hub-side **fiscal queue** (same shape as the print queue: durable, retried, acked) posts invoices to PRA when internet is available. Whether the receipt must wait for PRA's invoice number (online-only bill close) or may print first and post later decides the offline behaviour; that is part of OQ15 and is specified in the Billing spec.

> ⚠️ Changed by 05 (row F-3): **answered** (OQ15 answered by 05 v0.1, G1 Q1, M-15). The PRA adapter ships live in the pilot behind 05's fiscal port (G1-16); bill close never waits for the authority; the receipt prints first with "fiscal number pending" and the number posts later through the hub fiscal outbox (05 §3.15); the hub posts directly over HTTPS (K-16).

### 3.6 P1 basic remote owner view (D22)

The cloud exposes a read-only REST + WebSocket endpoint for the owner. It shows, per branch and combined:

- Sales total, order count, breakdown by payment method
- Void count and total value, discount count and total value
- Hub sync status (last synced event seq and timestamp)
- Last successful cloud backup timestamp

This is populated entirely from cloud projections derived from synced events. It does not hit any hub directly. Full analytics (promised vs actual, rush replay, leakage alerts) remain P2.

---

## §4. Domain rules and state machines

### 4.1 Event model

Every state mutation is an event, including mutations the fire scheduler makes on its own tick (D44). Events are appended only; no event row is ever updated or deleted, and the hub enforces this mechanically (D52). Projections are derived from events and are always rebuildable. This satisfies the "everything is an event" core principle and D24's recovery requirement.

**Event envelope — Zod schema in `@pos/events`:**

```typescript
const PosEventSchema = z.object({
  event_id:    z.string(),            // ULID; globally unique
  tenant_id:   z.string(),
  branch_id:   z.string(),
  stream_type: z.enum([               // aggregate type
    'order', 'table', 'station', 'stock',
    'shift', 'audit', 'hub', 'staff',
    'bill',                           // ⚠️ Changed by 05 (row F-1)
    'inventory',                      // ⚠️ Changed by 08d v1.0 (row F-1): purchased inventory, 08 Part D
  ]),
  stream_id:   z.string(),            // aggregate ID within stream_type
  event_type:  z.string(),            // e.g. "OrderPlaced", "ItemVoided"
  schema_version: z.number().int().positive(), // payload version for this event_type (D46)
  payload:     z.record(z.unknown()), // typed per event_type in the discriminated union
  occurred_at: z.number().int(),      // Unix ms — device clock (what happened)
  recorded_at: z.number().int(),      // Unix ms — hub clock (when hub committed)
  actor_id:    z.string().nullable(), // staff member ID; null for system/engine events
  device_id:   z.string(),
  seq:         z.number().int(),      // hub-assigned monotone counter per branch
});
```

`seq` is the sync position: gap-free and increasing per branch. The hub records how far the cloud has acknowledged in `sync_cursor` (§5.5, D52) and never marks the event rows themselves.

> ⚠️ Changed by 15 v0.2 (row F-1, v1.24): `stream_type` gains **`'purchase'`** (stream id = `order_id`, 8B: `join_id`) for purchase orders and joined petty cash; not replayed by the engine.
>
> ⚠️ Changed by 17 v0.4 (row F-1, v1.25): stream type `'audit'` also holds the three events of the forms (stream id = `business_day_id`); not replayed by the engine.
>
> ⚠️ Changed by 14 v0.3 (row F-1, v1.23): `stream_type` gains **`'supplier'`** (stream id = `supplier_id`) for the entries of a supplier's page; not replayed by the engine.

> ⚠️ Changed by 08d v1.0 (row F-1): `stream_type` gains **`'inventory'`** (stream ids `grn:`, `xfer:`, `waste:`, `sheet:<business_day_id>`) for purchased-inventory events (08 Part D S1); not replayed by the engine.

> ⚠️ Changed by 05 (row F-1): `stream_type` gains **`'bill'`** (stream id = `bill_id`) for bill, split, payment, invoice, credit, reopen and fiscal-answer events (05 K-2); `shift` keeps shifts, petty cash, counts and drawer opens; `hub` gets `ZReportIssued` and `OrdersCarriedOver`. No DB CHECK exists on `events.stream_type`; the Zod enum is the only place (`packages/events/src/envelope.ts`).

**Schema versioning (D46):** every event carries the `schema_version` of its payload. Stored events are never rewritten. When a payload shape changes, the new version gets a new Zod schema and an **upcaster** in `@pos/events`: a pure function `vN → vN+1`. Upcasters are chained so that any stored version reads as the latest one. Upcasting runs on read (hub replay, `applyEvent`, cloud sync ingest), so the engine and projections only ever see the latest version. A version may only add fields with defaults or rename or split fields; a change that cannot be expressed as a pure upcast must be a new `event_type`. **Adding a value to an enum in a payload is a shape change**: the event gets a new version whose upcaster is the identity (every old payload is a valid new one) and a fixture of its own, so a reader that validates against the old enum never sees the new value under the old version (precedent: `AdminBootstrapTokenIssued` v2, `StaffDirectoryApplied` v2, `AlertRaised` v3 – v5; 00 v1.13 `SessionStarted` / `SessionEnded` v2) (⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-4)). Each upcaster ships with a fixture test: a stored v1 payload upcast to latest equals the expected value.

**Money (D47):** every monetary amount everywhere (event payloads, command payloads, SQLite, PostgreSQL, API bodies) is an **integer count of minor currency units** (paisa for PKR). Field names end in `_minor` (e.g. `price_minor`, `tax_minor`, `total_minor`). The Zod type is `z.number().int()`; the column type is `INTEGER` in SQLite and `BIGINT` in PostgreSQL. Floats and decimal strings are never used for money. The currency is set per tenant (ISO 4217 code, `PKR` for the pilot). Tax and split calculations multiply in integers and round once, at the split total (05 §3.5), using the restaurant's configured rounding method (E8). Display formatting happens only in the client. ⚠️ Changed by 05 (row F-4): rounds once, at the split total (05 §3.5); was "at a point the Billing spec defines". ⚠️ Changed by 05 (row F-6): the currency stays set per tenant (one tenant = one country / currency). **One major unit = `10^exponent` minor units, the exponent being the currency's ISO 4217 minor-unit digits (PKR 2), from `currencyExponent(code)` (`@pos/domain`, an ISO 4217 table; an unknown code is refused where a currency is set — today only `seed-tenant`, 05 §4.5 row H-5). 05's billing code never assumes 100: it formats and rounds with the snapshot's code (top-level `currency_code`) and exponent (`billing.jurisdiction`).** The existing client formatters outside 05 still print `Rs` with 2 decimals (carried To 01a / 01c / 02b / 01d, 05 §4.3; changed when the first non-PKR tenant is sold). No envelope, event or schema change.

**Command schema — Zod schema in `@pos/events` (D32):**

```typescript
const PosCommandSchema = z.object({
  command_id:   z.string(),            // ULID; device-generated; idempotency key (D32)
  tenant_id:    z.string(),
  branch_id:    z.string(),
  command_type: z.string(),            // e.g. "SubmitOrder", "VoidItem"
  payload:      z.record(z.unknown()), // typed per command_type
  occurred_at:  z.number().int(),      // Unix ms — device clock
  actor_id:     z.string().nullable(),
  device_id:    z.string(),
});
```

**Hub event store (SQLite — hub app):**

```sql
CREATE TABLE events (
  event_id    TEXT    PRIMARY KEY,
  tenant_id   TEXT    NOT NULL,
  branch_id   TEXT    NOT NULL,
  stream_type TEXT    NOT NULL,
  stream_id   TEXT    NOT NULL,
  event_type  TEXT    NOT NULL,
  schema_version INTEGER NOT NULL,  -- D46
  payload     TEXT    NOT NULL,   -- JSON
  occurred_at INTEGER NOT NULL,
  recorded_at INTEGER NOT NULL,
  actor_id    TEXT,
  device_id   TEXT    NOT NULL,
  seq         INTEGER NOT NULL
);

-- Indexes
CREATE UNIQUE INDEX events_branch_seq ON events (branch_id, seq);
CREATE        INDEX events_stream      ON events (stream_type, stream_id, seq);

-- Immutability (D52): event rows can never be changed or removed
CREATE TRIGGER events_no_update BEFORE UPDATE ON events
  BEGIN SELECT RAISE(ABORT, 'events are immutable'); END;
CREATE TRIGGER events_no_delete BEFORE DELETE ON events
  BEGIN SELECT RAISE(ABORT, 'events are immutable'); END;

-- Sync position (D52): the only mutable sync state; one row per branch
CREATE TABLE sync_cursor (
  branch_id       TEXT    PRIMARY KEY,
  last_acked_seq  INTEGER NOT NULL DEFAULT 0,  -- highest seq the cloud has confirmed
  cloud_offset_ms INTEGER,                     -- cloud_now − branchNow at last sync (D48)
  updated_at      INTEGER NOT NULL
);

-- Command idempotency store (D32)
-- Written atomically with every event INSERT; stores the response for replay on retransmit.
CREATE TABLE processed_commands (
  command_id    TEXT    PRIMARY KEY,  -- device-generated ULID
  branch_id     TEXT    NOT NULL,
  response_json TEXT    NOT NULL,     -- JSON-serialised HTTP response body
  recorded_at   INTEGER NOT NULL      -- Unix ms
);
CREATE INDEX processed_commands_branch ON processed_commands (branch_id, recorded_at);
```

**Durability contract:** every event INSERT runs inside `BEGIN IMMEDIATE`. The transaction is committed with `PRAGMA synchronous = FULL` and `PRAGMA journal_mode = WAL`. The device receives an HTTP 200 ack only after `stmt.run()` returns without error. Every command carries a device-generated `command_id` (ULID); the hub writes the response to `processed_commands` atomically with the event INSERT in the same transaction (D32). Devices must resend any unacknowledged command on reconnect; the hub returns the stored response for a repeated `command_id` without writing new events.

**Idempotency check placement (D32):** the hub looks up `command_id` twice. The first lookup runs before `BEGIN IMMEDIATE` as a fast path. The second runs **inside** the transaction, right after `BEGIN IMMEDIATE` and before any precondition check. Two retransmits of the same command can both miss the first lookup; the single-writer lock makes the in-transaction re-check authoritative. If the re-check finds the row, the hub runs `ROLLBACK` and returns the stored response. The `processed_commands.command_id` primary key is the final backstop.

**Retention (D32):** a daily hub job deletes `processed_commands` rows older than 7 days (`DELETE FROM processed_commands WHERE branch_id = ? AND recorded_at < branchNow − 7 d`, served by `processed_commands_branch`). Seven days is far longer than any device-to-hub outage on the branch LAN. A command retransmitted after its row is pruned is treated as new.

### 4.2 Item lifecycle state machine (D10, D18)

```
                ┌──────────────────────────────┐
                │  Item added to order          │
                └──────────────┬───────────────┘
                               │
           ┌───────────────────▼───────────────────────┐
           │            stage 1: ADDED                  │
           │         (cooking not started)              │─── remove (adder; no approval needed)
           └───────────────────┬───────────────────────┘     └─ reserved pre-cooked stock
                               │                                released to pool (D18)
                               │  ItemStarted (Start tap, or inferred per the
                               │  station's completion_mode — D43)
                               │  FireNow does NOT advance stage — D29
           ┌───────────────────▼───────────────────────┐
           │            stage 2: COOKING               │─── void (role: void-item)
           │                                           │     → ready stock or wastage; reason required (D29)
           │                                           │─── move-to-stock (role: move-item-to-stock)
           └───────────────────┬───────────────────────┘     └─ goes to ready-stock pool (D18/D29)
                               │  Done tap
           ┌───────────────────▼───────────────────────┐
           │            stage 3: COOKED                │─── move-to-stock (role: move-item-to-stock)
           │          (not yet served)                 │     └─ enters ready-stock pool for reassignment
           └───────────────────┬───────────────────────┘
                               │  runner delivers / waiter marks served
           ┌───────────────────▼───────────────────────┐
           │            stage 4: SERVED                │─── mark-returned (role: mark-item-returned)
           │                                           │     └─ reason required → wastage or staff-meal log
           │                                           │─── resell (owner-enabled flag; default OFF)
           └───────────────────────────────────────────┘     └─ creates a ready-stock item (not stage-1; Group C)

Each transition emits its own fact event (naming rule §6.6, D59): ItemStarted,
ItemDone, ItemServed, ItemRemoved (stage 1), ItemVoided, ItemMovedToStock,
ItemReturned, ItemResold. Each carries: item_id, previous_stage, next_stage,
actor_id (null when source = 'inferred', D43), and reason (required at stages 2+).
```

Guard: before accepting a stage transition, the hub reads the item's current stage from the projection. If the current stage does not match the expected previous stage the command is rejected with `ITEM_WRONG_STAGE`.

> ⚠️ Changed by 02b v1.0 (F-1): **remove** at stage 1 needs `take-order` and, for dine-in, the table lock (02a `requireLock`) — not "the adder". A fired line that has not started (engine stage `added`) is still stage 1 and removable (03b prints a CANCELLED slip). A zone-served line is removable within `zone_undo_ms` (02b §3.5). Removal may be partial (`ItemRemoved.units`, 02b §3.5). **Served** is accepted only from a fired stage (fired-not-started, cooking, cooked); an unfired `added` line is never served (02b O16). Was: "remove (adder; no approval needed)".

> ⚠️ Changed by 03a v1.0 (F-13): the SERVED → returned transition has two modes (03a v1.0 §3.8a, D28). **`fix`** writes a new expedited ticket and leaves the served line unchanged. **`remake`** writes a new ticket and sets the served line to `returned` as wastage. No reason is asked in the pilot. Permission `mark-item-returned`, default Owner, Manager, Order taker (01b v1.5). The diagram label is unchanged.
>
> ⚠️ Changed by 03a v1.0 (F-14): events are keyed `order_item_id` (01c), not `item_id`. `previous_stage`, `next_stage` and `reason` are fields of the writing module (02, 03b, 04), not engine fields. Was: "Each carries: item_id, previous_stage, next_stage, actor_id …, and reason".
>
> ⚠️ Changed by 03a v1.0 (F-18): move-to-stock adds the portion to ready stock: `ItemMovedToStock` is followed by `StockAdded { reason: 'moved' }` per draw (none without a draw) and the reservation's `StockReleased { reason: 'moved' }`. Like any `StockAdded`, it then reserves for waiting lines (03a v1.0 §3.7).

> ⚠️ Changed by 04 (row F-1): a **void** past stage 1 gives every touched line a **disposition** fixed when the void is asked: `moved` (to pre-cooked stock), `wastage`, `staff_meal`, `other`, or `null` for a part never started (released, nothing cooked; a deal / item header is always `null`) (04 V3, §3.3). `moved` = `ItemMovedToStock` then `ItemVoided` of the same units in **one transaction** (one `stockEffects` array, 04 V4). `move-item-to-stock` is the **allowed-only** right to choose `moved` (01b v1.9 row B-2), never a separate refund path and never a way past `void-item`'s approval. The diagram labels are unchanged.

### 4.3 Table state machine (D5)

```
  ┌─────────┐                                          ┌──────────────────────┐
  │  FREE   │──── staff seats customer ──────────────►│      SEATED          │
  └─────────┘                                          └──────────┬───────────┘
       ▲                                                          │
       │                                               order taker sends OpenTable  
       │                                           (TableOpened + TableLocked) 
       │                                           ⚠️ Changed by 02a v1.0 (F-1): was "order taker opens table (fires TableLocked event)"
       │                                                          │
       │                                          ┌──────────────▼───────────────┐
       │                                          │  LOCKED (overlay on any       │
       │                                          │  state from SEATED onward)    │
       │                                          │  released by: close action,   │
       │                                          │  manager force-release        │
       │                                          └──────────────┬───────────────┘
       │                                                         │ order submit
       │                                          ┌──────────────▼───────────────┐
       │                                          │         ORDERED              │
       │                                          └──────────────┬───────────────┘
       │                                                         │ first item served (D31)
       │                                           ⚠️ Changed by 02b v1.0 (F-2): first **food** line served (02a v1.1 P-1d)
       │                                          ┌──────────────▼───────────────┐
       │                                          │       FOOD_ON_TABLE          │
       │                                          └──────────────┬───────────────┘
       │                                                         │ customer requests bill
       │                                          ┌──────────────▼───────────────┐
       │                                          │       BILL_REQUESTED         │
       │                                          └──────────────┬───────────────┘
       │                                                         │ payment closed
       │                                          ┌──────────────▼───────────────┐
       └──────────────── cleaned ─────────────────│      NEEDS_CLEANING          │
                                                  └──────────────────────────────┘
```

Lock is a separate projection (`table_locks` table), not embedded in the state machine, so state and lock can be queried independently. Conflict prevention: the hub's SQLite single-writer serialises all `OpenTable` commands. The second actor receives `TABLE_ALREADY_LOCKED` with the locker's name.

> ⚠️ Changed by 02a v1.0 (F-1): was "serialises all `TableOpened` commands". `OpenTable` on a FREE table writes `TableOpened` (the seating, state SEATED) and `TableLocked` in one transaction; there is no separate Seated step. The lock belongs to (staff, device) — 00 allows one live staff session per device — and moves to the same staff's other device (`TableLocked.replaced_device_id`). A submit re-acquires a free lock **for the holder only**. The full model (seatings, holder vs assignee, take-over, handover, move / merge / split, the `table_locks` tick) is 02a §3.

**Lock scope (D39):** LOCKED restricts only creating and editing orders on the table. The following actions do not require holding the lock and proceed with only the relevant role permission: marking items served, requesting the bill, closing the bill, and marking the table as needing cleaning. This ensures a waiter holding the lock cannot block service or checkout actions by other staff.

> ⚠️ Changed by 02b v1.0 (F-1): the list of actions that never need the lock adds send what's ready (release), boost, return to kitchen, comp, line weight and zone stock. Only `SubmitOrder` and `RemoveItems` call `requireLock` (02b O9).

**Lock auto-release (D51):** a lock belongs to the holder's **session**, not only the staff member. It is released automatically, with a `TableLockReleased` event (written by 02's own tick; ⚠️ Changed by 03a v1.0 (F-2): was "written by the fire-scheduler tick, D44"; the lock is no longer engine state) and the table colour updated on every device, when either:
- **Session ends:** the holding session logs out or passes its idle TTL (§5.7; the role's idle TTL from 01b — Order taker 15 min, Waiter 5 min, R21). `reason: 'session_expired'`.
  ⚠️ Changed by 02a v1.0 (F-2): was "(§5.7; 5 min default for order takers)".
- **Lock TTL:** `branchNow − lastActivityAt > table_lock_ttl_ms` (configurable per branch, default 10 min). `lastActivityAt` is refreshed by every command the holder sends for that table, including `TouchTableLock` (below). This covers a session kept alive by activity on another table. `reason: 'lock_ttl'`.

**Keeping the lock while building (D61):** BUILDING is device-local (§4.4), so a waiter who takes 10+ minutes over a large order sends no commands and would lose the lock. While the order screen for a locked table is open, the device sends `TouchTableLock { table_id }` at most **once per minute**. The hub:
1. checks that the caller's session holds the lock (otherwise `TABLE_LOCK_NOT_HELD`, 409);
2. if the last `TableLockTouched` for this lock is less than 50 s old, returns success **without writing**. This is the server-side rate limit, so a misbehaving client cannot flood the log;
3. otherwise writes `TableLockTouched { table_id, session_id }`; `applyEvent` sets `lastActivityAt`.

The lock state still changes only through events (D44). Volume is bounded at 1 event per open order screen per minute (≤ 600/hour for a 10-device branch). The touch also counts as session activity, so it keeps the idle session alive while the order screen is open.

Unsubmitted order edits live only on the device (BUILDING, §4.4) and survive the release. On the holder's next submit the hub re-checks the lock. If the table is free, the submit re-acquires the lock in the same transaction; if another actor now holds it, the hub returns `TABLE_ALREADY_LOCKED` with that actor's name. Manager force-release is unchanged and still audited.

### 4.4 Order state machine

```
  BUILDING ──submit──► OPEN ──all sync items Done───► READY ──served──► SERVED
                         │                                                    │
                         └──── bill close (either state) ───────────────────►┘
                                                                              │
                                                                           BILLED
  Any state before BILLED:
    ──all items voided──► CANCELLED
```

BUILDING is local state on the device only (no events sent). OPEN begins with the first `OrderPlaced` event. BILLED is set by **`OrdersBilled`** (every order type); `BillClosed { seating_id }` only drives the table's NEEDS_CLEANING (dine-in, at each bill's last close while the seating holds no other open bill; 02a `SeatingReopened` undoes it, 05 B14). A bill reopen writes `OrdersUnbilled` (02b), which returns the order to the state it had before BILLED. The diagram label "bill close" stays. ⚠️ Changed by 05 (row F-2): was "BILLED is set by `BillClosed`".

> ⚠️ Changed by 02b v1.0 (F-1): CANCELLED = every line **removed or voided** (`OrderCancelled`, written by 02b and by 04's voids through 02b's `lineChangeDrafts`). Was "all items voided".

> ⚠️ Changed by 03a v1.0 (F-7): READY = every sync item is Done (03a-g0 §3 #9). Was "all sync items cooked".

### 4.5 Void approval state machine (D11)

```
  ┌─────────────┐  void requested   ┌────────────────┐
  │   (none)    │──────────────────►│    PENDING     │
  └─────────────┘                   └───────┬────────┘
                                            │
                        ┌───────────────────┼─────────────────┐
                        │                   │                 │
               approve             reject            timeout override
          (role: approve-void)               (manager; rule must be ON)
                        │                   │                 │
                 ┌──────▼──┐        ┌───────▼──┐    ┌────────▼──┐
                 │APPROVED │        │ REJECTED │    │OVERRIDDEN │
                 └─────────┘        └──────────┘    └───────────┘
```

A PENDING void: excluded from bill total; blocks table close; raises a void approval request (01d): in-range approvers first, then escalation (01d §3.5). APPROVED: item removed from bill. REJECTED: item reinstated at full price; the table's order taker is notified. OVERRIDDEN: bill closeable; manager + reason logged; configurable rule must be explicitly ON (default OFF); closes the request (04, `alerts.close(…, 'overridden')`).

| §4.5 void state | 01d request |
|---|---|
| PENDING | `pending` (01d record, steps, escalation; 04 bill effect) |
| APPROVED | `approved` (04's `apply` removes the item) |
| REJECTED | `rejected` (04's `apply` returns `[]`, the item stays billed; requester gets the result; table's order taker notified through 01d `result_also_to`, 01d v1.2.5 D-2) ⚠️ Changed by 04 (row F-2) |
| OVERRIDDEN | **deferred — not built** (owner Q9, 04 §12.4) ⚠️ Changed by 04 (row F-2); was: closed `overridden` (04) |

> ⚠️ Changed by 01d v1.0 (F-1): was "sends urgent push to all `approve-void` holders" and "waiter notified". The diagram label "timeout override" stays as written; whether OVERRIDDEN needs a minimum waiting time is 04's rule (01d requests never expire, 01d §3.3).

> ⚠️ Changed by 04 (row F-2): **OVERRIDDEN is not built** (owner Q9, 04 §12.4 / §12.6 G-1); a pending void ends only by approve, reject or withdraw (WITHDRAWN = as if never asked, 04 V10). The diagram and the states-table row stay, marked deferred. **REJECTED:** the table's order taker (the holder) is notified by 01d's `result_also_to` hook (01d v1.2.5 row D-2), not by a 04 kind. **PENDING** is not subtracted by 02b's `seatingTotals`; 05 subtracts `pendingVoids(…).refund_minor` only (04 §4.2). **Day close is refused while any void is PENDING** (`409 DAY_CLOSE_BLOCKED`, 04 Q-DC, 01a v2.5 row A-1), so no pending void outlives its business day.

### 4.6 Cashier shift model (D21)

A **shift** belongs to one cashier and covers a contiguous period at the drawer. A **day** aggregates all shifts for a branch. Shifts and days are independent of calendar time; a shift can span midnight.

```
  Shift lifecycle:
  ┌──────────────┐  cashier opens   ┌────────────┐  cashier blind-counts  ┌────────────┐
  │   (none)     │─────────────────►│    OPEN    │───────────────────────►│   CLOSED   │
  └──────────────┘                  └────────────┘                        └────────────┘

  Day lifecycle:
    Day open → one or more shifts open and close → day close
    Day close is blocked until all shifts for the day are CLOSED.
    Day-close Z report: Σ sale invoices − Σ credit invoices of the day (05 §6.26);
    ⚠️ Changed by 05 (row F-4), see the note below.
```

> ⚠️ Changed by 05 (row F-4): a **shift is one person's money period** (float, payments by `shift_id`, petty cash, blind count, variance); a drawer belongs to one open shift; who took a payment and whose shift it lands in are separate (taken-by vs shift, 05 B11). Day close is also refused while an order is neither billed, cancelled nor carried over (05 B25). The **Z report = Σ sale invoices − Σ credit invoices of the day**, and **Σ of the day's shift takings = Z net + carried forward − brought forward**, both carried-forward figures counted on **open splits** (05 §6.26, H1-9 / owner R4, H2-3, H3-3; property test). Was: "Day-close Z report: sum of all closed shifts' floats, sales, voids, discounts, petty cash, and cash variances." The money rounding note is in §4.1 (Money, D47).

> ⚠️ Changed by 04 (row F-2): day close is also refused while any void request is PENDING (`409 DAY_CLOSE_BLOCKED`, 01a v2.5 row A-1; 05's own day close keeps this guard, 04 §4.3 To 05).

Each shift has: opening float, petty cash entries (with reasons), all payment transactions, a blind counted amount (entered before expected total is revealed), and the resulting variance.

### 4.7 Timing engine model (D13, D14, D16, D17, D23, D27, D33–D37, D42–D45, D48–D50)

`@pos/engine` is a pure TypeScript package — no I/O, no timers, no Node.js APIs. It is the only place that computes ETAs and fire schedules. It exports:

```typescript
// Rebuild full state from scratch (on hub startup)
function buildEngineState(events: PosEvent[]): EngineState

// Incremental update (on each new event)
function applyEvent(state: EngineState, event: PosEvent): EngineState

// Query: ETA for a set of items being added to an order (preview, no mutation)
function calculateETA(
  state: EngineState,
  items: ProposedItem[],        // item config + serve mode
  branchNow: number,            // current hub clock ms
): ETAResult[]

// Query: everything the fire-scheduler tick must record right now (D44).
// Pure: returns intents only. The hub turns each intent into an event,
// commits it, then applies it with applyEvent (D45).
function getTickIntents(
  state: EngineState,
  branchNow: number,
): TickIntent[]

type TickIntent =
  | { kind: 'FireDispatched';      itemIds: OrderItemId[]; loadId: string | null;
                                   stationId: StationId; dueAt: number;
                                   reason: 'scheduled' | 'early_fill' | 'pulled' }  // 03a v1.0 (F-2)
  | { kind: 'ReservationsShifted'; stationId: StationId; cause: 'overrun' | 'late_start';
                                   shifts: Array<{ itemId: OrderItemId; byMs: number }> }
  | { kind: 'ItemStarted';         itemId: OrderItemId; startedAt: number;
                                   source: 'inferred' }                       // single_tap (D60)
  | { kind: 'ItemDone';            itemId: OrderItemId; doneAt: number;
                                   source: 'inferred' }                       // auto_done (D60)
```

> ⚠️ Changed by 03a v1.0 (F-2): `TableLockReleased` left the engine (02 writes it from its own tick); `FireDispatched` gained `reason`; `SlipWarned` is no longer a tick intent: it is written per **table key** by the separate `fires_alerts` tick from `getAlertIntents` (03a v1.0 §3.6, §3.8, §6.1). The exact signatures are 03a v1.0 §6.1.

**Inferred completion facts (D60):** all intents from one tick are written in **one** transaction (D44). On a `single_tap` station, `getTickIntents` returns an `ItemStarted { source: 'inferred', startedAt: dueAt }` right after each `FireDispatched` for that station. The two events commit together, so an item is never fired without being started. On an `auto_done` station, `getTickIntents` returns `ItemDone { source: 'inferred', doneAt }` once `branchNow ≥ startedAt + prep_buffer_ms + cook_time_ms` and no tapped Done exists. A tapped Done that arrives later is rejected with `ITEM_WRONG_STAGE` (normal stage guard, §4.2).

**Tick mutations are events (D44):** the engine state changes **only** through `applyEvent`. The `fires` tick (§5.2, every 500 ms) calls `getTickIntents` and writes the engine intents in its own `BEGIN IMMEDIATE` transaction, commits it, then applies the events (D45). `SlipWarned` and the slip and overload alerts are written by the separate `fires_alerts` tick in its own transaction (03a v1.0 §3.6). ⚠️ Changed by v1.15 (owner 2026-11-23, STAB-7 review M-1), row P-3: `fires_alerts` also writes `LinePrioritized` (03a v1.2.8 §3.5.7), in one more transaction of its own after the slips, from a pure per-group due time, so an idle kitchen still opens no transaction. Was: `fires_alerts` wrote slips and alerts only. `FireDispatched { reason: 'pulled' }` is written by 03b's `GiveMeMore` command and `ReservationsShifted { cause: 'late_start' }` by 03b's `StartItem` (D16, D42), not by a tick. *⚠️ Changed by 03a v1.0 (F-2): was "writes one event per intent (`FireDispatched`, `ReservationsShifted`, `SlipWarned`, `TableLockReleased`) in a single `BEGIN IMMEDIATE` transaction".* Consequences:

- **No re-fire on restart.** `applyEvent(FireDispatched)` sets `firedAt` on the item or load. `getTickIntents` never returns a `FireDispatched` for an item or load whose `firedAt` is set. Replay restores `firedAt`, so a fire dispatched before a power cut is not dispatched again. Its kitchen ticket is recovered by the print queue (reprint), not by a new fire.
- **No repeated slip warnings.** `applyEvent(SlipWarned)` stores the last estimate per table key (`slips[key].last_estimate`, 03a v1.0 §3.8; ⚠️ Changed by 03a v1.0, F-2: was `lastSlipWarnedEstimate` on the order). A new `SlipWarned` is produced only when the estimated land time has grown by at least another `slip_threshold_ms` since the last warning. A re-raise also needs the previous alert to be closed (D44).
- **Bounded shift volume.** An overrun grows continuously, so cascade shifts (D42) are quantised to `cascade_step_ms` (default 60 000): each shift is rounded up to a whole step, and a five-minute overrun produces about five `ReservationsShifted` events, not one every tick.
- Replay of the event log alone rebuilds exactly the state the live hub had. Nothing is derived from wall-clock time during replay.

**Branch clock (`branchNow`):** the engine never reads a clock; the hub passes `branchNow` into every engine call. The hub derives it once per process from a boot wall-clock reading plus monotonic elapsed time:

```typescript
// captured once at hub process start, after replay (§5.8 step 3a)
const lastRecordedAt = maxRecordedAtInEventLog();      // 0 on first ever start
const wall           = Date.now();
if (wall <= lastRecordedAt) emitClockAlarm(wall, lastRecordedAt);  // D48
const bootWallMs = Math.max(wall, lastRecordedAt + 1);  // never earlier than the log
const bootMonoMs = performance.now();

// every engine call, fire-scheduler tick and recorded_at stamp
const branchNow = () => bootWallMs + (performance.now() - bootMonoMs);
```

`branchNow` is therefore Unix ms that never jumps backwards or forwards while the hub runs, even if the OS wall clock is stepped. The hub OS runs NTP (chrony) in **slew** mode once booted; it is never stepped while the hub runs, so `branchNow` and the OS wall clock stay within NTP drift of each other. Every `now` in §4.7, §5.8 and §5.9 means `branchNow`. Event `recorded_at` is stamped with `branchNow`; `occurred_at` stays the device wall clock (Group C).

**Clock guard (D48):** `branchNow` must never be earlier than the newest `recorded_at` already in the log. A dead RTC battery or an unsynced boot can make the OS clock start in the past.
- **At boot:** if `Date.now() ≤ max(recorded_at)`, the hub writes a `ClockAlarm` audit event `{ wall_ms, last_recorded_at, delta_ms, source: 'boot' }`, shows a red banner on the admin UI and every KDS, and starts `branchNow` at `max(recorded_at) + 1` (code above), so `recorded_at` and `seq` order stay consistent. Service continues: ETAs are relative and stay correct; only absolute clock times shown to people are wrong until NTP corrects them and the hub restarts during a quiet period.
- **At each sync:** the cloud returns `cloud_now` in every sync response. The hub stores `cloud_offset_ms = cloud_now − branchNow` (taken at the request midpoint) in `sync_cursor` (§4.1). If `|cloud_offset_ms| > clock_alarm_threshold_ms` (default 60 000), the hub writes a `ClockAlarm` event with `source: 'cloud_offset'`, at most once per hour while the condition holds. The cloud keeps the latest offset per branch for report correction; the hub never corrects its own clock from it.
- **Installation:** the RTC (CMOS) battery is checked and replaced on install (§5.8 installation checklist).

**Station types (D13):**

```
Slot station   capacity = N concurrent items
               A new item may start only when a slot is free for its entire cook duration.
               Station time covers the cook interval only; prep buffer happens off-station (D35).

Batch station  capacity = M items per load
               All items in a load start and finish together and run one cook
               program (D49): a load only contains items with the same program_id.
               Fire rule: never past the latest-start of the earliest-deadline item.
               freshness_window = 0 → only the earliest-deadline item's load fires;
               no other items pulled in (D17).
```

**ETA formula — slot station (D4, D27, D35):**

`start_at` is the earliest moment where the item's cook interval (excluding prep) fits within station capacity:

```
start_at = earliest t ≥ now such that for every instant s in [t + prep_buffer_ms, t + prep_buffer_ms + effective_cook_time_ms):
             count({ r in reservations | r.startsAt ≤ s < r.endsAt }) < capacity
ETA(item) = start_at + prep_buffer_ms + effective_cook_time_ms
Station reservation written: { startsAt: start_at + prep_buffer_ms, endsAt: ETA(item) }
```

The cook interval `[t + prep_buffer_ms, ETA)` is what occupies the station; prep happens off-station and does not block other items (D35). Checking the entire cook interval prevents a long item from being slotted into a gap that looks free at its start instant but closes before it would finish.

**ETA formula — batch station (D4, D14, D17, D27, D34, D49):**

```
candidate = first batch b where:
              b.startsAt > now                                           // batch not yet fired (D34)
              AND b.programId = item.programId                           // compatible load (D49)
              AND |b.items| < capacity                                   // room in batch
              AND b.endsAt ≤ item.target_land_time                       // item not ready late
              AND item.target_land_time − b.endsAt ≤ freshnessWindowMs   // not too early
if candidate:
  ETA(item) = candidate.endsAt
else:
  // new load: prep happens off-station (D35), so the load can start once prep is done
  // AND the station is free
  station_free_at = max(r.live_endsAt for r in reservations)     // now if no reservations
  load_start      = max(now + prep_buffer_ms, station_free_at)
  ETA(item)       = load_start + effective_cook_time_ms
  // new load reservation: { startsAt: load_start, endsAt: ETA(item) }

effective_cook_time_ms = stock_time_ms      if pre-cooked stock > 0
                       = full_cook_time_ms  otherwise
// At a batch station the cook time belongs to the program, not the item:
// effective_cook_time_ms = programs[item.programId].cookTimeMs, where
// item.programId = item.stock_program_id if pre-cooked stock > 0, else item.program_id (D49).
```

**Load compatibility (D49):** a batch station defines one or more **cook programs** (e.g. fryer at 180 °C for 6 min; reheat for 2 min). Each item routed to a batch station carries a `program_id`, and optionally a `stock_program_id` for reheating pre-cooked stock; both are snapshotted into `OrderPlaced` (D25). A load runs exactly one program: its `cookTimeMs` is the program's, and only items with the same `program_id` can join it. Items with different programs are never mixed in one load, even when capacity is free.

The `b.startsAt > now` guard prevents adding items to a batch that has already fired (D34). For immediate items at a batch station: join the earliest not-yet-fired load with room (`b.startsAt > now AND |b.items| < capacity`); if none exists, create a new load (Group C). ⚠️ Changed by 03a v1.2.11 (row F-R4-4): A **held** immediate item of a pickup order joins by the sync rule toward the pickup instead (freshness window capped by `max_early_ms`), else forms a held load (03a §3.5.8 PK-3). The two freshness conditions express opposite bounds: `b.endsAt ≤ target_land_time` prevents a late delivery; `target_land_time − b.endsAt ≤ freshnessWindowMs` prevents the item sitting cold. When `freshnessWindowMs = 0` these collapse to `b.endsAt = target_land_time`; only an exact-match batch qualifies.

**Completion facts and tap dependency (D43):**

The engine never reads taps directly. It consumes two facts per item: `ItemStarted { item_id, started_at, source }` and `ItemDone { item_id, done_at, source }`, where `source: 'tap' | 'inferred'`. Each station has a `completion_mode` that decides which facts the hub infers:

| `completion_mode` | Start | Done | Effect |
|---|---|---|---|
| `two_tap` (design default) | tapped | tapped | Full overrun detection (D33, D42), hold at pass |
| `single_tap` | inferred when `FireDispatched` is committed (`started_at = dispatch time`) | tapped | Overrun detection from dispatch time; no late-start detection. Overrides D29 for this station only. Replaces the KDS "skip-start" option |
| `auto_done` | tapped | inferred at `started_at + prep + cook` unless tapped earlier | No overrun can occur (`live_endsAt = planned_endsAt`); cascade never triggers; hold at pass releases on the inferred Done |

What depends on the tap-rate field test (§9, OQ4): only **overrun handling** (D33 live end, late-start shift, D42 cascade) and **hold at pass**. These read only the completion facts above, so switching a station between modes is a config change with no engine code change. The engine core (slot and batch ETA, reservation timeline, hold-and-fire, D34–D37, D49) does not depend on taps and can be coded now. The field test result sets the default `completion_mode` per station type.

**Overrun handling (D33):**

An item **overruns** when it is still COOKING past its planned station `endsAt`. The engine tracks a live end time:

```
// While item is in stage COOKING:
live_endsAt(item) = max(planned_endsAt, now)
```

The item's station occupancy extends in real time; any subsequent item on the same station must wait for `live_endsAt`.

> ⚠️ Changed by 03a v1.0 (F-20): **fired but not yet started** items are packed per station in fire order `(fire_ms, order_item_id)` against capacity. Each occupies `[s + prep, s + prep + cook)`, where `s`, its packed Start, is the earliest instant ≥ `max(fire, now)` at which that interval fits beside the COOKING items and the fired items packed before it. This holds until its Start. Prep begins at the Start tap, so an item not started at `now` occupies nothing before `now + prep`. A COOKING item keeps `live_endsAt = max(planned_endsAt, now)`. Every placement (submit `planOrder`, preview, re-plan, tick) uses the same `liveInterval` (03a v1.0 §3.3). The ADDED-past-fire estimate below is `s + prep + cook + carry`, with the packed Start `s`. The late-start shift (D42) then moves a later item only by how far the Start came after its packed Start.

**Late Start:** if Start is tapped after `latest_start` (`actualStartAt > latest_start`), the reservation shifts to the actual cook interval:

```
reservation = {
  startsAt: actualStartAt + prep_buffer_ms,
  endsAt:   actualStartAt + prep_buffer_ms + cook_time_ms,
}
```

**Estimated land time** (used for slip warnings and recalculation triggers — D33, D6):

```
// Item in stage COOKING (Start already tapped):
estimated_land_time = actualStartAt + prep_buffer_ms + cook_time_ms

// Item in stage ADDED, already past its latest_start (overdue to start):
estimated_land_time = s + prep_buffer_ms + cook_time_ms + carry_ms   // s = packed Start (F-20); s = now when no item is ahead

// Item in stage ADDED, still on schedule (now ≤ latest_start):
estimated_land_time = target_land_time   // unchanged
```

A slip warning fires when `estimated_land_time > target_land_time + slip_threshold_ms` (configurable per branch, default 120 000 ms, 01a v2.1 A-12). One warning per **table key** groups the table's orders (03a v1.0 §3.8).

> ⚠️ Changed by 03a v1.0 (F-5, F-20): was "`estimated_land_time > original_promise + slip_threshold_ms` (configurable, default 5 min)". The target is the engine's land time, so the order taker hears before the padded promise is blown (D11). Every estimate includes `carry_ms`, because the target is the land time at the point. The overdue-to-start estimate was `now + prep + cook`.

**Overrun and late-start cascade (D42):**

An overrun (`live_endsAt` growing past `planned_endsAt`) or a late Start (reservation shifted to the actual cook interval) can push one reservation into the next on the same station. The engine resolves this by cascading down that station's timeline:

```
// Computed, never applied in place (D44):
//   overrun    → getTickIntents returns a ReservationsShifted intent (cause 'overrun')
//   late Start → the Start command handler writes ItemStarted + ReservationsShifted
//                (cause 'late_start') in the same transaction
// For the affected station only. Deterministic given (state, branchNow).
for each reservation r on the station whose items are all still ADDED (fired or not), in startsAt order:
  if r overlaps capacity given the live intervals of all earlier reservations:
    needed = smallest delay so that [r.startsAt + needed, r.endsAt + needed) fits
    shift  = ceil(needed / cascade_step_ms) × cascade_step_ms   // quantised (D44)
    add { itemId: r.itemId, byMs: shift } to the intent
    (later reservations are checked against r's shifted interval)

// applyEvent(ReservationsShifted), for each shift:
//   r.startsAt += byMs; r.endsAt += byMs
//   item(r).latestStartAt += byMs          // unfired: FireNow moves later with it
//   item(r).estimated_land_time = r.endsAt  // fired: firedAt stays set, no second fire;
//                                           // KDS shows the new start time on the ticket
// COOKING items are never shifted; their live_endsAt already reflects reality.
// Batch station: same rule applied to whole loads not yet started (a load never overlaps the previous one).
```

- The cascade stays on the overrunning station. Reservations on other stations, including sync siblings of displaced items, do **not** move.
- An order's `target_land_time` does **not** change (D6, D23): the original promise is kept and lateness is shown as a slip. A slip warning goes to each affected table key whose `estimated_land_time > target_land_time + slip_threshold_ms` (⚠️ Changed by 03a v1.0 (F-5): was "each affected order … `original_promise` …").
- Sync siblings that finish on their original schedule wait at the pass (see **KDS hold at pass** below).

**Hold-and-fire (D14, D16, D23, D35, D36):**

Sync items are held at their cook interval, not dispatched at the earliest available slot. Before the sync capacity loop, **immediate items are tentatively reserved first** (D36); their station intervals count against capacity in all sync checks below. ⚠️ Changed by 03a v1.2.11 (row F-R4-1): **Except a pickup order** (`pickup_at_ms` in the future, 03a §3.5.8): its sync loop runs first, and its immediate items are then placed as **held lines** toward the pickup against the profile that includes the order's sync bookings (latest fit landing at the pickup; earlier if that slot is taken; later only when the kitchen cannot make it).

The resolution loop makes **full passes** over all sync items. Advancing `candidate_tlt` for one item can expose a new conflict for an item already checked in the same pass; a pass is only trusted when it completes with no advancement. Termination is guaranteed because `candidate_tlt` only increases and the number of reservations is finite.

```
// 1. Tentatively reserve immediate items (D36)
for each immediate item i:
  compute start_at using slot/batch ETA formula (against existing reservations only)
  tentative[station(i)] += { startsAt: start_at + i.prep_buffer_ms, endsAt: ETA(i) }

// 2. Candidate target land time — sync items only (D16).
//    ETA(i) here is the slot/batch formula against existing reservations only;
//    tentative immediate intervals are applied in step 3.
//    Immediate items are excluded; they land at their own ETA (a pickup order's: at the pickup, 03a §3.5.8 PK-2). Their tentative   // ⚠️ 03a v1.2.11 F-R4-2
//    intervals still count against capacity in step 3 (D36).
candidate_tlt = max(ETA(i) for all sync items in order)

// 3. Capacity check — full passes. On any advancement, continue checking the
//    remaining items in this pass, then repeat full passes until one pass
//    completes with no advancement.
//    Capacity checks use: existing station reservations ∪ tentative immediate intervals (D36).
repeat:
  all_fit = true
  for each sync item i:

    if station(i) is a slot station:
      // Station interval = [candidate_tlt − cook_i, candidate_tlt) — prep excluded (D35)
      interval_start = candidate_tlt − i.cook_time_ms
      for each instant s in [interval_start, candidate_tlt):
        if count({ r in (reservations ∪ tentative) | r.startsAt ≤ s < r.endsAt }) ≥ capacity:
          candidate_tlt += smallest advance that clears this conflict
          all_fit = false
          break s-loop   // exit instant loop only; continue remaining sync items

    else:  // batch station
      // "fits" for a sync item at a batch station means one of:
      //   (a) joins existing load b: b.startsAt > now
      //                              AND b.programId = i.programId          (D49)
      //                              AND |b.items| < capacity
      //                              AND b.endsAt ≤ candidate_tlt
      //                              AND candidate_tlt − b.endsAt ≤ freshnessWindowMs
      //   (b) creates new load with station interval
      //       [candidate_tlt − program(i).cookTimeMs, candidate_tlt)       — prep excluded (D35, D49)
      //       AND candidate_tlt − program(i).cookTimeMs ≥ now + i.prep_buffer_ms   (prep done in time)
      //       AND no overlap against any existing load on that station
      if not fits:
        candidate_tlt += smallest advance to the next time (a) or (b) holds
        all_fit = false

until all_fit  // repeat the full pass if any advancement occurred

target_land_time = candidate_tlt
// ⚠️ Changed by 03a v1.0 (F-3, F-19): re-planned on every submit within slack; the promise never
// moves; target and promise travel in OrderPlaced (03a v1.0 §3.5). "Stock update" = a StockSet
// below reserved, or a StockAdded that reserves for hidden full-cook lines (03a v1.0 §3.7).
// Was: "Fixed at submit. Recalculated only on void, boost, stock update, or capacity change (D23, D37)."
// ⚠️ Changed by v1.15 (owner 2026-11-23, STAB-7 review M-1), row P-4: a re-plan also re-places a priority group (03a v1.2.8 §3.5.7) first,
// toward its own priority land time; target and promise still never move. Was: no priority.

// 4. Write reservations and latest-start times
for each sync item i:
  latest_start = target_land_time − i.cook_time_ms − i.prep_buffer_ms
  write { startsAt: latest_start + i.prep_buffer_ms, endsAt: target_land_time } to station i  // slot (D35)
  — or join/create batch load ending at target_land_time                                        // batch

for each immediate item i:
  write { startsAt: fire(i) + i.prep_buffer_ms, endsAt: ETA(i) } to station i  // from tentative (D35); a pickup order's held line: 03a §3.5.8 PK-2   // ⚠️ 03a v1.2.11 F-R4-3
  dispatch FireNow at fire(i)   // start_at, or a held line's planned fire
```

**Intra-order collisions (D36):** when two sync items are on the same capacity-limited station, their hold intervals both end at `candidate_tlt` and always overlap. The engine serialises them: sort same-station sync items longest-cook-time-first; assign the first item the interval `[candidate_tlt − cook_A, candidate_tlt)`, then advance `candidate_tlt += cook_B` for the second item (giving it interval `[old_tlt, old_tlt + cook_B)` = `[candidate_tlt_new − cook_B, candidate_tlt_new)`). Each item gets its own individual land time; the order's `target_land_time` = the latest individual land time. The full-pass loop then checks whether the advanced `candidate_tlt` creates conflicts on other stations and repeats if so.

**KDS hold at pass (D36, D42):** when a sync item is marked Done while other sync items in the same order are not yet Done, the KDS and expo views show it as **HOLD AT PASS**: it is not sent to the table. When the last sync item in the order is Done, all of the order's sync items show as ready to run together. This covers staggered same-station items (D36) and siblings of an item delayed by a cascade (D42). Immediate items are never held.

**Live station capacity (D37):**

A manager may change a station's live capacity (`capacityOverride`) at any time through `SetStationCapacity`: a staff session with `manage-stations`, or the station's own KDS station session for lane Off / On (00 M30). This works offline. (⚠️ Changed by 03a v1.0 (F-16): was "from the hub admin UI".) Frozen lines are re-placed with the hidden ones (03a v1.0 §3.10). A capacity change is a recalculation trigger (extends D23): all reservations on the affected station are rebuilt with the new effective capacity; items that can no longer fit their current slot are moved to the earliest fitting time; slip warnings are emitted for every affected order.

**Station policy, item knobs, routing, freeze and auto-fill (D3–D10, D15, D16):** ⚠️ Changed by 03a v1.0 (F-4): each station has a policy (`waada_guard`, `edf`, `fifo`). Items carry knobs (`weight_pct`, `max_early_ms`, `max_carry_ms`, `max_late_ms`). Order types carry weights and promise padding, and stations carry a slack keep and an overload band. Lines route across a station's alternates to their point with a carry time, and a line is frozen `freeze_ms` before its fire. Idle units auto-fill from frozen, then hidden lines. The rules are 03a v1.0 §3.5, and the configuration is 01a v2.1 (A-1–A-13). ⚠️ Changed by v1.15 (owner 2026-11-23, STAB-7 review M-1), row P-2: items also carry a **max delay** (`max_delay_ms`, with a branch default; "no limit" becomes priority at 30 min), and a group late by more than it becomes **priority**: its waiting lines are re-placed first and may push other orders' waiting lines later (never a frozen, fired or COOKING line). This is a second, bounded displacement beside boost; the rules are 03a v1.2.8 §3.5.7 and the configuration 01a v2.7.4 (MD-1–MD-6). Was: no max delay; boost was the only displacement of other orders.

**Send what's ready and station pressure:** ⚠️ Changed by 03a v1.0 (F-6): `ItemsReleased` (D11) answers a slip. The group's Done sync lines go now, the "goes with" lines are expedited, and the rest stay sync at their old target (03a v1.0 §3.8). Station pressure (D20) is work waiting against capacity over a window, with amber / red bands and a `station_overload` alert (03a v1.0 §3.10).

**Reservation lifecycle:**

| Event | Effect on reservation timeline |
|-------|-------------------------------|
| Order placed — sync item | Write `{ startsAt: latest_start + prep_buffer_ms, endsAt: target_land_time }` to station (D35). ⚠️ Changed by 03a v1.0 (F-3): the station's unfired lines are re-planned within slack on every submit; the target and promise are copied into `OrderPlaced` and the promise never moves |
| Order placed — immediate item | Write `{ startsAt: start_at + prep_buffer_ms, endsAt: ETA }` to station (D35); for a pickup order the held placement of 03a §3.5.8 PK-2 (lands at `pickup_at_ms`) (⚠️ Changed by 03a v1.2.11 (row F-R4-5)) |
| Start tapped on time | Record `actualStartAt`; no reservation change |
| Start tapped late (`actualStartAt > latest_start`, D33) | Shift reservation to `[actualStartAt + prep_buffer_ms, actualStartAt + prep_buffer_ms + cook_time_ms)`; `live_endsAt = max(planned_endsAt, now)` while COOKING |
| `FireDispatched` (D44) | Set `firedAt` on the item or load; no reservation change; it is never fired again, including after replay |
| Overrun or late Start pushes into the next reservation (D42, D44) | `ReservationsShifted` event: later not-yet-started reservations on the same station move by the quantised shift; their `latestStartAt` and estimated land time update; `target_land_time` unchanged; slips for affected table keys past threshold on the next `fires_alerts` pass (⚠️ Changed by 03a v1.0, F-2, F-5) |
| Done (station reports item complete) | Set `reservation.endsAt = actual_done_time`; capacity freed from `actual_done_time` onward |
| Void (any stage before served) | Remove the item's reservation; recalculate `target_land_time` for remaining sync items in the same order (D23) |
| Boost (D3) | ⚠️ Changed by run 3 (R3-B-1) Retain the pickup time and set boosted=true. Schedule at the earliest feasible fit with no pickup floor, including the order’s own unfired held FIFO bookings. Keep other orders’ FIFO bookings fixed. Displace conflicting movable reservations and warn affected orders. Remove boosted drinks from the slip set. A drinks-only held slip resolves, and an unresolved sync group keeps its slip open. Whole-order readiness includes every live line (03a PK-5, Q-PK-9). |
| Priority (03a v1.2.8 §3.5.7) | ⚠️ Changed by v1.15 (owner 2026-11-23, STAB-7 review M-1), row P-1: a group whose planned ready time is later than its `target_land_time` by more than its max delay, with a waiting line causing it, is re-placed first (one hold-and-fire, so it still lands together; never before an item's "ready early" limit); other orders' **waiting (hidden)** reservations may move later; frozen, fired and COOKING reservations never move; its `target_land_time` and promise are unchanged; displaced orders past the slip threshold get slip warnings on the next `fires_alerts` pass, as after a boost. A second, bounded displacement beside boost; boost stays the one human-triggered promise-breaker. Was: no such row (Boost was the only row that displaced other orders' reservations) |
| Station capacity changed (D37) | Rebuild all station reservations with new effective capacity; emit slip warnings for displaced orders |

**Engine state shape:**

```typescript
interface EngineState {
  stations: Record<StationId, StationState>;  // slot or batch
  // The ONLY pre-cooked stock state on the hub (D50). Derived solely from
  // StockSet / StockReserved / StockReleased events; no SQL stock table exists.
  stock: Record<StockItemId, StockEntry>;   // ⚠️ Changed by 03a v1.0 (F-1): was Record<ItemId, number>
  orders: Record<OrderId, {
    targetLandTime: number | null;            // fixed at submit; recalc on void/boost/stock/capacity
    lastSlipWarnedEstimate: number | null;    // set by SlipWarned (D44)
    items: Record<OrderItemId, {
      stage: ItemStage;
      serveMode: 'immediate' | 'sync';
      latestStartAt: number | null;
      etaMs: number | null;
      firedAt: number | null;                 // set by FireDispatched; never re-fired (D44)
    }>;
  }>;
  // ⚠️ Changed by 03a v1.0 (F-1): tableLocks removed; the lock is 02's projection (§4.3)
}

interface SlotStationState {
  type: 'slot';
  capacity: number;                // from station config
  capacityOverride: number | null; // manager live override (D37); effective = capacityOverride ?? capacity
  // Sorted by startsAt. ETA search scans [t + prep, t + prep + cook) for each candidate t (D35).
  reservations: Array<{
    itemId: OrderItemId;
    orderId: OrderId;
    startsAt: number;        // ms — station occupancy start = start_at + prep_buffer_ms (D35)
    endsAt: number;          // ms — station occupancy end = ETA (both sync and immediate)
    actualStartAt: number | null;  // ms — when Start was tapped; null until stage 2 (D33)
  }>;
}

interface BatchStationState {
  type: 'batch';
  capacity: number;
  capacityOverride: number | null; // manager live override (D37)
  freshnessWindowMs: number;
  programs: Record<ProgramId, {    // load compatibility (D49)
    name: string;                  // e.g. "Fry 180 °C"
    cookTimeMs: number;            // every load of this program cooks this long
  }>;
  // Sorted by startsAt.
  reservations: Array<{
    loadId: string;         // ULID — identifies this batch
    programId: ProgramId;   // all items in the load share it (D49)
    items: OrderItemId[];
    startsAt: number;       // ms — station occupancy start; prep is off-station (D35)
    endsAt: number;         // ms — startsAt + programs[programId].cookTimeMs; updated on Done
    firedAt: number | null; // set by FireDispatched (D44)
  }>;
}
```

> ⚠️ Changed by 03a v1.0 (F-1): the authoritative shape is 03a v1.0 §3.3 (`EngineState` v3, `ENGINE_STATE_VERSION = 3`): `stock`, `business_day`, `config`, `stations` (a profile timeline per station), `orders`, `lines`, `slips`, `next_alert_due_at`, `slip_due`. The shapes above are kept to explain the semantics (reservations, loads, programs) and are not the code shape.

**Required unit tests for `@pos/engine`:**

Each test uses pure in-memory state; no I/O, no timers. All times are relative to an arbitrary epoch `T`.

| # | Test | Setup | Assert |
|---|------|-------|--------|
| 1 | Slot: future reservation blocks a long item | Capacity 1. Reservation A: `[T+10, T+30)`. Item B: `cook_time = 25 ms`, `prep_buffer = 0`. | `start_at(B) ≥ T+30`. The gap `[T+0, T+10)` is only 10 ms; `[T+0, T+25)` overlaps A, so B cannot start before T+30. |
| 2 | Hold-and-fire: single sync item lands at its slot-formula ETA (no advancement) | Capacity 1. Existing reservation `[T+5, T+20)`. Order with one sync item S, `cook_time = 20 ms`, `prep_buffer = 0`. `branchNow = T`. | Step 2: no free 20 ms interval before T+20, so `ETA(S) = T+40` and `candidate_tlt = T+40`. Step 3: S's interval `[T+20, T+40)` fits on the first pass; no advancement. `target_land_time = T+40`; `latest_start = T+20`; reservation `[T+20, T+40)` written. (Advancement in step 3 is covered by tests 5 and 7.) |
| 3 | Batch: item joins only when both freshness conditions hold | `freshnessWindowMs = 5 000`. Batch A: `endsAt = T+10 000`. Items with `target_land_time` of T+10 000, T+14 000, T+16 000. | T+10 000 joins A (exact match). T+14 000 joins A (diff = 4 000 ≤ 5 000). T+16 000 does NOT join A (diff = 6 000 > 5 000). |
| 4 | Done early frees capacity for next item | Capacity 1. Reservation A: `[T, T+20)`. Reservation B: `[T+20, T+40)`. Done event for A arrives at T+10. Item C: `cook_time = 5 ms`, added at T+11. | A's `endsAt` → T+10. `start_at(C) = T+11`; reservation `[T+11, T+16)` fits without overlapping B. |
| 5 | Hold-and-fire: advancing tlt for one item creates a new conflict for an already-checked item | Station X: capacity 1, reservation `[T+30, T+50)`. Station Y: capacity 1, reservations `[T+5, T+20)` and `[T+45, T+60)`. Two sync items: A on station X (`cook_time = 20 ms`), B on station Y (`cook_time = 20 ms`). ETA(A) = T+20, ETA(B) = T+40; initial `candidate_tlt = T+40`. Items checked B then A. | Pass 1: B's interval `[T+20, T+40)` fits; A's interval `[T+20, T+40)` overlaps `[T+30, T+50)` → tlt → T+70; `all_fit = false`. Pass 2 (repeat): B's interval `[T+50, T+70)` overlaps `[T+45, T+60)` → tlt → T+80; A's interval `[T+60, T+80)` fits; `all_fit = false`. Pass 3 (repeat): B's interval `[T+60, T+80)` fits; A's interval `[T+60, T+80)` fits. Final `target_land_time = T+80`. |
| 6 | Same-station sync items serialised (D36) | Capacity 1 slot station X, empty. Order with two sync items: A (`cook_time = 20 ms`, `prep_buffer = 0`), B (`cook_time = 15 ms`, `prep_buffer = 0`). Sorted longest-first: A then B. `branchNow = T`. | A reservation: `[T, T+20)`. B reservation: `[T+20, T+35)`. `target_land_time = T+35`. A's individual land time = T+20; B's = T+35. |
| 7 | Immediate item's tentative reservation blocks sync item on same station (D36) | Capacity 1 slot station X. Immediate item I: `prep_buffer = 0`, `cook_time = 10 ms`, tentative reservation `[T+5, T+15)`. Sync item S: `cook_time = 20 ms`, `prep_buffer = 0`. `branchNow = T`. | S's station interval `[candidate_tlt − 20, candidate_tlt)` must not overlap `[T+5, T+15)`. Earliest valid `candidate_tlt = T+35`; S's interval = `[T+15, T+35)`. |
| 8 | Overrunning item blocks next slot (D33) | Capacity 1 slot station. Item A: planned `endsAt = T+20`. `now = T+25` (A still COOKING). Item B: `cook_time = 10 ms`, `prep_buffer = 0`. | `live_endsAt(A) = T+25`. `start_at(B) ≥ T+25`; B cannot start until A's live end. B's ETA ≥ T+35. |
| 9 | Fired batch is closed to new joiners (D34) | Batch station, `freshnessWindowMs = 5 000`. Load L: `startsAt = T−5` (past), `endsAt = T+1 000`, 1 item, capacity = 3. Sync item X: `target_land_time = T+500` (within freshness window of L). | X does NOT join L (`L.startsAt ≤ now`). A new load is created for X. |
| 10 | Prep buffer does not occupy station (D35) | Capacity 1 slot station. Existing reservation R: `[T, T+8)`. Item A: `prep_buffer = 10 ms`, `cook_time = 20 ms`. `branchNow = T`. | A's station interval = `[T+10, T+30)` (prep not included). R ends at T+8 < T+10, so R does not block A. `start_at(A) = T`; ETA(A) = T+30. |
| 11 | Capacity reduction triggers recalculation (D37) | Capacity 2 slot station. Reservations: A = `[T+5, T+25)`, B = `[T+10, T+30)`. Manager sets `capacityOverride = 1`. | A and B now conflict (overlap `[T+10, T+25)` with capacity 1). Engine rebuilds: A keeps `[T+5, T+25)` (earlier); B moves to earliest fitting slot `[T+25, T+45)`. The slip for B's order appears on the next `getAlertIntents`, not in the capacity event (⚠️ Changed by 03a v1.0, F-17: was "Slip warning emitted for B's order"). |
| 12 | Overrun cascades down the station; promise unchanged (D42) | Capacity 1 slot station X, `completion_mode = two_tap`, `slip_threshold_ms = 3`, `cascade_step_ms = 5`. A (order O1): COOKING, planned `[T, T+20)`. B (order O2, sync, ADDED): reservation `[T+20, T+30)`, `target_land_time = T+30`. C (order O3, sync, ADDED): reservation `[T+30, T+40)`, `target_land_time = T+40`. O2 also has sync item B2 on station Y, reservation `[T+20, T+30)`. Tick at `branchNow = T+25`, A still COOKING. | `live_endsAt(A) = T+25`. B → `[T+25, T+35)`, `latestStartAt = T+25`. C → `[T+35, T+45)`, `latestStartAt = T+35`. B2 on Y unchanged `[T+20, T+30)`. `targetLandTime` of O2 = T+30 and O3 = T+40 (unchanged). Estimated land time O2 = T+35, O3 = T+45 → slip warnings for O2 and O3 (5 > 3). All of the above arrive as one `ReservationsShifted` intent plus two `SlipWarned` intents; `state` is unchanged until they are applied. |
| 13 | Replay does not re-fire (D44) | Slot station, item A `latestStartAt = T+10`. Event log: `OrderPlaced`, then `FireDispatched(A)` at T+10. Rebuild state with `buildEngineState(log)`; call `getTickIntents(state, T+60)`. Then a second log with the same `OrderPlaced` but no `FireDispatched`. | First log: no `FireDispatched` intent for A (`firedAt = T+10`). Second log: exactly one `FireDispatched` intent for A (missed fire). Calling `getTickIntents` twice on the same state returns the same intents (pure). |
| 14 | Batch loads never mix programs (D49) | Batch station, capacity 4, programs P1 (`cookTimeMs = 6 000`) and P2 (`cookTimeMs = 2 000`). Unfired load L (P1) with 1 item, `endsAt = T+10 000`. Sync item X has `program_id = P2` and `target_land_time = T+10 000`. | X does NOT join L, despite free capacity and an exact freshness match. A new P2 load is created whose station interval does not overlap L. |
| 15 | New batch load excludes prep from station time (D35, D49) | Empty batch station, program P (`cookTimeMs = 20`). Sync item X: `program_id = P`, `prep_buffer = 10`. `branchNow = T`. | ETA formula: `load_start = max(T+10, T) = T+10`; `ETA(X) = T+30`. Step 3(b): load interval `[T+10, T+30)`; `T+10 ≥ now + prep` holds. Reservation `[T+10, T+30)`, not `[T, T+30)`. |

---

## §5. Architecture

### 5.1 Monorepo layout

```
pos/
├── apps/
│   ├── hub/          Node.js 22 + Fastify 5
│   │                 SQLite event store, engine host, print queue, WS server
│   ├── cloud/        Fastify 5 + PostgreSQL (D55)
│   │                 Sync target, owner view API, menu admin, staff/roles
│   └── client/       React (TypeScript)
│                     Built once; Capacitor on Android, browser (kiosk) elsewhere (D56)
├── packages/
│   ├── domain/       @pos/domain  — TypeScript types, enums, value objects
│   ├── events/       @pos/events  — Zod schemas for every event + command type
│   └── engine/       @pos/engine  — pure timing engine (no runtime deps)
├── turbo.json
└── pnpm-workspace.yaml
```

`@pos/engine` has zero runtime dependencies and is fully unit-testable without a database or timer. The hub wraps it with I/O (reading events from SQLite, the hub tick (01d `registerTick`) for fire-schedule ticks; ⚠️ Changed by 03a v1.0 (F-12): was "`setInterval` for fire-schedule ticks"). The cloud imports it only for ETL and report validation.

### 5.2 Hub internal architecture

```
┌──────────────────────────────────── Hub process ───────────────────────────────────────┐
│                                                                                         │
│  ┌───────────────┐   ┌─────────────────────────────────────────────────────────────┐  │
│  │ HTTP/WS server│   │  Command handler                                            │  │
│  │ Fastify       │──►│  1. validate device_token + session_token                   │  │
│  │ port 3000     │   │  2. parse + Zod-validate command (@pos/events)              │  │
│  └───────────────┘   │  3. BEGIN IMMEDIATE (SQLite single writer)                  │  │
│         │            │  4. check preconditions against projections                 │  │
│         │            │  5. call @pos/engine pure function if ETA needed            │  │
│         │            │  6. INSERT events + processed_commands (seq = next val)     │  │
│         │            │  7. UPDATE projections; nextState = reduce(applyEvent)      │  │
│         │ ack only   │  8. COMMIT (synchronous=FULL); on failure: ROLLBACK,        │  │
│         │ after      │     discard nextState                                       │  │
│         │            │  9. engineState = nextState — only after COMMIT (D45)       │  │
│         │            │  10. respond HTTP 200 { data: … } to device                 │  │
│         │ commit     └─────────────────────────────────────────────────────────────┘  │
│         │                                    │ swap after commit (step 9)             │
│         │                     ┌──────────────▼─────────────────────────────────────┐  │
│         │                     │  In-memory EngineState                             │  │
│         ▼                     │  (@pos/engine — rebuilt from snapshot + replay     │  │
│  ┌──────────────┐             │   on startup per D24)                              │  │
│  │ WebSocket    │◄────────────│                                                    │  │
│  │ broadcaster  │             └────────────────────────────────────────────────────┘  │
│  │ (push events │                                                                      │
│  │  to devices) │             ┌────────────────────────────────────────────────────┐  │
│  └──────────────┘             │  Hub tick (500 ms, 01d registerTick):              │  │
│                               │  — fires (03a, D44), alert steps (01d)             │  │
│  ┌──────────────┐             │  — each in its own transaction                     │  │
│  │ Print queue  │◄────────────└────────────────────────────────────────────────────┘  │
│  │ (SQLite)     │                                                                      │
│  └──────────────┘             ┌────────────────────────────────────────────────────┐  │
│         │                     │  Sync agent (runs every 5 s while internet up)     │  │
│         │ ESC/POS             │  — SELECT events WHERE seq > last_acked_seq        │  │
│  ┌──────▼───────┐             │  — POST /sync/events → cloud                       │  │
│  │ Printers     │             │  — UPDATE sync_cursor on ack (D52)                 │  │
│  │ (USB/LAN)    │             │  — fetch hub_push_queue (menu/role changes)        │  │
│  └──────────────┘             └────────────────────────────────────────────────────┘  │
│                                                                                         │
└─────────────────────────────────────────────────────────────────────────────────────────┘
```

> ⚠️ Changed by 01d v1.0 (F-8): the box was "Fire scheduler (setInterval 500ms) — getTickIntents(state, branchNow) (D44) — commit events, then apply + push to KDS/print". One 500 ms loop (01d `registerTick`) runs the fire scheduler (03a) and the alert steps (01d), each in its own transaction, opened only when it has work.

### 5.3 Cloud architecture

```
┌──────────────────────── Amazon Lightsail ap-southeast-1 (R40) ────────────────────────┐
│                                                                                       │
│  ┌──────────────────────────────┐        ┌──────────────────────────────────────┐   │
│  │ Fastify API (systemd+Node22) │        │ PostgreSQL 16                        │   │
│  │                              │◄──────►│ — events (all branches, replicated)  │   │
│  │ POST /sync/events            │        │ — projections (owner view, reports)  │   │
│  │ GET  /owner/dashboard        │        │ — menu catalog (canonical)           │   │
│  │ WS   /owner/live             │        │ — staff, roles, permissions          │   │
│  │ POST /admin/menu             │        │ — hub_push_queue                     │   │
│  │ POST /admin/roles            │        │ — cashier_shift_aggregates           │   │
│  └──────────────────────────────┘        └──────────────────────────────────────┘   │
│                                                                                       │
└───────────────────────────────────────────────────────────────────────────────────────┘
       ▲
       │ HTTPS (sync agent, 5 s poll when internet available)
       │
   Hub (restaurant LAN)
```

> ⚠️ Changed by 09 v0.12 (F-2): was "AWS ap-south-1 (D57)" and "Fastify API (Docker — D55)". The API runs as one systemd service with Node 22, behind Caddy (TLS) on the same instance (09 §6.12).

Cloud does not push to the hub in real time. Config changes travel via `hub_push_queue` and are fetched on the next sync poll.

### 5.4 Real-time transport (LAN — WS)

```
Device                                        Hub
  │                                            │
  │── ws://hub-ip:3000/ws ───────────────────►│
  │   Headers: Authorization: Bearer <device_token>
  │   Query:   ?session=<session_token>&last_seq=<N>
  │                                            │
  │◄── catch-up snapshot (all open state      │
  │     relevant to device role,              │
  │     + events seq > N)  ───────────────────│
  │                                            │
  │◄── event push (each new committed event) ─│
  │    { event_id, event_type, payload, seq }  │
  │                                            │
  │── ack: { last_seq: N } ──────────────────►│  (device acks batches)
  │                                            │
  │── reconnect (exponential backoff, max 5s) ►│  hub re-sends catch-up on reconnect
```

The catch-up on reconnect means KDS screens re-render automatically after hub restart (D24) with no manual refresh.

A second, session-less connection (**alert mode**, 00 M12) authenticates with the device token alone and carries only alert frames (`alerts_open`, `alert`, `alert_seen`, `alert_closed`) and device → hub `receipt` frames; no catch-up, no event push (01d §3.7).

> ⚠️ Changed by 01d v1.0 (F-6): alert-mode paragraph added.

A third kind of connection, **display mode** (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-4); 00 HPA v1.13 §6.21), carries a **display** session (the TV pickup board, §5.7): its `catch_up` holds only the board's own read, and after each commit that touches the board (~~after each commit~~, ⚠️ Changed by Foundation v1.18 hostile run 2 (R2-m-1)) it receives one `display_hint { seq, order_ids }` frame (order ids only) on which the board re-reads its query. It never receives event payloads, alerts or audience frames, so no customer name or phone reaches a shared screen (owner ruling R3).

### 5.5 Sync protocol (hub → cloud) (D48, D52)

```
Hub                                                    Cloud
 │                                                       │
 │── POST /sync/events ─────────────────────────────►   │
 │   {                                                   │
 │     branch_id,                                        │
 │     tenant_id,                                        │
 │     from_seq: sync_cursor.last_acked_seq + 1,        │
 │     events: [ seq from_seq … from_seq+n−1, n ≤ 500 ]  │
 │   }                                                   │
 │                                                       │─ contiguity check (below)
 │                                                       │─ INSERT events
 │                                                       │  ON CONFLICT (event_id) DO NOTHING
 │                                                       │─ last_received_seq = max seq
 │                                                       │─ update projections
 │                                                       │─ return push_queue items
 │                                                       │
 │◄── { last_received_seq, cloud_now, push_queue } ─────│
 │                                                       │
 │── UPDATE sync_cursor                                  │
 │   SET last_acked_seq = last_received_seq,            │
 │       cloud_offset_ms = cloud_now − branchNow (D48)  │
 │                                                       │
 │── apply push_queue (menu/role updates)                │
```

**Immutable events (D52):** sync never writes to `events`. The only state that changes is the single `sync_cursor` row (§4.1). Pending events are `seq > last_acked_seq`, read through the `events_branch_seq` index.

**Contiguity (D52):** the cloud stores `last_received_seq` per branch and accepts a batch only when:
- the batch's seqs are contiguous (`from_seq, from_seq+1, …` with no gaps), **and**
- `from_seq ≤ last_received_seq + 1`. A batch that starts at or below `last_received_seq` is a retransmit; its overlap is dropped by `ON CONFLICT (event_id) DO NOTHING`.

Otherwise the cloud writes nothing and replies `409 { "error": { "code": "SYNC_SEQ_GAP", "details": { "last_received_seq": N } } }` (envelope §6.1). The hub then sets `last_acked_seq = min(last_acked_seq, last_received_seq)` and resends from there. A gap therefore cannot be silently skipped. Since the cloud's copy is gap-free, it is a usable source for hub restore (§5.10).

Sync is idempotent by ULID event ID and by seq. Batch size ≤ 500 events; if more are pending, the hub polls again immediately after the ack.

### 5.6 Device pairing

**First-run provisioning (D38, OQ12):** `hub:3000/setup` exists only while the hub is unprovisioned (no `branch_id` or branch API key in hub config). It is protected **by the one-time branch registration code only**: no manager PIN can exist yet, because PIN hashes reach the hub only through cloud sync (D40). The installer enters the code; the hub exchanges it with the cloud over HTTPS for the branch API key and `branch_id`, stores both, and writes a `HubProvisioned` audit event. The code is single-use and is consumed by the cloud on exchange. Once provisioned, `/setup` returns 404 permanently, and all later admin access goes through the `/admin` manager PIN session below. A registration code is either **new-branch** (creates the branch) or **replace-hub** (bound to an existing `branch_id`; starts the restore flow in §5.10, D53).

```
Setup flow (admin, LAN only):
  1. Admin opens hub:3000/admin in a browser on the LAN.
     The admin UI requires a manager PIN session (D38):
     POST /admin/auth { staff_id, pin } → { admin_session_token }
     (same argon2id verification as device PIN auth; all /admin/* requests carry X-Admin-Session header)
  2. Manager generates a pairing QR (requires "manage-devices" permission — D38):
     POST /admin/devices/pairing-token → { hub_ip, hub_port, pairing_token }
     — pairing_token: 256-bit random, single-use, 10-minute TTL
     — DevicePairingTokenGenerated event written to audit log (actor = manager)
  3. Staff member scans QR on their device (Capacitor app)
  4. Device POSTs { pairing_token, device_name, device_type }
     to hub POST /devices/pair
  5. Hub verifies pairing_token; creates device record; returns device_token
     — device_token: 256-bit random, non-expiring until explicitly revoked
     — hub stores only SHA-256(device_token) (D53: backups never hold usable tokens)
     — DevicePaired event written to audit log
  6. Device stores device_token in secure storage; uses in all future requests
  7. Manager can revoke any device from hub admin (requires "manage-devices" permission);
     device_token invalidated; DeviceRevoked event written to audit log
```

Device tokens are hub-only (never synced to cloud). A device is authenticated to the hub; a staff member is authenticated within the session on top of the device.

> ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-3): **every device type now pairs by request** (00 HPA §6.30–§6.32, 05a §6.1–§6.3): the device shows a code, someone with `manage-devices` approves it on one form with the device's **profile** (name, kitchen station or screens, who may use it). The token flow above (steps 2–5) is history (removed by 05a, 00 v1.12.3). The **pickup board** is such a profile (`screens = ['board']`) on an ordinary paired `cashier_kiosk` (a tablet board is deferred, run 1 M-2); it is not a device type (owner ruling R7).

### 5.7 Authentication model

**LAN devices → Hub:**
- Every request: `Authorization: Bearer <device_token>` (identifies the device)
- Mutating requests additionally carry: `X-Session-Token: <session_token>` (identifies the staff actor)

**Staff → App (PIN login — D28):**
- Device sends `POST /auth/pin` with `{ staff_id, pin }` — PIN is transmitted as plaintext over the staff WiFi network (staff network is separate from the guest network; see network separation below)
- Hub verifies the PIN against a stored argon2id (preferred) or bcrypt hash; if match: returns `{ session_token, staff_id, role_ids, display_name }`
- Lockout: 5 consecutive failed attempts for the same `staff_id` lock the account for 15 minutes (configurable); lockout clearable by a manager (D28); lockout event written to audit log. Per-device rate limit (Group C): ≥ 10 failed attempts from the same `device_id` within 5 minutes triggers a 15-minute device lockout regardless of which `staff_id` attempted.
- Session token: 256-bit random, stored in hub SQLite
- Session TTL: configurable per role; default 5 minutes idle for order takers, 1 hour for managers
- Auto-logout: hub rejects session_token if idle longer than the role's configured TTL
- No internet required for PIN auth; hub is the authority for its branch's PIN store

**Session kinds (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-2); 00 HPA §3.4):** `staff` (PIN, per-role idle TTL), `admin` (PIN, `/admin/*`), `station` (a KDS bound to one station; no person, no PIN, no idle TTL), and **`display`**: the TV pickup board, opened by `POST /auth/display` on a paired `cashier_kiosk` whose profile is `board` (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-2): pilot boards are kiosk PCs in Chrome / Edge kiosk mode; a tablet board is deferred, owner decision OD-2, R33); no person, no PIN, no idle TTL; it may read only the board's query and hold a display-mode socket (§5.4), and events it causes carry `actor_id = null`. A staff PIN is refused on a board device, and a board is never an alert recipient nor holds an alert-mode connection (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-2); 01d v1.3.7 row D-5).

**PIN distribution (D40):**

PIN lifecycle:
1. Owner or manager sets or resets a staff PIN in the cloud admin UI. The setting device hashes the PIN with argon2id locally before any transmission; the plaintext PIN never leaves the setting device.
2. Cloud stores the argon2id hash only.
3. On the next hub sync, the cloud pushes the new hash to every hub where the staff member is assigned; the hub stores it in the local staff table for offline verification.
4. Adding a new staff member or resetting a PIN requires an internet connection (P1 limitation). The hub cannot create or update PIN hashes on its own; it only receives hashes pushed from the cloud.

**Network separation (D28):**
- Staff WiFi (hub SSID) is physically or logically separate from the customer guest network
- The hub rejects all staff API traffic (POST /auth/pin and all write commands) that arrives from IP ranges belonging to the guest network; guest network ranges are set in hub config at installation. ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-1): in the hub this is the guest-network guard on **every route of the main listener except** `/health` (reduced body); ⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-4): no route of the main listener is exempt; the status page below has its own listener.
- ~~Customer-facing routes (order tracking pages) are served on a separate path with no staff auth requirement~~ ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-1; owner ruling R5): the **customer status page** is the one customer-facing surface in the pilot. `GET /t/<order_id>.<mac>` (a self-contained page) and `GET /t/<order_id>.<mac>/status` (its JSON read, polled every 10 s) form the route group **`public`**. ⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-3, M-4): they are served by a **separate listener** on `public_status.port` (default `http_port + 1`) that registers only these two routes, with the host guard, the link check and an in-memory rate limiter (valid links charged per order, invalid ones per IP), and no guest-network, device or session guard; ⚠️ Changed by run 3 reconcile (d): it starts only on a provisioned hub with a loaded `status_link_key` and `public_status.enabled` set by the installer after checking the router (00 v1.13 R3-M-7). The main listener keeps the guest-network guard on every route. The link is the order id plus the first 80 bits of `HMAC-SHA256(status_link_key, "pos-status-v1:" ‖ branch_id ‖ ":" ‖ order_id)` in Crockford base-32, checked in constant time; `status_link_key` is a hub secret made at provision, kept only in the hub config file (never SQLite, backups, sync or logs; never the backup key). The link answers until 2 h after the order's business day closes, and never longer than 36 h after the start of that business day (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, m-3)). The builder `statusLink(order_id)` returns `null` while the page is off, without a hub address, or for an order id that is not a ULID (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-3)). ⚠️ Changed by run 3 reconcile (d): `statusLink` also returns `null` without a loaded key or a successfully bound, active public listener on a provisioned hub (00 v1.13 R3-M-7). Tier 1 returns `null`. Accepted (owner): the order id shows when the order was placed, and the link travels as plain HTTP on the guest Wi-Fi (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, m-13)). The page shows the token, the stage, a ~ready time and item names with quantities, never prices, the customer's name or phone. The router lets the guest network reach only the hub's IP and **public port** (00 HPA §7.13; ⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-4)). Ordering or paying from a customer phone stays P2.

**Hub → Cloud (sync):**
- `Authorization: Bearer <branch_api_key>` — issued by cloud at branch registration; stored in hub config file

**Owner → Cloud (owner view):**
- `POST /auth/login` with email + password → cloud issues JWT (access token 1 h, refresh token 30 d)
- JWT claims include `tenant_id` and `allowed_branch_ids`; enforced by the default-on tenant guard (§3.4, D54)

### 5.8 Hub startup and power-loss recovery (D24)

Target: hub fully operational within 90 seconds of power returning, no manual action.

**Installation checklist** (installation, not runtime; each item ticked in the install record):
- SSD storage (write-ahead log survives power cuts faster than HDD)
- BIOS "power on after AC loss" enabled
- Hub, router, and kitchen printers on a UPS
- RTC (CMOS) battery checked; replaced if older than 2 years or if the BIOS clock was wrong at install (D48)
- BIOS clock set to UTC; chrony installed (not systemd-timesyncd). Enable `chrony-wait.service` (`chronyc waitsync`, ordered before `time-sync.target`) with a drop-in setting `TimeoutStartSec=30s`, so the wait fits inside the 90 s budget. `hub.service` has `After=time-sync.target` and `Wants=time-sync.target` (not `Requires=`), so a failed or timed-out wait never blocks the hub. Do **not** use `systemd-time-wait-sync.service`: it waits on systemd-timesyncd and does not reliably detect chrony sync. Confirm the installed unit with `systemctl cat chrony-wait.service`. After the wait, chrony slews only (D48)
- USB backup drive labelled `POSBACKUP` plugged into the hub, mounted at a fixed path, and kept in the same locked enclosure as the hub (D53)

**Startup sequence:**

```
systemd triggers hub process
  │
  ├─ 1. Open SQLite with WAL + synchronous=FULL
  │
  ├─ 1a. Apply pending migrations (§6.8): pre-migration backup copy first;
  │      each file in its own transaction; refuse to start on checksum mismatch
  │
  ├─ 2. Load latest engine_snapshot (D62):
  │      SELECT * FROM engine_snapshots
  │      WHERE branch_id = ? ORDER BY taken_at DESC LIMIT 1
  │      if snapshot.engine_version ≠ ENGINE_STATE_VERSION (exported by @pos/engine):
  │        skip the snapshot; state = empty; replay from seq 0 (full replay);
  │        take a fresh snapshot once startup completes
  │
  ├─ 3. Replay events since snapshot:
  │      SELECT * FROM events WHERE branch_id = ? AND seq > snapshot.last_seq
  │        AND stream_type IN (<the stream types the engine reducers use>)
  │        -- ⚠️ Changed by 03a v1.0 (F-8): filtered by the (stream_type, event_type)
  │        -- lists of 03a v1.0 §3.12; index events_branch_stream (branch_id, stream_type, seq)
  │      ORDER BY seq ASC
  │      (served by an index on (branch_id, stream_type, seq); `audit` events,
  │       01d receipts ≈ 30k/day, are not replayed into EngineState)
  │      → for each event: state = applyEvent(state, upcast(event))   (D46)
  │
  ├─ 3a. Clock guard (D48):
  │      lastRecordedAt = SELECT MAX(recorded_at) FROM events WHERE branch_id = ?
  │      if Date.now() ≤ lastRecordedAt: write ClockAlarm event (own transaction, first write)
  │      start branchNow at max(Date.now(), lastRecordedAt + 1)
  │
  ├─ 4. Consistency check on projection tables:
  │      Compare max(seq) in each projection table against max(seq) in events.
  │      If projections are stale: rebuild them from the events table (replay
  │      seq > projection's max seq through the projection writers). Never from
  │      EngineState: projections hold data the engine does not (bills, shifts, audit).
  │
  ├─ 5. Resume print queue:
  │      SELECT * FROM print_jobs WHERE acked_at IS NULL ORDER BY created_at ASC
  │      — If sent_at IS NOT NULL: set is_reprint = 1, re-enqueue
  │      — If sent_at IS NULL:     enqueue normally
  │      ⚠️ Changed by 03c v1.0.1 (F-1): pending = acked_at IS NULL AND cancelled_at IS NULL; a sent-not-acked
  │      job gets is_reprint = 1 and sent_at = NULL and is re-sent in created_at order (03c §3.7, resumePrintQueue)
  │
  ├─ 6. Dispatch missed fires (D44):
  │      intents = getTickIntents(state, branchNow)
  │      — returns FireDispatched only for items/loads with firedAt = null, so
  │        fires already dispatched before the outage are NOT re-fired; their
  │        tickets are covered by step 5 (reprint)
  │      — ⚠️ Changed by 03a v1.0 (F-9): step 6 only counts the missed fires (dry run);
  │        they are dispatched as ordinary fires by the first `fires` tick (no 'missed'
  │        reason; derived from due_at vs HubStarted). Slips come from `fires_alerts`.
  │      write all intents as events in one transaction; COMMIT; then apply (D45)
  │      push FireNow to KDS WS (on connect) + print queue for each FireDispatched
  │
  ├─ 7. Open HTTP + WebSocket server; begin accepting connections
  │      Devices reconnect; hub sends catch-up on each WS connect
  │
  └─ 8. INSERT HubStarted event into audit log:
         { hub_down_at: last_beat from hub_heartbeat (written every 60 s — D41),
           hub_up_at: now, events_replayed: count, missed_fires: count }
         -- ⚠️ Changed by 03a v1.0 (F-9): missed_fires = the step-6 dry count (00 v1.7 H-1)
         Then start the heartbeat writer: every 60 s, UPDATE hub_heartbeat SET last_beat = now()
```

> ⚠️ Changed by 01d v1.0 (F-9): step 3 reads only the stream types the engine reducers use (was every event since the snapshot). The exact stream list and the index are 03a's (01d §4.3 To 03a); 03a adds the index if `events_stream` does not serve it.

**Nightly local backup (D53):**
- At `backup_time`, the hub copies the database with the SQLite online backup API (`db.backup()` in better-sqlite3) to `POSBACKUP/pos-<branch_id>-<YYYYMMDD>.sqlite`. Writes continue during the copy.
- **`backup_time` default (D63):** the start of the branch's **quietest hour**: the local hour with the fewest committed events, averaged over the last 14 days, recomputed nightly. Ties go to the earliest hour after closing. Until 14 days of data exist, the default is 04:00. A manager can pin a fixed `backup_time` in hub admin, which overrides the computed value.
- The copy is verified with `PRAGMA integrity_check` and by checking that its `MAX(seq)` matches the live database's `MAX(seq)` at backup start. The last 7 nightly files are kept.
- The hub writes a `BackupCompleted { file, max_seq, bytes }` or `BackupFailed { reason }` audit event. The owner view (D22) shows the last successful local backup next to the cloud sync status, and alerts if there has been no successful backup for more than 24 hours.
- Device tokens are stored only as SHA-256 hashes (§5.6), so a lost backup drive does not expose usable device tokens. PINs are already argon2id hashes (D40).
- ⚠️ Changed by 05c v0.2 (row F-2), **carried when 05c is approved** (not normative before; not built before 05c is approved), ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7): hub backups carry `fiscal_credentials` and `payment_credentials`.

**Engine version (D62):** `@pos/engine` exports an integer `ENGINE_STATE_VERSION`. It is bumped whenever the `EngineState` shape or the meaning of `applyEvent` changes; a CI check fails if either changes without a bump (the snapshot fixture test, §6.7). A snapshot written by a different version is never deserialised. Full replay is a pure reducer over the log; at pilot volume (well under 1 M events per branch per year) it fits inside the 90 s startup budget. Older-version snapshots are deleted after the fresh snapshot is written.

**Snapshot schedule:**
- Every 500 committed events (configurable)
- On clean shutdown (SIGTERM handler)
- ⚠️ Changed by 03a v1.0 (F-10): a **day-close checkpoint** (`engine_checkpoints`, 03a v1.0 §5.1). It is written only when no order is in the engine (a pure predicate; orders also exit `order_abandon_ms` after their last tap): at the close, else at the first `fires` pass at which none is, else the previous one stands. Full replay runs from the latest checkpoint (D26), so replay is ≤ 2 days and is needed only after a version bump.

**Snapshot schema:**
```sql
CREATE TABLE engine_snapshots (
  snapshot_id  TEXT    PRIMARY KEY,   -- ULID
  branch_id    TEXT    NOT NULL,
  taken_at     INTEGER NOT NULL,      -- Unix ms
  last_seq     INTEGER NOT NULL,      -- hub seq of last event in this snapshot
  engine_version INTEGER NOT NULL,    -- ENGINE_STATE_VERSION that wrote state_json (D62)
  state_json   TEXT    NOT NULL       -- JSON-serialised EngineState
);
CREATE INDEX eng_snap_branch ON engine_snapshots (branch_id, taken_at DESC);
```

**Print queue schema:**
```sql
CREATE TABLE print_jobs (
  job_id      TEXT    PRIMARY KEY,  -- ULID
  branch_id   TEXT    NOT NULL,
  station_id  TEXT,
  printer_url TEXT    NOT NULL,     -- tcp://ip:port or usb://serial
  payload     BLOB    NOT NULL,     -- ESC/POS bytes
  created_at  INTEGER NOT NULL,
  sent_at     INTEGER,              -- NULL = not sent yet
  acked_at    INTEGER,              -- NULL = not confirmed by printer
  is_reprint  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX print_jobs_unacked ON print_jobs (branch_id, acked_at)
                                 WHERE acked_at IS NULL;
```

Duplicate ticket on restart is acceptable (D24). Missing ticket is not. A `REPRINT` header line is prepended to any job reprinted after hub restart.

> ⚠️ Changed by 03c v1.0.1 (F-1): the `print_jobs` DDL above is replaced by 03c §5 (hub migration `0015_print.sql`: `kind`, `printer_id` / `station_id` (one of them), `ticket_id`, `order_id`, `payload` as the job's document, `sent_printer_id`, `cancelled_at`, `suspect_at`, `suspect_resolved_at`, `attempts`, `last_error`; one live `kitchen` job per ticket), with `printers`, `station_outputs`, `printer_runtime`, `tickets`, `ticket_lines`, `print_fold_skips`. **Ack = D4:** the bytes were flushed to the printer within the timeout; a later bad status turns every job acked since the printer's last clean status suspect, and recovery re-queues them (03c §3.5, §3.7). D24 kept: a duplicate ticket after restart is acceptable, a missing one is not.

**Heartbeat schema (D41):**
```sql
CREATE TABLE hub_heartbeat (
  branch_id  TEXT    NOT NULL PRIMARY KEY,
  last_beat  INTEGER NOT NULL   -- Unix ms; updated every 60 s while hub is running
);
```
The hub upserts this row every 60 seconds. On startup, `last_beat` is the best available estimate of when the hub went down (`hub_down_at` in the HubStarted audit event). If no row exists yet (first ever start), `hub_down_at` is null.

### 5.9 Request lifecycle example — order submit (happy path)

```
Order-taker device (Capacitor)
  │
  │ 1. User taps Submit
  │    App generates command_id (ULID) and builds OrderSubmitCommand
  │    App validates command locally (Zod, @pos/events PosCommandSchema)
  │    App enqueues command in local SQLite (Capacitor)   ⚠️ Changed by 05b v1.0 (F-1): not built for P1; the Android queue moves to 06
  │
  ▼
Hub (Fastify)
  │
  │ 2. POST /commands/submit-order
  │    Validate: device_token (device must exist and not be revoked)
  │              session_token (staff session must be valid and not expired)
  │              body: Zod parse PosCommandSchema (includes command_id)
  │
  │ 2.5. Idempotency check — D32 (before acquiring the write lock):
  │    SELECT response_json FROM processed_commands
  │    WHERE command_id = ? AND branch_id = ?
  │    — If found: return stored response immediately; skip steps 3–10
  │
  │ 3. BEGIN IMMEDIATE (SQLite — single writer, blocks concurrent writes)
  │
  │ 3.5. Idempotency re-check — D32 (inside the transaction; authoritative):
  │    same SELECT as 2.5
  │    — If found: ROLLBACK; return stored response; skip steps 4–10
  │
  │ 4. Precondition checks (read projections inside transaction):
  │    — Dine-in orders only: table must be locked by this session's actor,
  │      or free (lock auto-released — D51), in which case this submit
  │      re-acquires it; locked by another actor → TABLE_ALREADY_LOCKED
  │      (takeaway, parking and delivery orders have no table; no lock check)
  │    — Each item: available, not sold out, station exists
  │    — Actor has permission to place orders
  │    ⚠️ Changed by 02b v1.0 (F-1): the dine-in lock check is 02a's `requireLock`
  │      (02b §3.2 step 2); the full precondition list is 02b §3.2
  │
  │ 5. Stock reservation (D50) — read the single stock projection:
  │    for each item with pre-cooked stock configured:
  │      if engineState.stock[item_id] − (units already claimed in this command) > 0:
  │        add StockReserved { stock_item_id, order_item_id, quantity } per draw
  │        (⚠️ Changed by 03a v1.0 (F-9): was { item_id, order_item_id, qty: 1 })
  │      else:
  │        use full cook time (no error; corrected ETA returned — D7)
  │    No race: BEGIN IMMEDIATE makes this the only writer, and engineState only
  │    changes after a COMMIT (step 9a), so no other command can see a half-applied claim.
  │
  │ 6. Calculate ETAs:
  │    etas = calculateETA(engineState, proposedItems, branchNow())
  │    (@pos/engine — pure function, no I/O; prices in the snapshot are *_minor — D47)
  │
  │ 7. Build OrderPlaced event + ItemAdded events (one per item) + StockReserved events
  │    (⚠️ Changed by 03a v1.0 (F-9): OrderPlaced carries groups, lines, target and promise)
  │    (each with its schema_version — D46)
  │    Assign seq = (SELECT MAX(seq) FROM events WHERE branch_id = ?) + 1
  │    INSERT INTO events … (all events in one statement batch)
  │    INSERT INTO processed_commands (command_id, branch_id, response_json, recorded_at)
  │    — response built from the etas and event_ids being returned (D32; same transaction)
  │
  │ 8. UPDATE order and table projections (SQLite, same transaction)
  │    Compute the next engine state WITHOUT touching the live one (D45):
  │      nextState = events.reduce(applyEvent, engineState)   // applyEvent never mutates its input
  │
  │ 9. COMMIT (synchronous=FULL — fsync before returning)
  │    — If COMMIT or any earlier step throws: ROLLBACK; discard nextState;
  │      the live engineState is untouched; return the error
  │
  │ 9a. Only after COMMIT succeeds: engineState = nextState   (D45)
  │     (better-sqlite3 is synchronous, so no other command runs between 9 and 9a)
  │
  │ 10. HTTP 200 → { data: { command_id, event_ids: [...], result: { etas: [...] } } }  (§6.3)
  │     Device removes command from local queue; shows ETAs to order taker
  │     ⚠️ Changed by 02b v1.0 (F-1): the result is 02b §3.2 step 11
  │       (groups with `promise_ms`, per-line `eta_ms`, `from_stock`, `zone_served`)
  │
  │ 11. WebSocket broadcast to all connected devices (committed events only):
  │     — OrderPlaced (table map color → ORDERED for all)
  │     — ItemAdded events to KDS devices; fire times come from 03a's station_plan
  │       catch-up part and frame (⚠️ Changed by 03a v1.0 (F-15): was "each carries
  │       latestStartAt; KDS sorts by it")
  │     — StockReserved (live countdown; item shows sold out when its count reaches 0)
  │     ⚠️ Changed by 02b v1.0 (F-1): KDS devices get 03a station frames, not
  │       `ItemAdded`; order events go to staff sockets and cashier kiosks (02b §6.19)
  │
  └── (async) Sync agent picks up events with seq > last_acked_seq on next 5 s tick (D52)
```

The same commit-then-swap rule (D45) applies to every writer: fire-scheduler ticks (D44), admin commands and startup step 6.

### 5.10 Hub replacement and restore (D53)

Used when a branch's hub is dead, stolen or replaced. Target: the new hub is operational in ≤ 15 minutes (E0 backups story).

```
1. Owner, in the cloud admin: "Replace hub" for the branch
   → cloud revokes the old branch API key; issues a single-use replace-hub
     registration code bound to the existing branch_id
2. Installer: new hub (installation checklist done) → hub:3000/setup → enters code
   → hub receives branch_id + new branch API key
3. Choose restore source, best first:
   a. Old hub's disk, if readable              → full database, nothing lost
   b. Newest file on the POSBACKUP USB drive   → full database up to backup max_seq
   c. Cloud only                               → events only
4. After (b) or (c): pull the tail from the cloud
     GET /sync/events?from_seq=<local max seq + 1>   (branch API key; paged, 500/page)
   until the local max seq = cloud last_received_seq (gap-free, D52)
5. Rebuild: snapshot + replay (startup steps 2–4); clock guard (step 3a)
6. Set sync_cursor.last_acked_seq = cloud last_received_seq; new seq continues from local max
7. Write HubRestored audit event { source, restored_max_seq, cloud_tail_from, cloud_tail_to }
8. Normal startup continues from step 5 (print queue) of §5.8
```

- **What can be lost:** only events that never reached the cloud **and** are newer than the restored backup, i.e. events written during an internet outage after the last nightly backup, on a hub whose disk is unreadable. The `HubRestored` event and the admin UI state this window explicitly.
- **Devices:** source (a) or (b) keeps the hashed device tokens, so paired devices reconnect on their own. Source (c) has no device table (device tokens are hub-only, §5.6), so every device must re-pair.
- **Staff PINs:** pushed again by the cloud on the first sync (D40).
- **Open orders and table locks:** rebuilt from events. Locks whose sessions no longer exist are released on the first tick (D51).

---

## §6. Shared Standards (D59)

Every module spec inherits these standards and does not redefine them. A module adds only its own error codes (§6.2), commands and events (§6.6), and tables (§6.8). Library versions were checked 2026-10-23: Fastify 5 with `fastify-type-provider-zod` 7.x (requires Zod ≥ 4.2); Vitest 4.x (`test.projects`; the old workspace file is deprecated).

### 6.1 Response envelope

Every HTTP response body, on hub and cloud, is one of two shapes. A 2xx response never carries an error, and every response has a body (no 204).

**Success:**

```json
{
  "data": {
    "command_id": "01JBF3Q8ZK4M2N6P7R9S0T1V2W",
    "event_ids": ["01JBF3Q90A1B2C3D4E5F6G7H8J", "01JBF3Q90A1B2C3D4E5F6G7H8K"],
    "result": {
      "order_id": "01JBF3Q90A1B2C3D4E5F6G7H8M",
      "target_land_time": 1761235500000,
      "items": [
        { "order_item_id": "01JBF3Q90A1B2C3D4E5F6G7H8N", "serve_mode": "sync", "eta": 1761235500000 },
        { "order_item_id": "01JBF3Q90A1B2C3D4E5F6G7H8P", "serve_mode": "immediate", "eta": 1761235140000 }
      ]
    }
  }
}
```

Paginated lists add `"meta": { "next_cursor": "<opaque>" | null }` (§6.3).

**Error:**

```json
{
  "error": {
    "code": "TABLE_ALREADY_LOCKED",
    "message": "Table 12 is open on another device",
    "details": { "table_id": "T12", "locked_by": { "staff_id": "01JB…", "display_name": "Bilal" } },
    "request_id": "01JBF3QA7X2Y3Z4A5B6C7D8E9F"
  }
}
```

- `code` comes from the catalogue (§6.2). Clients branch on `code` only.
- `message` is English fallback text for logs and developers. Clients show the translated text for the key `errors.<code>` (D12) and never display `message` directly.
- `details` is typed per code in `@pos/domain` (an empty object when the code has none). It never contains stack traces, SQL, or another tenant's data.
- `request_id` is a ULID generated per request and written to every log line for that request.
- Validation failures use `VALIDATION_FAILED` with `details.issues: [{ "path": "payload.items.0.qty", "message": "…" }]` derived from the Zod error.

**Idempotent replay (D32):** `processed_commands.response_json` stores `{ status, body }` for successful commands only. A retransmit returns the identical status and body with the header `Idempotent-Replay: true`. A rejected command writes nothing (no event, no stored response), so a retransmit is evaluated again. That is safe because the rejection had no side effects.

### 6.2 Error codes

**Naming:** `UPPER_SNAKE_CASE`, shaped `<SUBJECT>_<CONDITION>`. The subject is a domain noun (`TABLE`, `ITEM`, `ORDER`, `STOCK`, `SHIFT`, `VOID`, `SESSION`, `DEVICE`, `SYNC`, `CLIENT`). A code is part of the API contract: once merged it is never renamed or reused for another meaning (CLAUDE.md).

**Single catalogue:** `@pos/domain/src/errors.ts` exports `ErrorCatalogue = { TABLE_ALREADY_LOCKED: { status: 409 }, … } as const`. Domain code throws `new DomainError(code, details)`. One Fastify error handler per app maps it to the envelope and status from the catalogue, and maps any other thrown value to `INTERNAL_ERROR`. A unit test fails if any `DomainError` code used in source is missing from the catalogue. **Adding codes (rule from the v1.7 review):** a new error code is defined in the module spec that introduces it (code, status, `details` shape, when it is returned) and appended to the status-map table above and to `errors.ts` in the same change. It needs no foundation version bump (README R34); it never changes an existing code. *(⚠️ Changed by 01d v1.0: was "This is the only kind of foundation edit allowed after the freeze (D64)".)*

**HTTP status map:**

| Status | Meaning | Shared codes defined by the foundation |
|---|---|---|
| 400 | Malformed or schema-invalid request | `VALIDATION_FAILED` |
| 401 | Missing, invalid or expired credentials | `DEVICE_TOKEN_INVALID`, `SESSION_INVALID`, `SESSION_EXPIRED`, `ADMIN_SESSION_REQUIRED`, `PAIRING_TOKEN_INVALID`, `REGISTRATION_CODE_INVALID`, `BRANCH_API_KEY_INVALID`, `JWT_INVALID`; spec 00 §9: `PIN_INVALID`, `LOGIN_INVALID`, `REFRESH_TOKEN_INVALID`; 01b §9: `PASSWORD_INVALID`; 05c v0.2 §9 (cloud): `PAYMENT_WEBHOOK_SIGNATURE_INVALID` (carried when 05c is approved; ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)) ⚠️ Changed by Foundation v1.18 (integration, 02b-TK) |
| 403 | Authenticated but not allowed | `PERMISSION_DENIED`, `GUEST_NETWORK_FORBIDDEN` (D28), `DEVICE_REVOKED`, `BRANCH_MISMATCH` (hub only, §3.2); spec 00 §9: `DEVICE_TYPE_NOT_ALLOWED`, `DEVICE_NOT_OWNED`, `HOST_NOT_ALLOWED`, `STATION_LOGOUT_NOT_ALLOWED`; 01b §9: `PASSWORD_CHANGE_REQUIRED`; 05a §9: `DEVICE_ACCESS_DENIED` ⚠️ Changed by 05a (row F-1, append, no bump); 00 v1.13 §9: `DISPLAY_NOT_ENABLED` ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-7) |
| 404 | Not found, **or belongs to another tenant** (cloud never answers 403 across tenants, so foreign IDs are indistinguishable from missing ones) | `<ENTITY>_NOT_FOUND` (e.g. `ORDER_NOT_FOUND`, `TABLE_NOT_FOUND`), `ROUTE_NOT_FOUND`; 01d §9: `ALERT_NOT_FOUND`; spec 00 §9: `STAFF_NOT_FOUND`, `STATION_NOT_FOUND`, `DEVICE_NOT_FOUND`, `SESSION_NOT_FOUND`, `PAIRING_REQUEST_NOT_FOUND`; 01a §9: `BRANCH_NOT_FOUND`, `FLOOR_NOT_FOUND`, `TABLE_NOT_FOUND`, `PROGRAM_NOT_FOUND`, `TAX_CLASS_NOT_FOUND`, `CATEGORY_NOT_FOUND`, `MENU_ITEM_NOT_FOUND`, `POINT_NOT_FOUND`; 01a v2.2 §9: `ZONE_NOT_FOUND` (02p task 2, R34 append); 01b §9: `ROLE_NOT_FOUND`; 01c §9: `VARIANT_GROUP_NOT_FOUND`, `STOCK_ITEM_NOT_FOUND`, `MODIFIER_GROUP_NOT_FOUND`, `DEAL_NOT_FOUND`; 02a §9: `TABLE_NOT_FOUND` (already in `errors.ts`) ⚠️ Changed by 02a v1.0 (F-3); 03c §9: `PRINTER_NOT_FOUND`, `PRINT_JOB_NOT_FOUND` ⚠️ Changed by 03c v1.0.1 (F-3); 05 §9: `BILL_NOT_FOUND`, `SHIFT_NOT_FOUND`, `INVOICE_NOT_FOUND`, `PAYMENT_NOT_FOUND`, `PAYMENT_MODE_NOT_FOUND`, `PETTY_CASH_NOT_FOUND`, `Z_REPORT_NOT_FOUND` ⚠️ Changed by 05 (row F-5); 00 v1.13 §9: `TRACKING_LINK_INVALID` ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-7); 05c v0.2 §9: `PAYMENT_INTENT_NOT_FOUND`, `PROVIDER_PAYMENT_NOT_FOUND`, (cloud) `PAYMENT_WEBHOOK_NOT_FOUND` (carried when 05c is approved; ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)) ⚠️ Changed by Foundation v1.18 (integration, 02b-TK) |
| 409 | Current state forbids the action; it may succeed after the state changes | `TABLE_ALREADY_LOCKED`, `TABLE_LOCK_NOT_HELD` (D61), `ITEM_WRONG_STAGE` (§4.2), `VOID_PENDING` (D11), `SYNC_SEQ_GAP` (D52); spec 00 §9: `DEVICE_SESSION_ACTIVE`, `HUB_NOT_PROVISIONED`, `SETUP_IN_PROGRESS`; 01a §9: `CONFIG_NAME_TAKEN`, `CONFIG_IN_USE`, `BUSINESS_DAY_NOT_OPEN`; 01b §9: `STAFF_NAME_TAKEN`, `LAST_ADMIN_REQUIRED`, `OWN_ADMIN_ACCESS`, `STAFF_LINKED_TO_OWNER`, `CONFIG_STALE`; 01d §9: `REQUEST_NOT_PENDING`; 03a §9: `STATION_PAUSED`, `STATION_PAUSE_DISABLED`, `ORDER_NOT_IN_ENGINE`, `RETURN_ALREADY_OPEN`; 02a §9: `TABLE_NEEDS_CLEANING`, `TABLE_NOT_OPEN`, `TABLE_SEATING_CHANGED`, `TABLE_HANDOVER_PENDING`, `TABLE_HANDOVER_STALE`, `HANDOVER_TARGET_UNAVAILABLE`, `TABLE_NOT_FREE`, `TABLE_MERGED`, `MERGE_BLOCKED_BY_VOID`, `SPLIT_INVALID`, `TABLE_NO_ORDERS`, `TABLE_HAS_OPEN_ORDERS` ⚠️ Changed by 02a v1.0 (F-3); 02a v1.1.13 §9: `TABLE_HAS_UNSERVED`, `TABLE_NOT_YOURS` (R34 append, no bump); 02a v1.1.14 §9: `MERGE_OTHER_FLOOR` (R34 append, no bump); 03b §9: `ITEM_UNDO_WINDOW_CLOSED`, `PASS_UNDO_WINDOW_CLOSED`; 03c §9: `PRINT_JOB_NOT_PENDING` ⚠️ Changed by 03b v1.0.1 / 03c v1.0.1 (F-3); 03c v1.0.6 §9: `ALERT_ALREADY_CLOSED` (R34 append, no bump); 04 §9: `VOID_NOT_ALLOWED`, `DAY_CLOSE_BLOCKED` ⚠️ Changed by 04 (row F-4); 05 §9: `BILL_NOT_OPEN`, `BILL_CLOSE_BLOCKED`, `DISCOUNT_PENDING`, `BUYER_ID_REQUIRED`, `BILL_TOTAL_CHANGED`, `BILL_BALANCE_DUE`, `BILL_PARTLY_PAID`, `LINE_IN_CLOSED_SPLIT`, `BILL_HAS_PAYMENTS`, `BILL_REOPEN_PENDING`, `BILL_REOPEN_NOT_SUPPORTED`, `LINE_NOT_COMPED`, `SHIFT_NOT_OPEN`, `SHIFT_ALREADY_OPEN`, `DRAWER_IN_USE`, `PETTY_ADVANCE_SETTLED` ⚠️ Changed by 05 (row F-5); 01a v2.11 §9: `SHORT_CODE_IN_USE`; 03c v1.0.16 §9: `TAKEAWAY_SLIP_NOT_ALLOWED`; 05c v0.2 §9: `PAYMENT_INTENT_PENDING`, `PAYMENT_INTENT_FINAL`, `PROVIDER_PAYMENT_RESOLVED`, `PAYMENT_PROVIDER_FINAL`, `PAYMENT_PROVIDER_UNAVAILABLE` (carried when 05c is approved; ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)) ⚠️ Changed by Foundation v1.18 (integration, 02b-TK) |
| 413 | Request body too large (Foundation v1.19 row F-2; 07 v0.9.1 §9, owner R3-m-2) | `PAYLOAD_TOO_LARGE` (`{ limit_bytes }`) |
| 422 | Well-formed, but breaks a business rule that does not depend on concurrent state | Module-defined (e.g. `SPLIT_TOTAL_MISMATCH`, `REASON_REQUIRED`); spec 00 §9: `REGISTRATION_CODE_KIND_UNSUPPORTED`; 01a §9: `CONFIG_REFERENCE_INVALID`, `IDEMPOTENCY_KEY_MISMATCH`, `STOCK_NOT_TRACKED`; 01b §9: `PASSWORD_UNCHANGED`; 01d §9: `REQUEST_PIN_REQUIRED`; 02a §9: `HANDOVER_TARGET_INVALID` ⚠️ Changed by 02a v1.0 (F-3); 03b §9: `ITEM_DONE_CONFIRM_REQUIRED`, `PASS_RECEIVER_INVALID` ⚠️ Changed by 03b v1.0.1 (F-3); 05 §9: `BILL_SPLIT_INVALID`, `DISCOUNT_TOO_LARGE`, `PAYMENT_MODE_NOT_FISCAL`, `PAYMENT_EXCEEDS_BALANCE`, `PAYMENT_REFERENCE_REQUIRED`, `PAYMENT_CASH_STEP`, `DRAWER_DEVICE_INVALID`, `PETTY_SETTLE_MISMATCH` ⚠️ Changed by 05 (row F-5); 05a §9: `DEVICE_ACCESS_SELF` ⚠️ Changed by 05a (row F-1, append, no bump); 02b v1.0.25 §9: `PICKUP_TIME_INVALID`; 05c v0.2 §9: `PAYMENT_MODE_NO_PROVIDER`, `PAYMENT_PROVIDER_DEVICE_UNSUPPORTED` (carried when 05c is approved; ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)) ⚠️ Changed by Foundation v1.18 (integration, 02b-TK) |
| 426 | Client build older than the hub supports | `CLIENT_UPGRADE_REQUIRED`; 12 v1.6 D-18: `CLIENT_RELOAD_REQUIRED` (client-only, see below) |
| 429 | Rate limit or lockout; `details.retry_after_ms` + `Retry-After` header | `PIN_LOCKED_OUT`, `DEVICE_LOCKED_OUT` (§5.7); spec 00 §9: `IP_LOCKED_OUT`, `LOGIN_LOCKED_OUT` (reserved, not returned since spec 00 M73); 00 v1.13 §9: `RATE_LIMITED` ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-7) |
| 500 | Bug | `INTERNAL_ERROR` |
| 503 | Required dependency unavailable (cloud only; the hub has no remote dependency on its request path) | `SERVICE_UNAVAILABLE` |

> 12 v1.6 (row D-18, owner 2026-12-21 and 09:31 answer 1; QA R3-22): `CLIENT_RELOAD_REQUIRED` (426) appended — **client-only**: a hub-served page that finds it runs an older build than the hub (05b H-1 `staff_build` in `/health`) refuses a command on the device with it (`details.local: true`), never sends it, and says "Reload first"; the hub never returns it. Appended, no bump, R34. (⚠️ mirrored from v1.21 by the lead 2026-12-22: the append landed in the superseded v1.21 file; v1.22 is current per docs/specs/README.md)

> ⚠️ Changed by 07 v0.9.1 §6.2 (Foundation v1.19 row F-1, owner ruling 2026-12-12): the hub admin route `POST /admin/owner-sync/reset` (`close-business-day`) is the one hub route that calls the cloud on its request path. It answers `503 SERVICE_UNAVAILABLE` when the cloud is unreachable (or its 25 s mutex wait or 20 s cloud call times out) and changes nothing. Every other hub route keeps "no remote dependency on its request path".

> ⚠️ Changed by 01d v1.0 (F-4): `ALERT_NOT_FOUND` (404), `REQUEST_NOT_PENDING` (409), `REQUEST_PIN_REQUIRED` (422) appended (01d §9).

> ⚠️ Changed by 02b v1.0 (F-3): appended from 02b §9 — 404 `ORDER_NOT_FOUND` (already the §6.2 example); 409 `ORDER_ITEM_ID_IN_USE`, `ITEM_UNAVAILABLE`, `ITEM_OUT_OF_HOURS`, `ITEM_SOLD_OUT`, `STOCK_INSUFFICIENT`, `LINE_NOT_WEIGHED`, `LINE_WEIGHT_PENDING`, `LINE_ALREADY_SETTLED`, `COMP_NOT_ALLOWED`, `COMP_PENDING`, `ORDER_BILLED`; 422 `OPTION_CHOICE_INVALID`, `ZONE_ITEM_NOT_CONFIGURED`. Appended, no bump on its own (R34).

> 03a v1.0: `STATION_PAUSED`, `STATION_PAUSE_DISABLED`, `ORDER_NOT_IN_ENGINE`, `RETURN_ALREADY_OPEN` (409) appended (03a §9); 01a v2.1: `POINT_NOT_FOUND` (404) appended (01a §9, Q-v2.1-1). Appended, no bump, R34.

> ⚠️ Changed by 04 (row F-4): appended from 04 §9 — 409 `VOID_NOT_ALLOWED` (`{ order_item_id, reason: 'not_movable_stage' | 'stock_not_tracked' | 'day_closed', hint?: 'withdraw_and_reask' }`), 409 `DAY_CLOSE_BLOCKED` (`{ reason: 'void_pending', voids: [{ alert_id, identifier, item, requester_name }], count }`, ≤ 40 listed); `VOID_PENDING` (409, exists, D11) has details `{ alert_id, order_item_id }`. No bump on its own (R34); listed in the v1.13 changes because it lands in the same change.

> ⚠️ Changed by 05 (row F-5): appended from 05 §9 (31 codes; code, `details` shape and when returned are 05 §9's) — 404 `BILL_NOT_FOUND`, `SHIFT_NOT_FOUND`, `INVOICE_NOT_FOUND`, `PAYMENT_NOT_FOUND`, `PAYMENT_MODE_NOT_FOUND`, `PETTY_CASH_NOT_FOUND`, `Z_REPORT_NOT_FOUND`; 409 `BILL_NOT_OPEN`, `BILL_CLOSE_BLOCKED`, `DISCOUNT_PENDING`, `BUYER_ID_REQUIRED`, `BILL_TOTAL_CHANGED`, `BILL_BALANCE_DUE`, `BILL_PARTLY_PAID`, `LINE_IN_CLOSED_SPLIT`, `BILL_HAS_PAYMENTS`, `BILL_REOPEN_PENDING`, `BILL_REOPEN_NOT_SUPPORTED`, `LINE_NOT_COMPED`, `SHIFT_NOT_OPEN`, `SHIFT_ALREADY_OPEN`, `DRAWER_IN_USE`, `PETTY_ADVANCE_SETTLED`, `SERVICE_CHARGE_NOT_APPLIED` (⚠️ appended from 05 v1.0.12 §9, R-58; no bump, R34); 422 `BILL_SPLIT_INVALID`, `DISCOUNT_TOO_LARGE`, `PAYMENT_MODE_NOT_FISCAL`, `PAYMENT_EXCEEDS_BALANCE`, `PAYMENT_REFERENCE_REQUIRED`, `PAYMENT_CASH_STEP`, `DRAWER_DEVICE_INVALID`, `PETTY_SETTLE_MISMATCH`. No bump on its own (R34); listed in the v1.14 changes because it lands in the same change. `@pos/domain/src/errors.ts` follows in 05 task P0.3c.
>
> ⚠️ Changed by 08b v1.0 (F-1): `RECIPE_NOT_FOUND` (404) appended (08 v1.1 Part B §9; append only, no version bump, CLAUDE.md).
>
> ⚠️ Changed by 08d v1.0 (row F-3): appended from 08 v1.2 Part D §9 (code, `details` and when returned are Part D's) — 409 `INVENTORY_NOT_CONFIGURED`, 422 `INVENTORY_ITEM_NOT_TRACKED`, 422 `INVENTORY_LARGE_QUANTITY`, 409 `INVENTORY_DAY_NOT_ALLOWED`, 409 `INVENTORY_COUNT_MISSING`, 409 `INVENTORY_MOVES_AFTER_COUNT`, 409 `INVENTORY_SHEET_CLOSED`, 404 `INVENTORY_SHEET_NOT_FOUND`, 404 `INVENTORY_ENTRY_NOT_FOUND`, 409 `INVENTORY_ENTRY_REVERSED`; new reasons `weigh_required` on 422 `CONFIG_REFERENCE_INVALID`, `not_own_entry` on 403 `PERMISSION_DENIED`.
>
> ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-7): appended (code, `details` and when returned are the module specs') — 403 `DISPLAY_NOT_ENABLED` (`{ device_id }`: `POST /auth/display` on a kiosk that is not a board; 00 HPA v1.13 §9); 404 `TRACKING_LINK_INVALID` (`{ reason: 'invalid' | 'expired' }`: a bad, foreign or unknown status link, or a valid one past its lifetime; 00 HPA v1.13 §9); 429 `RATE_LIMITED` (`{ retry_after_ms, scope: 'ip' | 'invalid' | 'order' | 'valid' }` + `Retry-After`: a public-listener route over its bucket; 00 HPA v1.13 §9; ⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-5)); new reason `display_device` in the details of 403 `DEVICE_ACCESS_DENIED` (`{ device_id, reason: 'display_device' }`: staff sign-in on a board device; 05a v1.0.7 §9). `@pos/domain/src/errors.ts` follows in the 00 v1.13 build (task 1).
>
> ⚠️ Changed by Foundation v1.18 (integration, 02b-TK): appended from the 02b-TK drafts (append only, no bump of its own, R34; code, status, `details` and when returned are the defining spec's §9, copied exactly) — **02b v1.0.25 §9:** 422 `PICKUP_TIME_INVALID` (`{ reason: 'no_time_left' | 'other_day' | 'too_early' | 'after_day_end', pickup_at_ms, earliest_ms, latest_ms }`: a takeaway `pickup_at_ms` outside the open business day's bounds on `SubmitOrder` / `eta-preview`). **01a v2.11 §9:** 409 `SHORT_CODE_IN_USE` (`{ short_code, item_id, name }`, the active item holding the code: a menu item write or restore keeps a `short_code` another active item of the tenant holds). **03c v1.0.16 §9:** 409 `TAKEAWAY_SLIP_NOT_ALLOWED` (`{ order_id, reason: 'not_takeaway' | 'cancelled' | 'billed' }`: `PrintTakeawaySlip` for a dine-in / parking, cancelled or billed order). **05c v0.2 §9** (lands in `errors.ts` with 05c's build, after 05c is approved; **carried when 05c is approved** (not normative before; not built before 05c is approved), ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7)): 404 `PAYMENT_INTENT_NOT_FOUND` (`{ intent_id }`), 404 `PROVIDER_PAYMENT_NOT_FOUND` (`{ provider_payment_id }`), 409 `PAYMENT_INTENT_PENDING` (`{ intent_id, reason?: 'open' | 'previous_watched' }`), 409 `PAYMENT_INTENT_FINAL` (`{ intent_id, state }`), 409 `PROVIDER_PAYMENT_RESOLVED` (`{ provider_payment_id }`), 409 `PAYMENT_PROVIDER_FINAL` (`{ payment_id }`: `RemovePayment` of a provider payment), 409 `PAYMENT_PROVIDER_UNAVAILABLE` (`{ provider_key, reason: 'not_configured' | 'failing' }`), 422 `PAYMENT_MODE_NO_PROVIDER` (`{ mode_id }`), 422 `PAYMENT_PROVIDER_DEVICE_UNSUPPORTED` (`{ provider_key, device_type }`); cloud: 404 `PAYMENT_WEBHOOK_NOT_FOUND` (`{}`), 401 `PAYMENT_WEBHOOK_SIGNATURE_INVALID` (`{}`). Already listed: `DISPLAY_NOT_ENABLED`, `TRACKING_LINK_INVALID`, `RATE_LIMITED`, reason `display_device` (row F-7). No new code in 03a v1.2.11, 03b v1.0.16, 01d v1.3.7 (`issue: 'display_device'` is a `VALIDATION_FAILED` detail), 05 v1.0.35, 05a v1.0.7 (beyond F-7), 01b v1.12, 01c v1.5.
>
> ⚠️ Changed by 08c v1.1 (row F-1): appended from 08 v1.4 Part C §9 (append only, no version bump, R34) — 404 `BUSINESS_DAY_NOT_FOUND` (`{ business_day_id }`; 08c reports and every 08d command / query for an unknown day), 404 `MEAL_PERSON_NOT_FOUND` (`{ meal_person_id }`).
>
> ⚠️ Changed by 13 v1.0 (Foundation v1.22): appended from 13 Customers §9 (code, `details` and when returned are 13's) — 404 `CUSTOMER_NOT_FOUND`, `CUSTOMER_PHONE_NOT_FOUND`, `CUSTOMER_ADDRESS_NOT_FOUND`; 409 `CUSTOMER_ALREADY_EXISTS`, `CUSTOMER_PHONE_TAKEN`, `CUSTOMER_PHONE_LIMIT`, `CUSTOMER_LAST_PHONE`, `CUSTOMER_ADDRESS_EXISTS`, `CUSTOMER_ADDRESS_LIMIT`, `CUSTOMER_BLACKLIST_ENTRY_EXISTS`, `CUSTOMER_ARCHIVED`, `CUSTOMER_TAG_LIMIT`; 422 `CUSTOMER_ORDER_MISMATCH`, `CUSTOMER_TAG_INVALID`; 403 `PERMISSION_DENIED { reason: 'contact_masked' }` reuses the foundation code.
>
> ⚠️ Changed by 21 v0.5: appended from 21 §4 (append only, no bump, R34; code, status, `details` and when returned are 21's) — 409 `ORDER_CHANGED`, `ORDER_MOVED`, `ORDER_CHANGE_BLOCKED`; 422 `ORDER_CHANGE_INVALID`.

> ⚠️ Changed by 12 v1.3 (Foundation v1.22): appended from 12 Delivery §9 (append only, no bump, R34; code, status, `details` and when returned are 12's) — 409 `DELIVERY_DISABLED`, `DELIVERY_PREPAID_ONLY`, `DELIVERY_PREPAID_UNAVAILABLE`, `DELIVERY_NOT_DISPATCHABLE`, `DELIVERY_NOT_OUT`, `DELIVERY_STATE_CHANGED`, `DELIVERY_NOT_EDITABLE`, `DELIVERY_CHARGE_LOCKED`, `DELIVERY_BILL_FROZEN`, `DELIVERY_PERMIT_PENDING`, `DELIVERY_PERMIT_INVALID`, `DELIVERY_NOT_SETTLEABLE`, `TRIP_FLOAT_NOT_OPEN`, `FLOAT_NEEDS_DRAWER_SHIFT`, `DELIVERY_SETTLE_PENDING`, `RIDER_SHORT_APPROVAL_STALE`, `RIDER_RECEIVABLE_EXCEEDED`, `RIDER_RECEIVABLE_CLOSED`, `TRIP_ALREADY_EXISTS`, `SETTLEMENT_ALREADY_EXISTS`; 422 `DELIVERY_AREA_INVALID`, `DELIVERY_CHARGE_TAX_CLASS_REQUIRED`, `RIDER_INVALID`, `ORDER_NOT_DELIVERY`. Reused: `SHIFT_NOT_OPEN`, `PICKUP_TIME_INVALID`, `CUSTOMER_ADDRESS_NOT_FOUND`, `VALIDATION_FAILED`, `PERMISSION_DENIED`, `DAY_CLOSE_BLOCKED`, `PAYMENT_MODE_INVALID`.
>
> ⚠️ Changed by 12 v1.5 (append only, no bump, R34): 409 `DELIVERY_AREA_PAUSED`, `DELIVERY_PAY_PLAN_INVALID`, `RIDER_NOT_IN`, `RIDER_ON_TRIP`, `DELIVERY_ID_ALREADY_EXISTS` (12 §9).
>
> ⚠️ Changed by 05 v1.0.101 (append only, no bump, R34): 422 `FISCAL_NOT_AVAILABLE`, 409 `FISCALIZE_LATER_INVALID` (05 §9, rows FB-1, FB-10).
>
> ⚠️ Changed by 14 v0.3 (append only, no bump, R34): appended from 14 Suppliers and Khata (code, status, `details` and when returned are 14's) — 404 `SUPPLIER_NOT_FOUND`, `SUPPLIER_BILL_NOT_FOUND`; 409 `SUPPLIER_INACTIVE`, `SUPPLIER_NAME_TAKEN`, `SUPPLIER_OPENING_EXISTS`, `SUPPLIER_BILL_IN_OPENING`, `SUPPLIER_BILL_SAME`, `SUPPLIER_CHANGED`, `SUPPLIER_PAYMENT_WAITING`, `SUPPLIER_OVERPAID`, `SUPPLIER_BACK_TOO_MUCH`, `SUPPLIER_ENTRY_UNDONE`.
>
> ⚠️ Changed by 15 v0.3 (append only, no bump, R34): appended from 15 Purchase orders (code, status, `details` and when returned are 15 §7's) — 404 `PURCHASE_ORDER_NOT_FOUND`; 409 `PURCHASE_ORDER_CHANGED` (`{ order_id?, last_seq?, orders?, receipts? }`), `PURCHASE_ORDER_OPEN` (`{ orders }`). 8B, petty cash joined (15 O-31): 409 `PETTY_CASH_CHANGED` (`{ left_minor, by, at }`), `PETTY_JOIN_TOO_MUCH` (`{ left_minor }`).

> ⚠️ Changed by 05 v1.0.37 (owner 2026-11-28 QA-R2, R2-1): appended from 05 §9 (append only, no bump, R34; code, status, `details` and when returned are 05 §9's) — 409 `BILL_DUE_CHANGED` (`{ split_no, expected_minor, due_minor }`: an `AddPayment` whose `expected_due_minor` differs from the split's due before the payment — the bill changed since the screen read it).
>
> ⚠️ Changed by 05 v1.0.40 (owner 2026-11-29 DESK-QA, DG-15): appended from 05 §9 (append only, no bump, R34; code, status, `details` and when returned are 05 v1.0.40's rows) — 422 `PETTY_ADVANCE_SELF` (`{}`: an advance to the person recording it, DG-1); 422 `PETTY_ADVANCE_CAP` (`{ cap_minor, used_minor, left_minor }`: the recipient's advances of the business day would pass `advance_daily_cap_minor`, DG-4); 409 `PETTY_SETTLE_PENDING` (`{ alert_id }`: a settle request for that advance is open, DG-3); 409 `REMOVE_PAYMENT_PENDING` (`{ alert_id }`: a removal request for that payment is open, DG-5); 422 `TENDER_CONFIRM_REQUIRED` (`{ change_minor, max_change_minor }`: the change passes the largest note and the payment is not confirmed, DG-8); 409 `DISCOUNT_APPROVED` (`{ alert_id }`: the bill's discount came from an approved request — remove it to ask again, DG-11).

> ⚠️ Changed by 05 v1.0.41 (owner 2026-11-29 DESK-BUILD, DB-23): appended from 05 §9 (append only, no bump, R34; code, status, `details` and when returned are 05 v1.0.41's rows) — 409 `PAYMENT_MODE_TAX_NOT_SET` (`{ mode_id }`: the payment mode has no tax rate set, DB-2); 422 `PAYMENT_REFERENCE_INVALID` (`{ pattern }`: the reference does not match the mode's rule, e.g. the card code `^[A-Z0-9]{6}$`, DB-3); 409 `PAYMENT_NOT_VERIFIABLE` (`{ reason: 'not_to_verify' | 'removed' }`, DB-4); 409 `RETURN_PENDING` (`{ alert_id }`: a return request for that invoice is open, DB-12); 422 `RETURN_UNITS_EXCEEDED` (`{ order_item_id, returnable_units }`, DB-12); 409 `INVOICE_NOT_RETURNABLE` (`{ reason: 'credited' | 'bill_open' | 'nothing_left' }`, DB-12); 409 `RETURN_REFUNDED` (`{ return_id }`: the money of that return was already given back, DB-12); 404 `RETURN_NOT_FOUND` (`{ return_id }`, DB-12); 404 `BILL_CODE_NOT_FOUND` (`{ code }`: a scanned bill code matches no bill, DB-14).

> ⚠️ Changed by 05 v1.0.47 (lead + owner 2026-11-29 DESK QA round 1, R-Q3 / QA-8): appended from 05 §9 (append only, no bump, R34; code, status, `details` and when returned are 05 v1.0.47's rows) — 409 `PAYMENT_REFERENCE_DUPLICATE` (`{ mode_id, identifier }`: AddPayment with a reference already used by a live (not removed) payment of the same `mode_id` in the open business day; `identifier` = the bill that holds it; card approval codes are not checked, R-Q3).
>
> ⚠️ Changed by 05 v1.0.48 (lead 2026-11-30 DESK QA round 2, R2-Q1 / QB-1): appended from 05 §9 (append only, no bump, R34; code, status, `details` and when returned are 05 v1.0.48's rows) — 409 `CARD_ON_MACHINE` (`{ device_name, since }`: AddPayment, or CloseSplit, on a bill whose `card_on_machine` is held by another device; the holding device and its card payment pass, R2-Q1).
> ⚠️ Changed by 05 v1.0.50 (owner 2026-11-30 DESK simplify + QA round 3, S1 / S2): appended from 05 §9 (append only, no bump, R34) — 409 `BILL_HELD_ELSEWHERE` (`{ device_name, staff_name, since }`: AddPayment, CloseSplit, SetSplits, ApplyDiscount or RemovePayment from a device that is not the live holder of the bill's payment hold). `CARD_ON_MACHINE` is retired (05 S1: card machines removed; never returned).

> ⚠️ Changed by 05 v1.0.52 (lead 2026-12-01 DESK QA round 4, QA4-2): appended from 05 §9 (append only, no bump, R34) — 409 `DROP_OVER_DRAWER` (`{ expected_cash_minor, amount_minor }`: RecordPettyCash `kind: 'drop'` or its approval above the drawer's expected cash).

### 6.3 Hub HTTP conventions

**Base:** `http://<hub-ip>:3000`, LAN only, with no version prefix. KDS and kiosk clients are served by the hub from the same build, so they cannot drift from it. The Android app's **native** part is the only client that can be older than the hub (⚠️ Changed by 05b v1.0 (F-1): was "The Capacitor app … its assets are bundled on the device"; the app's page is the hub-served `/staff/`, as new as the hub). Its native HTTP calls therefore send `X-Client-Version: <semver>`, and the hub answers `426 CLIENT_UPGRADE_REQUIRED` below its configured `min_client_version`.

**Route groups:**

| Route | Purpose | Auth |
|---|---|---|
| `POST /commands/<command-name>` | Every staff write | `Authorization: Bearer <device_token>` + `X-Session-Token` |
| `GET /queries/<resource>` | Reads (table map, open orders, menu cache, station queue) | device token; + session where the data is staff-specific |
| `POST /auth/pin`, `POST /auth/logout` | Staff session (§5.7) | device token |
| `POST /auth/station` | Station session (§5.7; KDS) | device token (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-5): row added, editorial) |
| `POST /auth/display` | Display session (§5.7; pickup board) | device token, board profile (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-5)) |
| ~~`POST /devices/pair`~~ | ~~Pairing (§5.6)~~ | ~~pairing token~~ (removed by 05a; pairing is `POST /pair/requests` + `ApprovePairingRequest`, §5.6 note; ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-5), editorial) |
| `GET /t/<order_id>.<mac>`, `GET /t/<order_id>.<mac>/status` | Customer status page and its read (§5.7 D28) | none: the separate **public listener** on `public_status.port` (⚠️ Changed by 00 v1.13 / 05a v1.0.7 hostile run 1 (Foundation v1.18, M-4)), status link MAC, rate limit; the only routes open to the guest network (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-5)) |
| `POST /admin/commands/<command-name>`, `GET /admin/queries/<resource>` | Hub admin, same convention as staff commands | `X-Admin-Session` (D38) |
| `/setup` | First-run and replace-hub provisioning | registration code only (D38, D53) |
| `GET /ws` | Real-time (§6.5) | device token + session, or device token only (**alert mode**: alert frames only, 00 M12 / §6.21; 01d §3.7) |
| `GET /health` | systemd/installer check; returns startup step and `max_seq` | none (LAN only) |

**Command endpoint convention:**
1. `<command-name>` is the kebab-case form of `command_type` (`SubmitOrder` → `/commands/submit-order`). A body whose `command_type` does not match the path is rejected with `VALIDATION_FAILED`.
2. Body = the `PosCommandSchema` envelope (§4.1). `payload` is validated by that command's Zod schema in `@pos/events`.
3. Each command is one module, `{ commandType, payloadSchema, handle }`, registered in a command registry. A single generic route `POST /commands/:name` dispatches through the registry, so no hand-written command route can skip steps 4–5.
4. Processing order is fixed, and every module spec's per-command script is a subset of it, in this order: idempotency fast path → `BEGIN IMMEDIATE` → idempotency re-check → precondition checks → pure engine call → INSERT events + `processed_commands` → projections + `nextState` → `COMMIT` → swap state (D45) → respond → WS broadcast (§5.9).
5. One command = one transaction = all or nothing. A handler never calls another command.
6. Response: `200 { data: { command_id, event_ids, result } }`; `result` is command-specific and defined in the module spec.
7. Commands travel over HTTP only, never over WS, so the ack and idempotency rules have one path.

> ⚠️ Changed by 01d v1.0 (F-5): `GET /ws` row: alert mode added.
> ⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-5): `GET /ws` also takes a **display** session (display mode, §5.4): `catch_up` and `display_hint` frames only.

**Query convention:** no transaction and no writes. Bounded lists (tables on a floor, open orders at one station) are returned whole. A list that can grow without bound (audit log, closed bills) takes `?cursor=<opaque>&limit=<n>` (default 50, max 200) and returns `meta.next_cursor`. Every query uses a fixed number of SQL statements, whatever the result size (no N+1, CLAUDE.md).

### 6.4 Cloud HTTP conventions

- **Base:** `https://pos.linecard.co/v1`; owner pages are served from the same origin at `/owner/` (⚠️ Changed by 09 v0.12 (F-6): was `https://<api-host>/v1`). Paths elsewhere in this spec (e.g. `/sync/events`) are shown without the prefix. The version prefix is justified because three hubs upgrade independently and all call the cloud. A breaking change ships as `/v2`, and `/v1` keeps serving until every hub reports a newer version (sync requests carry `hub_version`).
- **Auth groups:** `/v1/sync/*` uses the branch API key; `/v1/owner/*` and `/v1/admin/*` use the JWT; `/v1/auth/*` and `/v1/health` are the tenant-scope allowlist (D54); ⚠️ Changed by 05c v0.2 (row F-2), **carried when 05c is approved** (not normative before; not built before 05c is approved), ⚠️ Changed by Foundation v1.18 hostile run 2 (05c R2-M-7): **`/v1/payments/webhooks/:endpoint_id` uses a webhook endpoint credential** (the guard resolves the tenant from `endpoint_id`; the request is authenticated by the provider's signature, checked in the handler before any write), and needs no `Idempotency-Key` (idempotent by the provider's event id and outcome).
- **Style:** cloud config (menu, staff, roles, branches) is canonical relational data, not event-sourced. Routes are plain REST resources: `GET/POST /v1/admin/menu-items`, `PATCH /v1/admin/menu-items/:id`. Same envelope (§6.1) and catalogue (§6.2).
- **Idempotency:** every cloud `POST` that creates a resource requires an `Idempotency-Key` header (ULID). The key and response are stored per tenant for 24 h; a repeat returns the stored response. Justification: the owner and managers edit from phones on mobile data, where a retried "add staff member" would otherwise create duplicates. `/v1/sync/events` does not need the header: it is idempotent by `event_id` and `seq` (D52).

### 6.5 WebSocket message format

One JSON message per text frame. Shapes are Zod discriminated unions on `type` in `@pos/events/src/ws.ts` (`WsServerMessage`, `WsClientMessage`); both ends validate every frame.

**Hub → device:**

```json
{ "type": "catch_up", "as_of_seq": 10452, "state": { "tables": [], "open_orders": [], "station_queue": [] } }
{ "type": "event", "seq": 10453, "event": { "event_id": "01JB…", "event_type": "ItemStarted", "schema_version": 1, "payload": { "item_id": "01JB…", "started_at": 1761235020000, "source": "tap" } } }
{ "type": "error", "error": { "code": "SESSION_EXPIRED", "message": "Session expired" } }
```

**Device → hub:**

```json
{ "type": "ack", "last_seq": 10453 }
{ "type": "receipt", "alert_id": "…", "kind": "delivered", "step": 1 }
```

**Alert frames** (01d): `alerts_open`, `alert`, `alert_seen`, `alert_closed` (hub → device). They are sent after commit, are not events and are outside the `seq` stream (no gap logic); "only committed events are pushed, in strictly ascending `seq`" applies to `event` frames. The device → hub `receipt` frame (01d) records a delivery fact; it is not a command (§6.3 rule 7 unchanged).

> ⚠️ Changed by 01d v1.0 (F-7): alert frames and the `receipt` frame added.

**Display hint** (⚠️ Changed by 00 v1.13 / 05a v1.0.7 (Foundation v1.18, row F-4); 00 HPA v1.13 §6.21): `{ "type": "display_hint", "seq": 10460, "order_ids": ["01JB…"] }` (hub → display socket only). One per committed batch that touches the board; `seq` is the batch's highest seq, `order_ids` empty means "re-read everything". It carries ids only, never an event; the board re-reads its query (debounced).

- `catch_up.state` is scoped to the device's role (a KDS gets its stations' queues; an order taker gets the table map and its orders). Each module spec defines its part of the shape.
- Only committed events are pushed (D45), in strictly ascending `seq`. A client that sees a gap reconnects with its `last_seq`; a duplicate `seq` is ignored.
- Keepalive: the hub sends a protocol-level ping every 15 s and drops a socket with no pong for 30 s. Clients reconnect with backoff (max 5 s, §5.4).
- Close codes: `4401` credentials invalid or expired, `4403` forbidden (guest network, revoked device), `4426` client upgrade required, `1012` hub restarting; ⚠️ Changed by Foundation v1.18 (integration, 02b-TK) (01d v1.3.7 row C-F-37): **`4413` `DISPLAY_DEVICE`** (reason `display_device`) — the device is a display (pickup board) and gets no alert connection; not a revoke, the client keeps its keys (00 HPA v1.13 §6.21).
- **Cloud owner view** (`wss://…/v1/owner/live`) carries projection updates, not events: `{ "type": "update", "resource": "branch_summary", "branch_id": "…", "data": { … } }`, plus the same `error` shape and close codes.

### 6.6 Naming rules

| Thing | Rule | Examples |
|---|---|---|
| Event type | PascalCase `<Subject><PastTenseVerb>`, one fact per event. No generic `…Updated` / `…Changed` events carrying a diff | `OrderPlaced`, `ItemStarted`, `StockReserved`, `FireDispatched`, `TableLockTouched` |
| Command type | PascalCase `<Verb><Subject>`, imperative | `SubmitOrder`, `StartItem`, `VoidItem`, `TouchTableLock` |
| Command path | kebab-case of the command type | `/commands/touch-table-lock` |
| Schema files | `@pos/events/src/events/<stream>/<EventType>.v<N>.ts`; `@pos/events/src/commands/<CommandType>.ts` | `events/order/OrderPlaced.v1.ts` |
| Wire and storage fields | `snake_case` (event and command payloads, HTTP bodies, SQL columns) | `order_item_id`, `target_land_time` |
| In-memory TypeScript | `camelCase` (`EngineState`, services). Conversion happens only in the `@pos/events` codecs | `targetLandTime` |
| Timestamps | `<name>_at`, integer Unix ms; hub-side times are `branchNow` (§4.7) | `recorded_at`, `started_at` |
| Durations | `<name>_ms`, integer | `prep_buffer_ms`, `table_lock_ttl_ms` |
| Money | `<name>_minor`, integer (D47) | `price_minor`, `tax_minor` |
| IDs | `<entity>_id`, ULID string, no prefix | `order_id`, `load_id` |
| Booleans | `is_` / `has_` prefix | `is_reprint` |
| Enum values | lower_snake string literals | `'two_tap'`, `'session_expired'` |
| SQL | tables plural snake_case; indexes `<table>_<purpose>` | `print_jobs`, `events_branch_seq` |

### 6.7 Test conventions and fixtures

**Runner:** Vitest 4.x. The root `vitest.config.ts` declares `test.projects: ['packages/*', 'apps/*']`; each project uses `defineProject`. Turborepo runs `test` per package.

| Kind | Location | Rules |
|---|---|---|
| Unit | `*.test.ts` next to the source | Pure code only (engine, upcasters, codecs, money). No I/O, no timers |
| Hub integration | `apps/hub/test/**/*.int.test.ts` | Real better-sqlite3 on a temp file per test file (WAL on, migrations applied); requests through Fastify `inject()`; no network |
| Cloud integration | `apps/cloud/test/**/*.int.test.ts` | Real PostgreSQL 16 (docker compose service, same in dev and CI); migrations applied once per run; tables truncated between test files |
| E2E | Pipeline step 9 (webapp-testing / Playwright) | Per module spec |

**Determinism:** code under test never calls `Date.now()`, `performance.now()`, `Math.random()` or `ulid()` directly. It receives a `Clock` (`branchNow`) and an `IdGen`. Tests use `fixedClock(T)` / `steppingClock(T, stepMs)` and a deterministic ULID generator. Engine tests use the epoch `T = 1_761_000_000_000` (§4.7 tests are written relative to `T`).

**Builders:** `@pos/events/testing`, a subpath export of the existing package (no new package), provides builders that return schema-valid objects with overridable fields: `anOrderPlaced({ … })`, `anItemStarted({ … })`, `aSlotStation({ capacity: 1 })`, `aBatchStation({ programs: { … } })`. Each builder has a test that its output parses with its own Zod schema.

**Fixtures:**
- `packages/events/fixtures/<EventType>.v<N>.json`: one stored sample per schema version, never edited after merge. The upcaster test upcasts every fixture to the latest version and compares it with `<EventType>.latest.json` (D46).
- `packages/engine/fixtures/engine-state.v<ENGINE_STATE_VERSION>.json`: the state produced by a fixed event log. The test fails if `buildEngineState(log)` differs from the fixture while `ENGINE_STATE_VERSION` is unchanged (D62).

**Traceability:** a test that implements a numbered spec test cites it in its name: `it('[§4.7 #12] overrun cascades down the station; promise unchanged')`. Every numbered test in a spec has exactly one matching test (checkable with grep).

**Required per hub command:** happy path; one test per error code it can return; retransmit with the same `command_id` returns the identical response and writes no new events (D32); for commands that touch the engine, a forced COMMIT failure leaves `engineState` unchanged (D45).

**Required per cloud route:** covered by the route-inventory and cross-tenant tests (D54); plus validation and happy path. There is no coverage-percentage target at T2: the rule is one test per spec rule.

### 6.8 Migration conventions

**Shared rules (SQLite and PostgreSQL):**
- Plain SQL files, forward-only, no down migrations. Recovery from a bad migration is restore from backup (D53).
- Named `NNNN_<snake_description>.sql` (4-digit, sequential, no gaps), in `apps/hub/src/db/migrations/` and `apps/cloud/src/db/migrations/`.
- A merged migration is never edited (CLAUDE.md). Each app's runner (about 50 lines, no library) stores a SHA-256 checksum per applied file and refuses to start if an applied file has changed.
- Money columns are `_minor` integers (D47). Times are integer Unix ms in both databases, so replicated event fields stay byte-identical between hub and cloud.
- The content of the `events` table is never migrated. Payload changes go through `schema_version` and upcasters (D46). Its structure may only gain nullable or defaulted columns.

**Hub (SQLite):**
- Runs at startup as step 1a (§5.8), before the snapshot load. The applied version is `PRAGMA user_version`.
- Before the first pending migration, the runner copies the database with `db.backup()` to `POSBACKUP/pre-migrate-<from>-<to>.sqlite` (local disk if the USB drive is missing). Justification: upgrades run unattended on restaurant hardware with no DBA, so a failed migration must be recoverable by restoring one file.
- Each file runs in its own transaction, together with its `user_version` bump.
- Column changes SQLite cannot `ALTER` use the table-rebuild pattern (create new → copy → drop → rename) inside the transaction. The runner sets `PRAGMA foreign_keys = OFF` before the transaction, because the pragma cannot change inside one, and runs `PRAGMA foreign_key_check` before commit.
- Upgrades are scheduled outside service hours, since migrations add to boot time and so count against the 90 s target.

**Cloud (PostgreSQL):**
- Run at app boot (`main.ts`), before `listen`, from a separate migration pool with no statement timeout; one process, so no advisory lock. Applied versions are kept in `schema_migrations (version, name, checksum, applied_at)`. ⚠️ Changed by 09 v0.12 (F-8): was "Run as a deploy step (`pnpm --filter cloud migrate`) before the new app version starts, never on app boot."
- Each file runs in a transaction. `-- migrate:no-transaction` (for `CREATE INDEX CONCURRENTLY`) is not supported yet; adding it is a spec change. A migration that rewrites or deletes rows has first line exactly `-- data-migration` (09 §1.5 S6). ⚠️ Changed by 09 v0.12 (F-8): was "Each file runs in a transaction, unless its first line is `-- migrate:no-transaction` (required for `CREATE INDEX CONCURRENTLY`)."
- **Expand/contract:** because hubs on older versions keep calling `/v1`, every migration must stay compatible with the previous app version. Add nullable or defaulted columns, backfill, and remove old columns only in a later release.
- Every tenant table has `tenant_id` and `branch_id` `NOT NULL`, and every index on it leads with `tenant_id` (D30, D54).

### 6.9 Folder layout per app

Extends §5.1. A module spec adds files inside these folders; a new top-level folder needs a spec change.

```
apps/hub/
├── src/
│   ├── main.ts                    boot sequence (§5.8)
│   ├── server.ts                  Fastify instance, plugins, error handler (§6.2)
│   ├── config/                    hub config loader (branch_id, keys) — Zod-validated
│   ├── db/                        connection.ts (WAL, synchronous=FULL), migrate.ts, migrations/
│   ├── commands/<command-name>.ts one module per command, via the registry (§6.3)
│   ├── queries/<resource>.ts
│   ├── projections/<projection>.ts  event → SQL projection writers (live and rebuild, §5.8 step 4)
│   ├── engine-host/               state holder (commit-then-swap), tick scheduler, snapshots
│   ├── ws/                        catch-up builder, broadcaster
│   ├── auth/                      device token, PIN, session, admin session
│   ├── print/                     print queue, ESC/POS
│   ├── sync/                      sync agent, restore pull (§5.10)
│   ├── backup/                    nightly backup (D53, D63)
│   ├── setup/                     /setup provisioning
│   └── lib/                       clock (branchNow), ids, errors
├── deploy/                        hub.service, ship-client.sh
└── test/                          *.int.test.ts, helpers

apps/cloud/
├── src/
│   ├── main.ts, server.ts
│   ├── plugins/                   tenant-scope.ts (D54), jwt.ts, branch-key.ts, error-handler.ts
│   ├── modules/<module>/          routes.ts, service.ts, repository.ts, schemas.ts
│   │                              (sync, owner-view, menu, staff-roles, branches)
│   ├── db/                        client.ts (not exported outside db/), tenant-scoped-repository.ts,
│   │                              migrate.ts, migrations/
│   └── lib/
├── deploy/                        bin/, systemd/, etc/, laptop/, Caddyfile, cloud.env.example, setup.sh (09)
└── test/                          *.int.test.ts, route-inventory.int.test.ts (D54)

apps/client/
└── src/
    ├── app/                       routing, shell detection
    ├── features/<feature>/        ordering, tables, kds, cashier, admin
    ├── api/                       typed command/query client, WS client (uses @pos/events)
    ├── offline/command-queue/     one interface: Capacitor SQLite on Android, IndexedDB in kiosk (D56)   ⚠️ Changed by 05b v1.0 (F-1): Android part moves to 06
    ├── i18n/                      translation keys (D12), errors.<code> keys
    └── shells/                    capacitor/, kiosk/

packages/domain/src/               ids.ts, money.ts, errors.ts (catalogue §6.2), enums.ts
packages/events/src/               envelope.ts, codecs.ts, ws.ts, commands/, events/<stream>/, upcasters/
packages/events/testing/           builders (subpath export @pos/events/testing)
packages/events/fixtures/          versioned event samples (§6.7)
packages/engine/src/               state.ts, apply-event.ts, eta/, hold-and-fire/, tick/, version.ts
packages/engine/fixtures/          engine-state.v<N>.json (D62)
```

> ⚠️ Changed by 09 v0.12 (F-9): `apps/cloud/deploy/` added and `apps/hub/deploy/` listed (the hub folder already existed).

---

## §7. Open questions

Unresolved items that must be settled before the named module spec is written. **P1 blocker** = must be resolved before the named P1 work starts.

| # | Question | Blocks |
|---|----------|--------|
| OQ1 | Hub hardware: Linux mini PC with SSD + UPS is the target (D24); exact model and budget not yet chosen. Must be confirmed before installation guide is written. | E5, installation |
| OQ2 | Tablet model and Android OS version for Capacitor. Capacitor 6 requires Android 5.1+. Confirm Android 6+ before E3 (KDS) client spec. | E3 |
| OQ3 | Card terminal model at Arif Chatkhara. Affects the "record amount manually" UX flow for the cashier terminal. | E8 |
| OQ4 | **Closed by 03a v1.0 (⚠️ Changed by 03a v1.0, F-11):** taps are mandatory (owner rule), the default `completion_mode` is `two_tap`, and the tap rate is measured from events in the first two pilot weeks (03a-g0 §3 #10). Was: **P1 blocker for overrun handling only (D43).** Will kitchen staff reliably tap Start and Done? D33 overrun, D42 cascade and hold at pass depend on it, as do P2 learned cook times. Resolved by the tap-rate field test (§9), which sets the default `completion_mode` per station. Does **not** block the engine core (ETA, reservations, hold-and-fire). | E4 overrun handling (P1), E4 learned times (P2) |
| OQ5 | Customer add-from-phone with a locked table: queue the addition until unlock, or a "customer channel" permission bypasses the lock? | E9 (P2) |
| OQ6 | Pricing model (monthly vs yearly, per branch vs per device). Decide after 10–15 owner conversations (P3 gate). | E12 |
| OQ7 | Which 3 features do owners outside the pilot say they would pay for? Required before any P3 story is built. | E7, E11 |
| OQ8 | Resolved by D22 — basic remote owner view is P1. | — |
| OQ9 | Resolved by D23 — hold-and-fire re-plans only on void, boost, stock update; faster-than-expected queue re-planning is P2. | — |
| OQ10 | **Answered (owner, 2026-12-16; ⚠️ Changed by 09 v0.12 (F-5)):** Amazon Lightsail **ap-southeast-1 (Singapore)**. India ruled out by the owner (R1, Pakistani data); Lightsail has no UAE region; Singapore measured faster than Frankfurt from Lahore. Was: **Narrowed by D57.** Default is ap-south-1, chosen on cost; cloud latency does not affect P1 operations, which run on the hub. Remaining question for the owner: any objection to hosting in Mumbai (data-residency preference)? If yes, use me-central-1. | Cloud setup |
| OQ11 | **Answered (owner, 2026-12-16; ⚠️ Changed by 09 v0.12 (F-5)):** about **$27–33/month** ($12 instance + $15 managed PostgreSQL + small extras; 09 design §13). Was: Cloud cost ceiling. D57 sets the shape: one small instance plus the smallest single-AZ managed Postgres, on the free tier or credits if the AWS account qualifies. Confirm the monthly budget and check current AWS free-tier eligibility for the account before the cloud setup spec. | Cloud setup |
| OQ12 | **Resolved.** First-run provisioning uses a setup wizard on the hub admin page (hub:3000/setup). The cloud generates a one-time branch registration code; the installer enters it in the wizard; the hub exchanges it for the branch API key and sets its branch_id automatically. No manual config file editing required. | — |
| OQ13 | **Resolved.** Each branch has its own independent LAN and its own hub. Branches do not share a local network; cross-branch coordination is cloud-only. | — |
| OQ14 | Printer connectivity: preference is network (LAN/TCP-IP) thermal printers for easier cable management in a busy kitchen. USB is the fallback. `node-escpos` supports both; confirm actual printer model before E3 (printing) spec. ⚠️ Changed by 03c v1.0.1 (F-2): **answered (03c P14)** — LAN (TCP 9100) preferred; USB through a child process writing to `/dev/usb/lp*` or a udev symlink `/dev/pos-printer-*`; no printing library (own ESC/POS encoder, 03c §3.6). | E3 |
| OQ15 | **P1 blocker (D58).** Does Arif Chatkhara currently issue PRA-integrated invoices (PRA e-IMS: invoice number and QR on each receipt)? If yes, PRA integration is required in P1. If yes, also confirm: does PRA require the PRA invoice number on the receipt at the time of sale (needs internet at bill close), or does it accept delayed posting while offline? **Also confirm how bills are issued today when the internet is down:** an offline bill with PRA submission later, or no bill at all without internet. This decides whether offline-first billing survives PRA. **Owner: Arslan**, to check with the restaurant owner or accountant. ⚠️ Changed by 05 (row F-3): **answered (05 v0.1, G1 Q1, M-15)**; the answer is in §3.5. | E8 Billing spec, P1 scope |

---

## §8. Deferred until needed

Patterns considered and deferred with the YAGNI test result:

| Pattern | Why deferred |
|---------|--------------|
| Transactional outbox (separate outbox table) | The events table IS the outbox. `seq > sync_cursor.last_acked_seq` is the pending-sync set (D52). A separate outbox table adds complexity with no benefit at this scale. Revisit if sync volume exceeds SQLite read throughput (~P4). ⚠️ Changed by 05 (row F-3): exception: the **fiscal outbox** (05 §3.15) — an external authority with its own id and order rules is not the sync stream; justified by PRA r.8(3) and s.48. |
| Row-level security (PostgreSQL RLS) | App-level tenant scoping is mechanically enforced (D54): a default-on guard on every route, a tenant-scoped repository base class with no raw client export, and tests that fail on any unguarded route or cross-tenant read. RLS would duplicate that protection at the cost of per-connection session variables and policy migrations. Revisit at P3 (first paying tenant beyond the pilot) or P4 if any query path bypasses the repository layer (reporting tools, ad-hoc SQL access). |
| Redis / external cache | No hot read path identified in P1. Hub reads projections from SQLite (local, sub-ms). Cloud owner view is low-traffic. Revisit when owner dashboard has > 50 concurrent sessions. |
| Kubernetes / ECS | One systemd service on one Lightsail instance is sufficient for P1–P3 (⚠️ Changed by 09 v0.12 (F-3): was "Single Docker container on one AWS instance"). Revisit at P4 multi-tenant scale. |
| Message broker (SQS, RabbitMQ, Kafka) | All async work is intra-hub (fire scheduler, print queue) or point-to-point hub→cloud sync. No fan-out, no competing consumers. A broker would be over-engineering. |
| Saga / distributed transaction | All business-critical mutations happen within a single SQLite transaction on the hub. No distributed write that would need compensation at P1. |
| Cursor pagination on events | The sync endpoint streams events by ascending seq with a configurable page size. This is equivalent to keyset pagination and is already correct. No extra pattern needed. |
| iOS app | Explicitly out of P1 (confirmed in Q5). Capacitor makes it a future packaging option with no core changes. |
| Second backend framework for the cloud — **removed (D55)** | The P1 cloud surface is small: sync ingest, restore pull, owner view (REST + one WS), menu/role admin, JWT auth. Fastify, already used on the hub, covers all of it with plugins (`@fastify/jwt`, `@fastify/websocket`, Zod type provider). One framework means one validation, error and test setup shared by hub and cloud, and one thing for a solo developer to learn. A DI/module framework pays off with a large team; revisit at P4 if the cloud team grows past 3 developers. |
| Native desktop shell for the Windows cashier — **removed (D56)** | The cashier app needs no native access: printing and drawer kick go through the hub's print queue over the LAN, and the app is useless without the hub anyway. Chrome or Edge in kiosk mode, auto-started at login (Windows Assigned Access where the edition supports it), with a service worker for assets and IndexedDB for the command queue, gives the same result without a native toolchain or a signed installer. Revisit if the cashier needs a device attached to the cashier PC itself (USB cash drawer, customer display, card terminal SDK). |
| Larger cloud footprint (multi-AZ RDS, bigger instances, latency-chosen region) — **deferred (D57)** | Cloud is off the hot path in P1: orders, ETAs and payments run on the hub; the cloud only receives async sync and serves the owner view. Lightsail Singapore, $12 instance and $15 single-AZ managed PostgreSQL; the Lightsail HA database plan and a load balancer are deferred; the gap-free event copy plus local USB backups (06, D53) and 09's nightly encrypted dump kept off AWS cover single-AZ risk (⚠️ Changed by 09 v0.12 (F-4): was "Pick the cheapest acceptable region (ap-south-1) and the smallest single-AZ managed Postgres (free tier or credits where eligible); the gap-free event copy plus local USB backups (D53) cover single-AZ risk."). Revisit at P3 (paying tenants) or if owner-view latency is reported as a problem. |
| Rewriting stored events on schema change — **rejected (D46)** | Upcasters on read keep events immutable and need no migration step. Revisit only if upcast chains exceed ~5 versions for one event type; then add a snapshot cut-over, still without rewriting rows. |
| Fiscal integration beyond PRA — **deferred (D58)** | ⚠️ Changed by 05 (row F-3): one port, an adapter per authority, the tax and fiscal rules as **jurisdiction data per branch** (05 B31, ⚠️ Changed in v0.7 (J-1)); SRB / KPRA / BRA / FBR-ICT and other countries at milestone C (README R37). Was: "FBR and other authorities stay out of P1 (D9). Only PRA, and only if OQ15 says it is mandatory for the pilot." |

---

## §9. What comes next

This is the **foundation spec**: architecture, state machines and Shared Standards (§6). Endpoint specs, data models and module-specific cross-cutting concerns are written per module, inheriting §6. It changes only through a version bump (README R34; v1.8 is the first). *(⚠️ Changed by 01d v1.0: was "It is frozen at v1.7 (D64).")* The index of all specs is `docs/specs/README.md`.

**Suggested module spec order:**

| # | Module spec | Stories covered | Depends on |
|---|------------|-----------------|------------|
| 1 | Restaurant Setup | E1 (floors, stations, menu, stock) | Foundation |
| 2 | Ordering + Tables | E2, partial E5 (device queue) | Restaurant Setup |
| 3 | Timing Engine + KDS | E3, E4 (hold-and-fire, KDS, printing, slip warnings) | Ordering |
| 4 | Roles + Audit | E6 (permissions, void workflow, audit log) | Ordering |
| 5 | Billing | E8 (payments, shifts, Z report, blind count) | Roles + Audit |
| 6 | Offline + Sync | E5 full (sync protocol, device queue) | All above |
| 7 | Basic Owner View | D22 (cloud sync projections, read-only dashboard) | Billing, Sync |

**Before coding (engine):**
- Engine core (slot/batch ETA, reservation timeline, hold-and-fire, D34–D37, D44–D46, D49, D50) may be coded now (v1.7 approved).
- Overrun handling (D33 live end, late-start shift, D42 cascade, hold at pass) waits for the **tap-rate field test** below. Its interfaces (completion facts, `completion_mode`) are fixed now by D43, so the core does not change when it lands.

> ⚠️ Changed by 03a v1.0 (F-11): OQ4 is closed. Overrun handling is specified in 03a v1.0 and does not wait for the field test below. The test is replaced by measuring the tap rate from events in the first two pilot weeks, with `two_tap` as the default. The table is kept as history.

**Tap-rate field test (D43, resolves OQ4) — before coding overrun handling:**

| | |
|---|---|
| Where | One pilot branch: tandoor (slot) station first, then one batch station (fryer) |
| How | Minimal hub-served KDS page with large Start and Done buttons, no engine behind it. A supervisor logs actual start/finish times on paper for a sample of items in each session |
| Duration | 2 weeks, covering at least 4 dinner rushes |
| Measures | % of items with a Start tap; % with a Done tap; median and p90 delay between the real event and the tap; % of taps on the wrong item |
| Decision rule (proposed; owner may adjust) | Start ≥ 80 % **and** Done ≥ 90 %, with p90 delay ≤ 60 s → `two_tap`. Done passes but Start fails → `single_tap`. Done fails → `auto_done` |
| Output | Result written to docs/reviews/; default `completion_mode` per station type recorded as a spec change (v1.7) |

**Before starting module spec 1:**
Resolve OQ1 (hardware), OQ14 (printer connectivity). (⚠️ Changed by 09 v0.12 (F-7): OQ10 and OQ11 dropped, answered in §7.)
OQ12 and OQ13 are already resolved. OQ15 (PRA) must be answered before the Billing spec (module 5) and before P1 scope is final.
