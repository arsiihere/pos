# 11 Plugins and Entitlements — Module Spec

| | |
|---|---|
| Module | 11 Plugins and Entitlements: the product is sold "pay what you need". Every feature beyond the POS core is a **feature plugin** that a branch holds or does not hold. A plugin **unlocks code that already ships**: it is never downloaded. Plugins depend on other plugins, carry settings ("policies") at two levels, and are granted by the platform (us) in v1.0 |
| Version | **v1.0 DRAFT** (lane `lane-05/plugins-spec`, 2026-12-10), pending hostile review and owner. Docs only; nothing here is built |
| Inherits | Shared Standards from **Foundation v1.18** §6 (as on `origin/module-02b-tk`), not redefined here |
| Depends on | Foundation v1.18 (§3.4 D54 tenant scoping, §4.7 D48 `branchNow`, §6); **00 HPA v1.18** (command pipeline §3.7, registry `defineCommand`, `authorize`, `directory.forSession`, `GET /queries/session` §6.20, client entries, `public_status`); **01a v2.16** (config snapshot V4 §4.3, `GET /v1/sync/config` §6.1, apply §3.4, `config_version` S8, `config_audit` S26, cloud CLIs + `SystemContext`); **01b v1.18** (permission catalogue, roles, §6.10 branch settings); **05a v1.0.13** (`SCREEN_KEYS`, device profiles); **03a v1.2.20** (`EngineConfigApplied`); **03d v1.0 DRAFT** (`lane-05/priority-spec`: the first "Pro" feature, its OQ-1 is answered here); **08 v1.4.3** (08a–08d) |
| Read by | Every module: each declares which plugin owns each of its commands, queries, screens, permissions, settings, alerts and owner-app sections (§3.4). A later **billing / subscriptions** module (§3.9) |
| Stories | Owner model "pay what you need" (2026-12-10, quoted in §3.0); 03d S-2 / OQ-1 |
| Number | **`11`**: the next free number. 06 and 07 are reserved (README map), 09 (gas) and 10 (vendor payments) are named in `docs/stories/product-roadmap.md`, 12 (Delivery) and 13 (Customers) are taken on `lane-05/delivery-spec`. Lead to confirm |
| Base / lane | `origin/module-02b-tk`; `lane-05/plugins-spec` |
| Rigor | T2. The risk is not concurrency (one writer per hub, one transaction per cloud write). It is **silent behaviour change**: a plugin check that hides a screen or refuses a command the pilot uses today, or that changes an engine result. §3.10 (migration) and the "absent = legacy" rule (E-6) are the main guards |

### Changelog

| Version | Date | Change |
|---|---|---|
| v1.0 | 2026-12-10 | First draft from the owner model of 2026-12-10. Catalog proposal, entitlements, enforcement, policies, platform admin, billing hooks, migration, tests. Open questions in §12.3. |

### In scope

The plugin catalog and the first catalog (§3.2). The branch's entitlement record in the cloud, how it reaches the hub, and offline behaviour with a grace period (§3.5, §3.6). Removal and re-enable without data loss (§3.7). **One** check function used by every layer (§3.4). Dependency rules (§3.3). Policies at two levels (§3.8). Platform admin and audit (§3.9). Hooks for a later billing module (§3.11). Migration so that the pilot branch's behaviour does not change (§3.10). Tests (§10).

### Out of scope (v1.0)

- **Payments, prices, invoices, trials that convert automatically, self-serve purchase.** Only the fields a later billing module needs are recorded (§3.11).
- **Third-party or downloadable plugin code.** All code ships in the product, is built and tested in the normal gate, and is only unlocked.
- **A platform-admin web console.** v1.0 uses a cloud CLI (§3.9; console = OQ-11).
- **Per-device or per-staff licensing** (e.g. "N KDS screens"). A plugin is held per branch (and one per tenant, §3.2 `multi-branch`); counted limits are OQ-12.
- **Hiding data that already exists in exports or the audit log** when a plugin is removed (§3.7 R-5).

---

## §2. Existing architecture that must not change

1. **The pilot branch behaves exactly as today** after this spec is built. It holds every plugin whose features it uses (§3.10). Every existing test passes unchanged with the migrated entitlements, and with the snapshot key absent (E-6).
2. **The snapshot stays V4.** `entitlements` is an **optional** key added within V4 (01a S28, R29). A hub that does not know it ignores it; a cloud that does not send it means "legacy: everything built" (E-6).
3. **The pure engine stays pure** (03a §2.1, D44, D45). The engine never reads entitlements. The hub folds the effective values (entitlement ∧ setting, plus platform policies) into the `EngineConfigApplied` it already writes on every forward config apply (03a decision 22), so a replay rebuilds the same state.
4. **Permissions keep their meaning** (00 §3.6 `resolve()`, 01b R5). Roles keep every grant they have. A grant whose plugin is not held resolves as `not_granted` in the session view only (`masked: 'not_entitled'`, E-3), the same way 05a O-9 masks listed-only grants: **no separate guard, one point**.
5. **Screens are a view boundary only** (05a M-4). The hub never maps commands to screens; a command is refused by its own plugin, never by a screen.
6. **Config versioning** (01a S8): any change to a branch's entitlements or platform policies bumps that branch's `config_version` in the same transaction, like every config write.
7. **Nothing is ever deleted by an entitlement change** (owner model). Events, rows, settings values, role grants and device-profile screens stay.
8. **Error envelope, naming, migrations, audit insert-only** (Foundation §6, §3.1 audit rule). Unchanged.

---

## §3. Domain rules

### 3.0 The owner model (2026-12-10) and words

Owner's words, kept: *"Pay what you need. Every feature beyond the POS core is a plugin a branch buys; plugins can depend on other plugins. Feature plugins, NOT downloadable code: all code ships in the product and is tested; a plugin only unlocks it. No third-party plugin code in v1.0."*

| Word | Meaning |
|---|---|
| **Plugin** | A named, versioned set of product features (§3.1) that is unlocked as a unit |
| **Core** | The plugin `core`. Always held by every branch; cannot be removed |
| **Catalog** | The list of plugins. A constant in code (`PLUGIN_CATALOG`, `@pos/domain/src/plugins.ts`), shipped with the build. It is not data: a plugin cannot exist without its code |
| **Entitlement** | One branch holding one plugin (`branch_plugins` row, §5.1), with a state and an optional end |
| **Held set** | The plugins a branch's entitlements name, as the cloud last said |
| **Effective set** | What the hub and the clients act on: the held set, minus lapsed entitlements after grace (§3.6), minus pending removals not yet due (§3.7 R-1), closed under dependencies (D-4). Always contains `core` |
| **Owner policy** | A plugin setting the owner sees and edits in the owner app (§3.8) |
| **Platform policy** | A plugin setting only the platform admin sets per branch; hidden from the owner (§3.8) |
| **Platform admin** | Us (the vendor) in v1.0 (§3.9) |
| **Unlocks** | Everything a plugin turns on (§3.1 C-2) |

### 3.1 The catalog (C-1 – C-8)

