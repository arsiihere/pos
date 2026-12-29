# 12r status

**State:** phases 1 - 3 building in five lanes. Pictures A approved by the owner on 2026-12-29 ("build now").

| Lane (branch) | Now | Done |
|---|---|---|
| A `rider/p1-devices` | 3.7 pictures | 1.2, 1.3, 1.9 |
| B `rider/p1-outcomes` | 3.5, 3.8 | 1.5 - 1.8, 3.2, 3.3, 3.4 |
| C `rider/p1-counter` | - | 1.0, 1.11, spec rows 3.0 and 4.0 |
| D `rider/ahead-pure` | 1.10 counter screens | 3.1, 3.6, 6.2, 7.1 (TypeScript) |
| E `rider/ahead-kotlin` | 2.6 phone screens, 2.7 | 2.1 - 2.5, 2.8, 7.1 (Kotlin); never built by Gradle yet |
| F `rider/ahead-cloud` | 7.3 | 7.2, 6.5 (hub side) |

**Open points for later tasks (lead):**
- 3.1: the money hole "too much is paid twice" is fixed in spec v0.10, the function, its tests and `door-money.mjs`.
- 4.2: `ZReportIssued.after_close[].amount_minor` is not negative today, but B-1 needs a minus. Settle it before 4.2 (05 v1.0.107 marks it).
- 4.0: the `rider_settled` audit map changes old rows on a rebuild: the migration of phase 3 deletes the `audit` checkpoint, or the map is applied only when the new field is there.
- 4.3: "found under another number" may point at an EARLIER trip's payment. Then the manager must be asked "Did Bilal take cash?" as the cashier is at the settle (`door-money.mjs 0 12682`; 1 of 20,000 loaded evenings).
- 3.4 builds `numberCountsAt`; its counter use stands in B-1 (phase 4): both reach `main` together.
- 3.5: `door_card_enabled` must not be switched on before Q2 and #8 know the card (rider-cash.ts passes no `card`; settle.ts refuses `card_mode`).
- STOP 1: the Urdu texts (approve page, owner switch, notifications) get a native read by the owner.
- CLAUDE.md's e2e list does not name `12r-` yet; `e2e-shard.mjs` does.
- Merge day: spec versions and migration numbers clash with 08e and 02q; whoever merges second renumbers.

**Owner's to-do:** Google developer account (STOP 1).
**Machine:** 7 GB, 2 cores: one heavy command at a time (`flock /tmp/pos-gate.lock`), `turbo --concurrency=1`. Android cannot be built here: `rider.yml` on GitHub.
