# 12r status

**State:** Phase 1, building (started 2026-12-29).

Shared contract (first commit): migrations `0054_rider_device`, `0055_rider_outcomes`; `DeviceType 'rider'`; `DeliveryBagChecked`; `by`, `rider_said`, `after_came_back`; `queuedFloor`; `actor.deviceType`.

| Lane (branch) | Tasks | State |
|---|---|---|
| A `rider/p1-devices` | 1.2, 1.3, 1.9 | building |
| B `rider/p1-outcomes` | 1.5 (folds), 1.6, 1.7, 1.8 | building |
| C `rider/p1-counter` | 1.10, 1.11, spec rows of 1.0 | building |
| D `rider/ahead-pure` | 3.1, 6.2, 7.1 (TypeScript side): pure functions nobody waits for | building |

**Open points for later tasks (lead):**
- 3.1: the money hole "too much is paid twice" is fixed in spec v0.10, the function, its tests and `door-money.mjs`.
- 4.2: `ZReportIssued.after_close[].amount_minor` is not negative today, but B-1 needs a minus. Settle it before 4.2 (05 v1.0.107 marks it).
- 4.0: the `rider_settled` audit map changes old rows on a rebuild: the migration of phase 3 deletes the `audit` checkpoint, or the map is applied only when the new field is there.
- 4.3: "found under another number" may point at an EARLIER trip's payment. Then the manager must be asked "Did Bilal take cash?" as the cashier is at the settle (`door-money.mjs 0 12682`; 1 of 20,000 loaded evenings).
- 3.4 builds `numberCountsAt`; its counter use stands in B-1 (phase 4): both reach `main` together.
- CLAUDE.md's e2e list does not name `12r-` yet; `e2e-shard.mjs` does.
- Merge day: spec versions and migration numbers clash with 08e and 02q; whoever merges second renumbers.

**Owner's to-do:** Google developer account (STOP 1).
**Machine:** 7 GB, 2 cores: one heavy command at a time (`flock /tmp/pos-gate.lock`), `turbo --concurrency=1`. Android cannot be built here: `rider.yml` on GitHub.