- **C-1 Entry shape.** Each catalog entry is:

  ```ts
  type PluginId = 'core' | 'dine-in' | 'parking' | /* … §3.2 */ string;
  interface PluginDef {
    id: PluginId;                    // kebab-case, never reused, never renamed
    name: { en: string; ur: string }; // shown in the owner app
    version: number;                 // integer, bumps when `unlocks` changes (C-5)
    scope: 'branch' | 'tenant';      // 'tenant': held by the tenant, applies to all its branches (multi-branch only)
    depends_on: PluginId[];          // direct dependencies; `core` implied for all
    status: 'available' | 'reserved'; // 'reserved' = id kept for a spec not built yet; cannot be granted
    unlocks: PluginUnlocks;          // C-2
    policies: PolicyDef[];           // §3.8
  }
  ```

- **C-2 What a plugin unlocks.** `PluginUnlocks` lists, by the keys each module already uses:
  - `screens`: `SCREEN_KEYS` members (05a) and future ones (`board`);
  - `entries`: hub-served client entries (`kds`, `admin-kitchen-screens`, `admin-printers`, `admin-stock`, `admin-food-cost`, `admin-fiscal`, …) and staff-app routes without a screen key (`#/customer-display`);
  - `permissions`: permission keys (01b catalogue);
  - `commands` and `queries`: hub registry names. **Declared on the definition**, not listed here (E-2); the catalog test cross-checks;
  - `settings`: cloud setting keys and owner-app form sections that only make sense with the plugin (e.g. `branch_engine_settings.smart_priority`, `stations.weight_*_pct`);
  - `engine_rules`: named engine behaviours switched by `EngineConfigApplied.settings` (e.g. `smart_priority`);
  - `alerts`: 01d alert kinds raised only for this plugin;
  - `reports`: report ids (07, later) and Z-report sections;
  - `owner_sections`: owner-app routes (`#/recipes`, `#/stock-items`, `#/floors`, …);
  - `passive`: appenders and projections that keep running whether held or not (R-3).
- **C-3 One owner per key.** Every command, query, permission, screen key, entry, alert kind, owner-app route and plugin-owned setting key belongs to **exactly one** plugin (`core` included). A unit test fails when a key is unowned or owned twice (T-1).
- **C-4 No cycles.** `depends_on` is acyclic; `core` depends on nothing; a `tenant`-scoped plugin may be a dependency only of `tenant`-scoped plugins (T-2).
- **C-5 Version.** `version` starts at 1 and bumps when `unlocks` or `policies` changes in a release. Entitlements name the id, never a version: a branch holding `inventory` holds every version. The version is recorded on each entitlement change (§5.1 `catalog_version`) for support and for billing (§3.11).
- **C-6 Ids are permanent.** An id is never renamed or reused. A plugin that is retired keeps its id with `status: 'reserved'` and no unlocks.
- **C-7 Reserved ids.** A spec that is not built yet may reserve an id (`status: 'reserved'`, empty `unlocks`). A reserved plugin cannot be granted (`PLUGIN_NOT_AVAILABLE`, §9).
- **C-8 Same catalog everywhere.** Cloud, hub and client import the same `PLUGIN_CATALOG`. A hub whose build is older than the cloud's may receive a plugin id it does not know: it ignores that id and records it (`PluginEntitlementsApplied.skipped`, like 01b B18 unknown permissions). Unknown ids never fail an apply.

### 3.2 The first catalog (proposal; every row needs owner confirmation, OQ-1)

Built today = the module is built on `module-02b-tk`. "Pilot holds" = seeded by the migration (§3.10).

| id | Name | Scope | depends_on | Unlocks (summary) | Built | Pilot holds |
|---|---|---|---|---|---|---|
| `core` | POS core | branch | — | 00 hub, pairing, sessions; 01a setup (menu, categories, stations, points, tax); 01b staff + roles; 01c variants + modifiers (OQ-2 for deals); 01d alerts + requests; **counter / takeaway ordering** (02b-TK, screen `takeaway`; OQ-3); **03a engine placement + promises** (every order needs `T` / `P`; OQ-4); 04 voids + audit; 05 billing: bills, payment modes (manual), shifts, cash, discounts, comps, refunds, day close + Z report, receipt printing (OQ-5), service charge (OQ-6); 05a device profiles; screens `cashier`, `manager`; 05b tablet shell | yes | always |
| `dine-in` | Dine-in tables | branch | — | 02a: screen `dine_in`; owner `#/floors`, `#/zones`, `#/tables`; permissions `clean-table`, `force-release-table-lock`; scopes `own_tables`, `my_floors`, `my_zones`; call-waiter alerts | yes | yes |
| `parking` | Car-side (parking) orders | branch | — | screen `parking`; `promise_padding_parking_ms`, `weight_parking_pct` | yes | yes |
| `kitchen-screens` | Kitchen screens + Pass | branch | — | 03b: entry `kds`, `admin-kitchen-screens`; screen `pass`; permissions `run-pass`, `mark-served` (OQ-7), `mark-item-returned`; KDS `completion_mode` choices; Pass alerts ("not started", "cooking long") | yes | yes |
| `kitchen-printing` | Kitchen ticket printers | branch | — | 03c: entry `admin-printers`; `station_outputs.mode` `printer` / `both`; `reprint-ticket`; takeaway slip (`takeaway_slip_on_send`). Bill / receipt printing stays in `core` (OQ-5) | yes | yes |
| `smart-kitchen-priority` | Smart kitchen priority (Pro) | branch | `kitchen-screens` | 03d: `branch_engine_settings.smart_priority`; engine rule `smart_priority`; station weight section on `#/stations`; `hold_ms` fields; Pass "why this first" line. Policies §3.8 | spec draft | **no** (not built; 03d R7 gate) |
| `inventory` | Stock and inventory | branch | — | 08a: stock items, units, receiving, zone stock; owner `#/stock-items`, `#/stock-counting`; entry `admin-stock`; screen `inventory`; permissions `manage-stock`, `manage-zone-stock`, `receive-stock`, `record-waste`, `count-inventory`, `reverse-inventory-entry`; inventory alerts | yes | yes |
| `recipes-food-cost` | Recipes and food cost | branch | `inventory` | 08b recipes + cost engine; 08c sale cost, comp / void outcome, theoretical usage, `meal_people`; owner `#/recipes`, `#/meal-people`; entry `admin-food-cost` | yes | yes |
| `daily-sheet` | A-item daily sheet | branch | `inventory`, `recipes-food-cost` (OQ-8) | 08d: `is_a_item`, the daily sheet, `close-daily-sheet` | yes | yes |
| `customer-display` | Customer-facing display | branch | — | 05: `#/customer-display` (cashier-driven second screen) | yes | yes (if used; OQ-9) |
| `pickup-board` | Pickup board (TV) | branch | — | 05a B-1: screen `board`, `display` session kind, `GET /queries/pickup-board` | spec only | no |
| `order-status-page` | Customer order status page | branch | — | 00 §6.40–6.41: `/t/:link`, `show_part_times_to_customers`. The hub's `public_status.enabled` stays as the **hardware / network** switch; effective = held ∧ `public_status.enabled` (E-9) | spec only | no |
| `fiscal-integration` | Tax authority integration (PRA, …) | branch | — | 05: `admin-fiscal`, `manage-fiscal-settings`, `close-without-buyer-id`, fiscal adapters, `fiscal.*` settings | yes | yes. **Legal: OQ-10** |
| `card-payments` | Card payments on the tablet (SoftPOS) | branch | — | 05c: payment-mode `provider`, `manage-payment-providers` | v0.2 parked | no |
| `customers` | Customer records | branch | — | 13: customer phones, addresses, blacklist; `view-customer-contact` | lane spec | no |
| `delivery` | Delivery | branch | `customers` | 12: delivery order type, riders, `weight_delivery_pct`, `promise_padding_delivery_ms` | lane spec | no |
| `multi-branch` | Multi-branch owner | **tenant** | — | A tenant may have more than one active branch; owner `allowed_branch_ids` with more than one branch; cross-branch owner views (07) | partly (01b) | **yes** (pilot tenant has 3 branches; OQ-13) |
| `owner-reports` | Owner reports (07) | branch | — | **reserved** until 07 is written. Today's manager-screen reports and the Z report stay in `core` (OQ-14) | no | reserved |
| `pagers` | Pagers and station buttons (01e) | branch | — | **reserved** until 01e is written | no | reserved |
| `gas-monitoring` | Gas and utilities (09) | branch | — | **reserved** (roadmap 09) | no | reserved |
| `vendor-payments` | Vendor payments (10) | branch | `inventory` (guess) | **reserved** (roadmap 10) | no | reserved |

Dependency graph of the proposal (arrows = "needs"):

```
smart-kitchen-priority ──▶ kitchen-screens ──┐
daily-sheet ──▶ recipes-food-cost ──▶ inventory ─┤
daily-sheet ─────────────────────────▶ inventory │
delivery ──▶ customers ──────────────────────────┤
vendor-payments (reserved) ──▶ inventory         ├──▶ core (implied for all)
dine-in, parking, kitchen-printing, customer-display, pickup-board,
order-status-page, fiscal-integration, card-payments, multi-branch (tenant) ┘
```

Notes on the guesses (each is an open question in §12.3):
- **Kitchen output.** With neither `kitchen-screens` nor `kitchen-printing`, the kitchen has no way to see an order except the Pass. The Pass is part of `kitchen-screens`. Proposal: allow it (paper / verbal kitchens exist), but the platform CLI warns. OQ-7.
- **`smart-kitchen-priority` needs `kitchen-screens`** because 03d shows its "why" line on the Pass and measures from KDS starts. With printing only, cook starts are not recorded (03a EF-2), and R5's slack is weaker. OQ-15.

### 3.3 Dependency rules (D-1 – D-6)

- **D-1 Grant needs dependencies.** Granting plugin P to a branch is refused (`PLUGIN_DEPENDENCY_MISSING`, listing the missing ids) unless every plugin in P's transitive `depends_on` is held by that branch (or, for a tenant-scoped dependency, by its tenant). The CLI flag `--with-deps` grants the missing ones in the same transaction, each with its own audit row.
- **D-2 Removing a dependency asks about dependants.** Removing P while the branch holds plugins that depend on P (transitively) is refused (`PLUGIN_HAS_DEPENDANTS`, listing them). The CLI prints the dependants and asks "Remove these too? [y/N]"; `--cascade` removes them in the same transaction, dependants first, one audit row each. There is no "keep the dependant, drop its dependency" state.
- **D-3 Core.** `core` cannot be granted or removed (`PLUGIN_CORE_FIXED`).
- **D-4 Effective closure (fail closed per plugin).** If the hub ever receives a held set that breaks D-1 (a bug, or a catalog change between builds), each plugin whose dependency is missing is **not effective**, and the hub records it in `PluginEntitlementsApplied.skipped { plugin_id, reason: 'dependency_missing' }`. The rest of the set applies.
- **D-5 Catalog change adds a dependency.** If a release adds `Q` to P's `depends_on`, the release's cloud migration grants `Q` to every branch holding P (no behaviour change for them). Billing for that is OQ-16.
- **D-6 Trials and ends.** A dependency's `ends_at` caps its dependants: a dependant's effective end is the earliest end in its closure (so a dependant never outlives what it needs).

### 3.4 Enforcement: one check (E-1 – E-10)

- **E-1 The function.** `@pos/domain/src/plugins.ts` exports the only check:

  ```ts
  /** True when `plugin` is in the effective set. `core` is always true. Pure; no I/O. */
  export function entitled(set: EffectivePlugins, plugin: PluginId): boolean;
  export function ownerOf(key: UnlockKey): PluginId;   // C-3 map, built once from the catalog
  export function effectiveSet(input: EffectiveInput): EffectivePlugins; // §3.6, §3.7, D-4
  ```

  No layer reads `branch_plugins`, the snapshot key or the catalog to decide on its own: every decision goes through `entitled` (plus `ownerOf` for a key). A lint rule forbids importing the raw tables or the snapshot key outside `plugins.ts`, the cloud entitlement repository and the hub apply (T-3).
- **E-2 Hub commands and queries.** `defineCommand` and `defineQuery` gain a required `plugin: PluginId` field (`'core'` explicit). In the pipeline (00 §3.7), inside `writer.run`, **immediately before** "kind ↔ command, permission" (`authorize`, `route.ts`), the hub checks `entitled(effective, def.plugin)`. If false: `403 PLUGIN_NOT_ENTITLED { plugin_id }`. The check is inside the writer so it reads the same effective set as the transaction. The registry's start-up check refuses a definition whose `plugin` is unknown or `reserved`.
- **E-3 Permissions (one point).** `directory.forSession(session)` (00 §3.6, 05a O-9) applies one more mask after the existing ones: a grant whose `ownerOf(permission)` is not entitled becomes `{ grant: 'not_granted', masked: 'not_entitled' }`. So `GET /queries/session`, every `authorize` call, every approver lookup and every client view inherit it from one point. Roles keep the grant (§2.4).
- **E-4 Screens.** A screen key whose plugin is not entitled is dropped from `device.screens` in `GET /queries/session` (stored profile unchanged). The client tab rule (`screenHeld`) needs no change because the screen is not in the list; a deep link to it falls back to the inbox (05a M-11). `SetDeviceProfile` **refuses to add** a screen whose plugin is not entitled (`403 PLUGIN_NOT_ENTITLED`); an existing stored screen is kept and may be removed. The 1-screen minimum (05a) counts stored screens, so a profile whose only screens are not entitled is valid and shows the inbox.
- **E-5 Hub-served entries.** The hub's static route for an entry (`registerClientDist`) checks `entitled` for the entry's plugin on each page load. If not: a plain hub page "This feature is not on for this branch" (en / ur, `403`), never a `404`. A `kds` device whose `kitchen-screens` is removed keeps its pairing; its page shows that message.
- **E-6 Absent = legacy.** A hub that has applied no snapshot with the `entitlements` key, or a snapshot without it, uses **`LEGACY_EFFECTIVE`**: every `available` plugin built at the time of this spec's merge (the §3.2 "Built: yes" rows). This keeps today's behaviour during rollout in any order of hub / cloud deploys.
- **E-7 Engine rules.** The hub builds `EngineConfigApplied.settings` (03a §3.11) with **effective** values: a plugin-owned engine setting whose plugin is not entitled is written as its OFF value (e.g. `smart_priority: false`), and platform policies (§3.8) are written in. The stored owner value is unchanged. The engine reads only `state.config` (03d §2.2). A change of effective set writes one new `EngineConfigApplied` (re-plans nothing, 03a decision 22).
- **E-8 Cloud API.** The cloud owner routes (`/v1/admin/*`) that **write** plugin-owned data check `entitled` with the branch's held set (cloud side: held = effective, no grace needed): `403 PLUGIN_NOT_ENTITLED`. Branch-level data checks the branch; tenant-level data (menu, recipes, stock items, roles) checks "held by at least one branch the owner's write covers" (OQ-17). **Reads stay open**: the owner can always read and export plugin data (no data loss, §3.7). The owner app hides the sections (E-10).
- **E-9 Two-key features.** Where a hardware or network switch already exists (`public_status.enabled` in hub `config.json`; a printer configured), effective = `entitled ∧ switch`. Neither replaces the other.
- **E-10 Clients.** `GET /queries/session` gains `plugins: PluginId[]` (the effective set). Clients call the same `entitled()` for routes, menu items and sections that no permission or screen covers (e.g. `#/customer-display`, a "Smart priority" form section). The owner app reads the held set per branch from `GET /v1/admin/branches/:branch_id/plugins` (§6.2). No client hard-codes a plugin list.
- **E-11 Alerts.** 01d does not raise an alert kind whose plugin is not effective, and closes open ones of that kind `obsolete` at the change (01d `alerts.closeMany`).

### 3.5 Entitlements: source of truth and delivery (N-1 – N-6)

- **N-1 Cloud is the source of truth.** `branch_plugins` (and `tenant_plugins` for tenant-scoped ids) in cloud Postgres (§5.1). Only the platform admin writes them (§3.9).
- **N-2 Version bump.** Every entitlement or platform-policy write bumps the branch's `config_version` in the same transaction (01a S8); a tenant-scoped write bumps every branch of the tenant.
- **N-3 Snapshot key.** The V4 snapshot gains the optional key:

  ```ts
  entitlements?: {
    catalog_version: number;           // the cloud build's PLUGIN_CATALOG version
    issued_at: number;                 // cloud ms when the snapshot was built
    plugins: Array<{ plugin_id: string; state: 'active' | 'trial'; ends_at: number | null; grace_ms: number }>;
    pending_removals: Array<{ plugin_id: string; removed_at: number; effective: 'day_close' | 'now' }>;
    policies: Record<string, Record<string, unknown>>; // platform policies only, by plugin id (§3.8)
  }
  ```

  `core` is never listed (always held). Built in the existing snapshot transaction with **+2 statements** (plugins, policies; pending removals are rows of `branch_plugins`). Part of `snapshot_hash`.
- **N-4 Hub apply.** In the same `writer.run` as `BranchConfigApplied` (01a §3.4), the hub computes `effectiveSet(...)` and, when it differs from the stored one, appends **`PluginEntitlementsApplied`** (§6.3) and updates the `plugin_entitlements` projection (§5.2). If the effective set changed, the hub then writes its `EngineConfigApplied` with the effective engine values (E-7), as it does on every forward apply.
- **N-5 Live clients.** `PluginEntitlementsApplied` is sent on the WS as a frame; clients re-read `GET /queries/session` (as on `StaffDirectoryApplied`). A screen that disappears closes to the inbox with a toast "This feature was turned off for this branch" (no work is lost: an open cart in a closed screen stays a draft, as today when a profile changes).
- **N-6 Owner sees it.** The owner app shows a read-only **Plugins** page per branch: held plugins (with trial end), and the rest greyed with "Ask us to turn this on" (OQ-18 for the wording and whether prices show).

### 3.6 Offline behaviour and grace (G-1 – G-6)

- **G-1 Keep the last known set.** While the cloud is unreachable, the hub keeps the effective set of its last applied snapshot (01a §3.2: APPLIED stays APPLIED on offline polls). An entitlement with `ends_at: null` never lapses offline.
- **G-2 Ends and grace.** An entitlement with `ends_at` (trial or, later, a paid period) is effective until `ends_at + grace_ms`, measured with `branchNow` (Foundation D48). Default **`grace_ms` = 14 days** (OQ-19), set per entitlement by the platform admin. The grace only matters when the cloud could not tell the hub about a renewal; a renewal reaches the hub as a new `ends_at` on the next poll.
- **G-3 Lapse never mid-service.** When `ends_at + grace_ms` passes, the lapse takes effect at the **next business-day close** (`BusinessDayClosed`, 01a / 05 B25), or 24 h after the grace end if no day close happens first, whichever is first. The hub then appends `PluginEntitlementsApplied { source: 'grace_expired' }`. (OQ-20.)
- **G-4 Warning.** From 3 days before a lapse, the hub raises one 01d alert per day to holders of `close-business-day` and the owner app shows a banner: "<plugin> ends on <date>". (OQ-21 for who sees it.)
- **G-5 Clock.** `branchNow` never moves earlier than the last recorded event, so a wound-back wall clock cannot extend a grace. A wound-forward clock can only shorten it; the hub's `ClockAlarm` already shows it. No new clock source (06 brings `cloud_offset`).
- **G-6 First boot.** A newly provisioned hub with no snapshot has `NONE` config and takes no orders (01a §3.2), so it needs no entitlement default. A hub that applied a snapshot without the key uses `LEGACY_EFFECTIVE` (E-6).

### 3.7 Removal and re-enable (R-1 – R-7)

- **R-1 When a removal takes effect.** A removal by the platform admin is recorded with `effective: 'day_close'` (default) or `'now'` (`--now`). The cloud stops counting it as held at once (E-8). The hub keeps it effective until its next business-day close (or 24 h, as G-3), unless `now`. (OQ-20.)
- **R-2 Nothing is deleted.** Removal deletes no event, row, setting value, role grant or device-profile screen. Commands are refused (E-2), screens and sections are hidden (E-4, E-10), permissions are masked (E-3), engine rules are OFF (E-7) and alerts stop (E-11).
- **R-3 Passive work keeps running (proposal, OQ-22).** Appenders and projections listed under a plugin's `passive` (e.g. 08c sale cost at bill close, theoretical usage, inventory depletion) keep running while the plugin is not held, so a re-enable has no gap in the data. They are invisible while the plugin is off. Option B: stop them, and the re-enabled plugin shows a gap.
- **R-4 Re-enable restores.** Granting a plugin again makes every stored value effective again, **as stored**: e.g. a branch whose `smart_priority` was `true` when Pro was removed runs smart priority again from the next apply. The owner app shows a one-time banner "Smart kitchen priority is back on with your previous settings". (OQ-23: restore as stored, or come back OFF.)
- **R-5 Exports and audit.** The audit log (04), Z reports and data exports keep every row written while the plugin was held. They are not hidden.
- **R-6 Open work at removal.** Work in flight when the removal takes effect is not undone: an open order keeps its lines; a dine-in table session open at a `dine-in` removal (impossible with the day-close default) can still be billed through `core` billing. With `--now`, the CLI warns and lists open work.
- **R-7 Owner writes while removed.** Plugin-owned settings cannot be changed while the plugin is not held (E-8). Reads and exports work.

### 3.8 Policies (P-1 – P-7)

- **P-1 Two levels.** Each `PolicyDef` has `level: 'owner' | 'platform'`, a key, a Zod schema, a default, and bounds.
- **P-2 Owner policies live where they are today.** Owner-level policies are the module's own settings (columns or JSON in the module's tables, written through the module's owner routes, audited in `config_audit`). The catalog **references** them (`source: 'branch_engine_settings.smart_priority'`), so the owner app knows to show them only when the plugin is held. This spec adds no storage for them.
- **P-3 Platform policies.** Stored in `branch_plugin_policies` (§5.1), one row per (branch, plugin, key), written only by the platform admin (§3.9), each change audited in `platform_audit`. A missing row = the catalog default. They reach the hub in `entitlements.policies` (N-3), and the engine through `EngineConfigApplied` (E-7).
- **P-4 Hidden, not secret.** Platform policies are not shown in the owner app and not returned by any owner API. They are in the hub snapshot, which the hub admin `GET /queries/branch-config` returns; that query **strips** `entitlements.policies` (one line, H-row). They are not confidential (OQ-24 if they must be).
- **P-5 Removal keeps policies.** Removing a plugin keeps its policy rows (R-2).
- **P-6 Validation.** A platform policy value outside its schema or bounds is refused (`400 VALIDATION_FAILED`, details = Zod issues). The hub re-validates on apply; an invalid value falls back to the default and is recorded in `PluginEntitlementsApplied.skipped { kind: 'policy', key }`.
- **P-7 First policies: `smart-kitchen-priority`** (meanings and defaults belong to 03d; this spec only fixes the level. Defaults below follow 03d's open questions and are not decided here):

  | Key | Level | Meaning (03d) | Default (03d OQ) |
  |---|---|---|---|
  | `smart_priority` | owner | The branch switch (03d S-1) | `false` |
  | station weights `weight_*_pct` | owner | Order-type weight per station (03d W-1) | 03d OQ-8 |
  | `hold_ms` (category, item) | owner | Hold time per dish (03d H-1) | 03d OQ-10 |
  | `epsilon_ms` | platform | "Slack near zero" ε (03d Q-3, OQ-5) | 03d OQ-5 (proposal: 60 000, the keep) |
  | `padding_reserve_ms` | platform | The part of the promise padding `P − T` that rules may never use (03d §2.4: all of it) | the whole padding (03d §2.4) |
  | `keep_margin_spendable` | platform | Whether a backfill may spend an older line's keep (03d B-3, OQ-2) | `false` (option A) |
  | `early_pull` | platform | Whether a scheduled line may be pulled into freed capacity within its hold (03d OQ-4) | `false` |
  | `slack_includes_hold` | platform | `σ = min(σP, σH)` or `σP` only (03d OQ-6) | 03d OQ-6 |
  | `pack_when_no_parallel` | platform | Advance `T` or pack (03d OQ-7) | 03d OQ-7 |

  Owner's split (2026-12-10): ε, padding reserve, keep-margin use and early pull are platform; hold time and station weights are owner. The last two platform rows are this draft's proposal (OQ-25).

### 3.9 Platform admin (A-1 – A-7)

- **A-1 Who.** In v1.0 the platform admin is **us** (the vendor), never the owner. The owner cannot grant, remove or change platform policies.
- **A-2 How.** A cloud CLI, `apps/cloud/src/cli/plugins.ts`, using `SystemContext` like `seed-tenant` and `set-branch-settings` (01a §6.7). Subcommands: `list`, `grant`, `remove`, `extend` (new `ends_at`), `policy set`, `policy unset`, `history`. No HTTP route in v1.0 (OQ-11).
- **A-3 Named actor and reason.** Every write takes `--actor <platform admin name>` (must be a row of `platform_admins`, §5.1) and `--reason "<text>"` (1–500 chars). Missing either → refused.
- **A-4 Audit.** Every write appends one `platform_audit` row per changed entitlement or policy, in the same transaction: `actor`, `reason`, `tenant_id`, `branch_id`, `plugin_id`, `action` ∈ `grant`, `remove`, `extend`, `policy_set`, `policy_unset`, `before`, `after`, `catalog_version`, `at`. Insert-only (triggers block UPDATE / DELETE, Foundation §3.1). A no-op (same value) writes nothing and bumps nothing (01a S26 v1.0.2 rule).
- **A-5 Owner-visible part.** Grants, removals and extends (not policy changes) are visible to the owner on the Plugins page history (`GET /v1/admin/branches/:branch_id/plugins` returns them without `actor` and `reason`; OQ-26).
- **A-6 Hub record.** `PluginEntitlementsApplied` on the hub carries the cloud `config_version`; the hub's audit view (04) lists it as a system entry.
- **A-7 Dry run.** Every write subcommand accepts `--dry-run`: prints the effective-set change, dependants affected, open work (R-6), and writes nothing.

### 3.10 Migration of today's features (M-1 – M-6)

- **M-1 Seed everything used today.** The cloud migration grants every existing branch every `available` plugin marked "Pilot holds: yes" in §3.2, `state 'active'`, `ends_at null`, `actor 'migration'`, one `platform_audit` row each. The pilot tenant gets `multi-branch`.
- **M-2 Not seeded.** `smart-kitchen-priority`, `pickup-board`, `order-status-page`, `card-payments`, `customers`, `delivery` (not built or not approved here). Each is granted by the platform admin when it ships.
- **M-3 `customer-display` and `order-status-page`.** Seeded `active` where the feature is used today (OQ-9); `order-status-page` stays effective only with `public_status.enabled` (E-9).
- **M-4 Deploy order.** (1) Ship the hub build with `entitled()` and `LEGACY_EFFECTIVE`; no change (E-6). (2) Run the cloud migration and ship the cloud build that sends the key; the hub applies a held set equal to `LEGACY_EFFECTIVE` for the pilot, so `PluginEntitlementsApplied` is written once with no visible change. (3) Grant new plugins as they ship.
- **M-5 Proof.** The full gate and the pre-push e2e set run green with (a) the key absent and (b) the migrated set, with no test edited (T-20).
- **M-6 Existing settings.** No existing setting moves. Keys already gated by a hardware switch (E-9) keep the switch.

### 3.11 Billing hooks (B-1 – B-5; recorded, not built)

A later billing module needs these; v1.0 stores what costs nothing and defines the rest as reserved names.

- **B-1 Plan.** `branch_plugins.plan_id TEXT NULL` (always null in v1.0): later, a bundle ("Kitchen Pro" = `kitchen-screens` + `smart-kitchen-priority`). A plan is a set of plugin ids; entitlements remain per plugin.
- **B-2 Price.** No price is stored in v1.0. Later: `plugin_prices(plugin_id, currency_code, period, amount_minor, valid_from)`, never in the catalog code.
- **B-3 Trial.** `state 'trial'` and `ends_at` exist in v1.0 and are set by hand (`grant --trial 30d`). Later billing converts a trial to `active`.
- **B-4 Renewal.** `ends_at` + `grace_ms` (G-2) are the renewal hook: billing extends `ends_at` on payment; the hub needs nothing new.
- **B-5 Events for billing.** `platform_audit` is the billing source of truth for "who held what, when", by `catalog_version`.

### 3.12 Module decisions

| # | Decision | Why |
|---|---|---|
| PD-1 | Catalog is code, entitlements are data | A plugin cannot exist without its shipped, tested code |
| PD-2 | One function `entitled()`; hub check inside the writer before `authorize`; permission mask in `forSession` | One point per layer; same pattern as 05a O-9 |
| PD-3 | Absent key = legacy set | Deploy order independence; pilot unchanged |
| PD-4 | Lapse and removal at day close by default | No screen disappears mid-rush |
| PD-5 | Engine gets effective values via `EngineConfigApplied` | Engine stays pure and replayable |
| PD-6 | Platform admin by CLI in v1.0 | Smallest safe surface; the console waits for billing |

---

## §4. Contracts

### 4.1 Consumes

Snapshot builder and hub apply (01a §6.1, §3.4); `config_version` bump (01a S8); `SystemContext` CLIs (01a §6.7); command / query registries and `authorize` (00 §3.7); `directory.forSession` and `GET /queries/session` (00 §3.6, §6.20, 05a); `EngineConfigApplied` (03a §3.11); `BusinessDayClosed` (01a / 05 B25); 01d `alerts.closeMany`; `branchNow` (F D48).

### 4.2 Exposes

`PLUGIN_CATALOG`, `PluginId`, `entitled`, `ownerOf`, `effectiveSet`, `LEGACY_EFFECTIVE` (`@pos/domain/src/plugins.ts`); `PluginEntitlementsApplied` event; `plugin_entitlements` hub projection; session `plugins`; owner `GET /v1/admin/branches/:branch_id/plugins`.

### 4.3 Changes to other specs (applied by version bump on approval)

| Row | Spec | Change |
|---|---|---|
| X-1 | **Foundation** | §6.2: append `PLUGIN_NOT_ENTITLED`, `PLUGIN_DEPENDENCY_MISSING`, `PLUGIN_HAS_DEPENDANTS`, `PLUGIN_CORE_FIXED`, `PLUGIN_NOT_AVAILABLE` (no bump, R34). No other change |
| X-2 | **00 HPA** | `CommandDef.plugin`, `QueryDef.plugin` (required); pipeline step "plugin" before permission (E-2); `forSession` mask `not_entitled` (E-3); session query `plugins` and filtered `device.screens` (E-4, E-10); entry guard (E-5); `branch-config` query strips `entitlements.policies` (P-4); `public_status` two-key rule (E-9) |
| X-3 | **01a** | Snapshot V4 optional key `entitlements` (N-3, +2 statements, pins move); apply step N-4; owner-route write guard (E-8); owner app Plugins page (N-6); sections hidden by plugin (E-10) |
| X-4 | **01b** | Permission catalogue: each key gains `plugin` (C-3); role editor shows a grant whose plugin no branch holds as "Needs <plugin>" and keeps it on save (§2.4) |
| X-5 | **05a** | `SCREEN_KEYS` → plugin map (`dine_in`→`dine-in`, `parking`→`parking`, `pass`→`kitchen-screens`, `inventory`→`inventory`, others `core`); `SetDeviceProfile` refuses adding a non-entitled screen (E-4); device-profile form greys them |
| X-6 | **03a** | `EngineConfigApplied.settings` written with effective values and platform policies (E-7); one extra apply on an effective-set change |
| X-7 | **03d** | OQ-1 answered by this spec: Pro = plugin `smart-kitchen-priority`; S-2 hidden switch = shown only when held; the platform-level settings of P-7 move to `entitlements.policies` |
| X-8 | **01d** | Alert kinds owned by plugins; not raised and closed `obsolete` when not effective (E-11); lapse warning alert (G-4) |
| X-9 | **05, 08, 02a, 03b, 03c** | Each module's commands, queries, routes and alerts declare their plugin (C-3); passive lists (R-3) |

---

## §5. Data model and migrations

### 5.1 Cloud `NNNN_plugins.sql` (number at merge, README "Migration numbers")

```sql
CREATE TABLE platform_admins (
  name TEXT PRIMARY KEY,                 -- 'migration' seeded; people added by hand
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE branch_plugins (
  tenant_id UUID NOT NULL, branch_id UUID NOT NULL,
  plugin_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active','trial')),
  ends_at TIMESTAMPTZ NULL,
  grace_ms BIGINT NOT NULL DEFAULT 1209600000 CHECK (grace_ms BETWEEN 0 AND 7776000000),
  removed_at TIMESTAMPTZ NULL,           -- set on removal; row kept (history, re-enable)
  removal_effective TEXT NULL CHECK (removal_effective IN ('day_close','now')),
  plan_id TEXT NULL,                     -- B-1, null in v1.0
  granted_at TIMESTAMPTZ NOT NULL, granted_by TEXT NOT NULL REFERENCES platform_admins(name),
  PRIMARY KEY (tenant_id, branch_id, plugin_id),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, branch_id)
);
CREATE TABLE tenant_plugins (            -- scope 'tenant' ids (multi-branch)
  tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
  plugin_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active','trial')),
  ends_at TIMESTAMPTZ NULL, grace_ms BIGINT NOT NULL DEFAULT 1209600000,
  removed_at TIMESTAMPTZ NULL, plan_id TEXT NULL,
  granted_at TIMESTAMPTZ NOT NULL, granted_by TEXT NOT NULL REFERENCES platform_admins(name),
  PRIMARY KEY (tenant_id, plugin_id)
);
CREATE TABLE branch_plugin_policies (
  tenant_id UUID NOT NULL, branch_id UUID NOT NULL,
  plugin_id TEXT NOT NULL, key TEXT NOT NULL, value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL, updated_by TEXT NOT NULL REFERENCES platform_admins(name),
  PRIMARY KEY (tenant_id, branch_id, plugin_id, key)
);
CREATE TABLE platform_audit (            -- insert-only (triggers block UPDATE / DELETE)
  audit_id TEXT PRIMARY KEY,             -- ULID
  at TIMESTAMPTZ NOT NULL, actor TEXT NOT NULL REFERENCES platform_admins(name),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  tenant_id UUID NOT NULL, branch_id UUID NULL, plugin_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('grant','remove','extend','policy_set','policy_unset')),
  before JSONB NULL, after JSONB NULL, catalog_version INT NOT NULL
);
```

Plugin ids are checked against the catalog in code (a DB `CHECK` would need a migration per plugin). The tables are platform tables: owner routes read `branch_plugins` through `TenantScopedRepository` (read-only); writes only through `SystemContext`. The seed of M-1 is in the same migration.

### 5.2 Hub `NNNN_entitlements.sql`

```sql
CREATE TABLE plugin_entitlements (       -- projection of PluginEntitlementsApplied
  plugin_id TEXT PRIMARY KEY,
  state TEXT NOT NULL, ends_at INTEGER NULL, grace_ms INTEGER NOT NULL,
  pending_removal_at INTEGER NULL, effective INTEGER NOT NULL CHECK (effective IN (0,1)),
  since INTEGER NOT NULL
);
```

Rebuilt from the log on replay like every projection.

---

## §6. Endpoints, commands and events

### 6.1 Cloud CLI (`apps/cloud/src/cli/plugins.ts`)

| Subcommand | Effect | Errors |
|---|---|---|
| `list --tenant T [--branch B]` | Held set, ends, pending removals, policies | — |
| `grant --tenant T --branch B --plugin P [--trial 30d] [--ends <date>] [--grace 14d] [--with-deps] --actor A --reason R [--dry-run]` | D-1; bump; audit | `PLUGIN_DEPENDENCY_MISSING`, `PLUGIN_NOT_AVAILABLE`, `PLUGIN_CORE_FIXED` |
| `remove … --plugin P [--cascade] [--now] …` | R-1, D-2; bump; audit | `PLUGIN_HAS_DEPENDANTS`, `PLUGIN_CORE_FIXED` |
| `extend … --plugin P --ends <date>|never …` | B-4 | — |
| `policy set|unset … --plugin P --key K [--value V] …` | P-3 | `VALIDATION_FAILED` |
| `history --tenant T [--branch B]` | `platform_audit` rows | — |

### 6.2 Owner API

`GET /v1/admin/branches/:branch_id/plugins` → `200 { data: { plugins: [{ plugin_id, name, state, ends_at, pending_removal_at }], available: [{ plugin_id, name, depends_on }], history: [{ plugin_id, action, at }] } }`. Owner JWT, branch in `allowed_branch_ids` (D54). 3 statements. No write route.

### 6.3 Hub event

`PluginEntitlementsApplied { config_version, source: 'snapshot' | 'grace_expired' | 'removal_due', effective: PluginId[], added: PluginId[], removed: PluginId[], skipped: Array<{ kind: 'plugin' | 'policy', id: string, reason: 'unknown' | 'dependency_missing' | 'invalid' }> }`, stream `branch`, `actor_id` null, `device_id 'hub'`. Written only when the effective set or the skipped list changes.

### 6.4 Hub query

`GET /queries/session` gains `plugins: PluginId[]` (00 §6.20). No new query.

---

## §7. Cross-cutting

- **Performance.** `entitled()` is a `Set.has`. The effective set is held in memory after COMMIT (D45 swap), read by the pipeline with no statement. Snapshot +2 statements; owner plugins route 3.
- **No N+1.** The catalog map is built once at start-up.
- **Security.** The check sits server-side at every layer; a client that ignores `plugins` still gets `403 PLUGIN_NOT_ENTITLED`. Entitlement writes have no HTTP surface in v1.0.
- **i18n.** Plugin names and the "not on" messages in en and ur.
- **Logging.** Apply and lapse decisions are events (audit), not only logs.

## §8. Client contract

- Staff app: tabs from the filtered `device.screens` (E-4); hidden actions from masked permissions (E-3); `entitled(session.plugins, …)` for un-keyed routes (E-10); a frame on `PluginEntitlementsApplied` re-reads the session (N-5).
- Owner app: Plugins page (N-6); sections and form parts hidden by plugin (E-10); role editor "Needs <plugin>" (X-4); banners for lapse warnings (G-4) and re-enable (R-4).
- Hub admin pages and KDS: "not on for this branch" page (E-5).

## §9. Error catalogue additions

| Code | Status | `details` | When |
|---|---|---|---|
| `PLUGIN_NOT_ENTITLED` | 403 | `{ plugin_id, branch_id? }` | Hub command / query / entry, cloud owner write, `SetDeviceProfile` adding a screen, for a plugin not effective (E-2, E-4, E-5, E-8) |
| `PLUGIN_DEPENDENCY_MISSING` | 409 | `{ plugin_id, missing: PluginId[] }` | Grant without dependencies (D-1) |
| `PLUGIN_HAS_DEPENDANTS` | 409 | `{ plugin_id, dependants: PluginId[] }` | Remove with dependants and no `--cascade` (D-2) |
| `PLUGIN_CORE_FIXED` | 409 | `{}` | Grant or remove `core` (D-3) |
| `PLUGIN_NOT_AVAILABLE` | 409 | `{ plugin_id, status }` | Grant an unknown or reserved id (C-7) |

The last four are CLI errors in v1.0 (printed, exit code 2) and keep their names for a later console.

---

## §10. Tests

### 10.1 Catalog (unit, `@pos/domain`)

- **T-1** Every command, query, permission, `SCREEN_KEYS` member, entry, alert kind and owner route has exactly one owning plugin; none owned by a `reserved` plugin.
- **T-2** `depends_on` acyclic; ids known; tenant-scope rule (C-4); every id kebab-case and unique.
- **T-3** Lint: no import of `branch_plugins`, `entitlements` snapshot key or `PLUGIN_CATALOG` internals outside the allowed files (E-1).
- **T-4** `effectiveSet`: `core` always in; dependency closure fail-closed (D-4); `ends_at + grace` (G-2); pending removal due at day close (R-1, G-3); `LEGACY_EFFECTIVE` when the key is absent (E-6); dependant capped by dependency end (D-6).

### 10.2 Dependency rules (cloud CLI, integration on Postgres)

- **T-5** Grant without deps → `PLUGIN_DEPENDENCY_MISSING` listing them; `--with-deps` grants all, one audit row each, one `config_version` bump.
- **T-6** Remove with dependants → `PLUGIN_HAS_DEPENDANTS`; `--cascade` removes dependants first, one bump.
- **T-7** `core` grant / remove → `PLUGIN_CORE_FIXED`; reserved id → `PLUGIN_NOT_AVAILABLE`.
- **T-8** Missing `--actor` / `--reason` or unknown actor → refused, nothing written. No-op → no audit, no bump. `--dry-run` writes nothing.
- **T-9** `platform_audit` UPDATE / DELETE blocked by trigger.

### 10.3 Every layer refuses (hub and cloud integration)

- **T-10 Hub command.** For one command per non-core plugin (table-driven from the catalog): held → existing behaviour; not effective → `403 PLUGIN_NOT_ENTITLED` before any permission check, nothing appended, idempotency record as for any refusal.
- **T-11 Hub query.** Same, table-driven.
- **T-12 Permissions.** A role granting `run-pass` on a branch without `kitchen-screens`: session shows `{ grant: 'not_granted', masked: 'not_entitled' }`; approver lookups skip it; role row unchanged.
- **T-13 Screens.** Profile `[dine_in, pass]` without `kitchen-screens` → session `screens: ['dine_in']`; deep link `#/pass` → inbox; `SetDeviceProfile` adding `pass` → 403; removing stored `pass` → OK.
- **T-14 Entries.** `/kds/` and `/admin/food-cost/` without their plugin → 403 page (en / ur), not 404.
- **T-15 Engine.** `smart_priority` stored `true`, plugin not held → `EngineConfigApplied.settings.smart_priority === false`, platform policies absent; then granted → `true` with policies; replay of the log rebuilds the same engine state (03d AC-S.1 holds with the plugin absent).
- **T-16 Cloud owner write.** PATCH a station weight on a branch without `smart-kitchen-priority` → 403; GET still returns the stored values.
- **T-17 Alerts.** Removing `inventory` closes open inventory alerts `obsolete` and raises none after.

### 10.4 Offline grace

- **T-18** Hub offline with a trial ending: effective until `ends_at + grace`; lapses at the next `BusinessDayClosed` after that (or +24 h); `PluginEntitlementsApplied { source: 'grace_expired' }`; warning alert from 3 days before (G-4). Wall clock wound back → no extension (G-5). Renewal on the next poll → no lapse.

### 10.5 Remove and re-enable keep data

- **T-19** For `inventory`, `recipes-food-cost` and `dine-in`: seed a day of data, remove (`day_close`), check effective only after the close, no row or event count changes, passive appenders still write (R-3 option A), then grant again: every screen, setting value and report reads the pre-removal data plus the passive data, byte-equal to a branch that never lost the plugin (except the `PluginEntitlementsApplied` events).

### 10.6 Migration proof

- **T-20** Full gate and pre-push e2e set green with (a) no `entitlements` key and (b) the M-1 seeded set, no test edited. Snapshot hash and statement pins updated once (X-3).
- **T-21** Seed check: every existing branch holds exactly the §3.2 "Pilot holds" set; one `platform_audit` row per grant, actor `migration`.

---

## §11. Build order (for the plan; not built here)

1. Domain: catalog, `entitled`, `effectiveSet`, `LEGACY_EFFECTIVE`, T-1 – T-4.
2. Every registry definition declares `plugin`; start-up check (no behaviour change).
3. Hub: projection, event, apply step, pipeline check, `forSession` mask, session `plugins`, entry guard (with key absent: no change; T-20 a).
4. Cloud: migration + seed, CLI, snapshot key, owner read route, owner write guards.
5. Engine effective values (E-7), alerts (E-11), grace and day-close lapse (G-3).
6. Owner app Plugins page, hidden sections, role editor; staff app toasts.
7. T-19, T-20 b, T-21.

---

## §12. Definition of Done, open questions, deferred

### 12.1 Definition of Done

All §10 tests green; normal gate and CI green; the pilot branch shows no change (T-20); the cross-spec rows X-1 – X-9 applied by version bump; README row updated; owner has answered the open questions that block the build (marked **B** below).

### 12.2 Checklist

- [ ] Catalog confirmed (OQ-1) · [ ] `entitled()` the only check (T-3) · [ ] every layer refuses (T-10 – T-17) · [ ] dependency rules (T-5 – T-7) · [ ] grace (T-18) · [ ] remove / re-enable (T-19) · [ ] migration proof (T-20, T-21) · [ ] audit (T-8, T-9)

### 12.3 Open questions for the owner

| # | Question | Options / why it matters |
|---|---|---|
| **OQ-1 (B)** | Confirm the first catalog (§3.2): the ids, names, how fine the split is, and what is in `core`. | Fewer plugins = simpler selling; more = closer to "pay what you need". |
| **OQ-2** | Are deals (01c) core, or a plugin `deals`? | Variants and modifiers are basic menu needs; deals may be an upsell. |
| **OQ-3 (B)** | Which ordering is core: counter / takeaway (this draft), or none, with every order type a plugin (`takeaway`, `dine-in`, `parking`, `delivery`)? | A dine-in-only restaurant would otherwise pay for takeaway it already has in core. |
| **OQ-4 (B)** | The timing engine (promises, hold-and-fire) is in core because every order carries `T` / `P` today. Should a cheaper "no kitchen timing" core exist? | Needs a 03a / 02b change (orders without promises); not possible as an unlock only. |
| **OQ-5** | Receipt / bill printing in core, and only kitchen tickets in `kitchen-printing`? | Most counters need a receipt printer. |
| **OQ-6** | Service charge: core or plugin? | Small; tied to dine-in in practice. |
| **OQ-7** | May a branch hold neither `kitchen-screens` nor `kitchen-printing`? Should `mark-served` belong to `core`, `dine-in` or `kitchen-screens`? Split KDS and Pass into two plugins? | Kitchen visibility; one owner per permission (C-3). |
| **OQ-8** | Does `daily-sheet` need `recipes-food-cost`, or only `inventory`? | 08d-2 reads 08c; 08d-1 may not. |
| **OQ-9** | Seed `customer-display` and `order-status-page` for the pilot? Is the customer display used there today? | M-3. |
| **OQ-10 (B)** | Tax authority integration is a legal requirement in some jurisdictions (PRA in Punjab). Can it be a paid plugin, or must it be core wherever the law requires it? | Selling compliance separately may be unacceptable. Option: core when `jurisdiction_id` requires it, plugin otherwise. |
| **OQ-11** | Platform admin console (web) in a later version, or CLI only until billing? | v1.0 = CLI. |
| **OQ-12** | Counted limits (number of KDS screens, devices, staff) as part of plugins? | R5 says devices are unlimited today. |
| **OQ-13** | Is `multi-branch` a plugin at all, or the number of branches the billing unit? | Tenant scope adds a second table. |
| **OQ-14** | Which of today's reports are core and which go to `owner-reports` when 07 lands? | The Z report must stay core. |
| **OQ-15** | Does `smart-kitchen-priority` need `kitchen-screens` (this draft), or also work with printers only? | 03d measures starts from KDS taps. |
| **OQ-16** | When a release adds a dependency (D-5), is the added plugin free for existing holders? | Billing. |
| **OQ-17** | Tenant-level data (menu, recipes, stock items): writable when at least one branch holds the plugin (this draft), or only when every branch covered by the write holds it? | Mixed-plan tenants. |
| **OQ-18** | Owner Plugins page: show plugins not held, with prices, or only held ones? Wording "Ask us to turn this on"? | Sales channel. |
| **OQ-19 (B)** | Grace period default: 14 days? Per plugin or per branch? | Offline restaurants; trust. |
| **OQ-20 (B)** | Lapse and removal take effect at the next day close (this draft), or immediately? | No screen vanishes mid-rush vs. control. |
| **OQ-21** | Who sees the "ends soon" warning: owner only, or staff with `close-business-day` too? | Staff may not need to know. |
| **OQ-22 (B)** | While a plugin is off, keep passive data (sale cost, stock depletion) accruing (this draft), or stop it? | No gap on re-enable vs. not doing work that is not paid for. |
| **OQ-23** | On re-enable, settings come back as stored (this draft), or the plugin's switches come back OFF? | Surprise vs. convenience. |
| **OQ-24** | Must platform policies be confidential from the owner (encrypted / never on the hub UI), or only hidden (this draft)? | Hidden is enough for tuning values. |
| **OQ-25** | Confirm the levels of `slack_includes_hold` and `pack_when_no_parallel` (platform in this draft). | Owner named four platform and two owner settings. |
| **OQ-26** | Does the owner see who at the vendor changed a plugin, and why? | Transparency vs. internal notes. |

### 12.4 Deferred

- Billing module: prices, invoices, payment, automatic trial conversion and renewal (§3.11).
- Platform admin console and platform admin roles (more than "a name in `platform_admins`").
- Self-serve plugin switch for the owner.
- Counted limits (OQ-12).
- Third-party plugins.
