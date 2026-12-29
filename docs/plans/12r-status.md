# 12r status

**State:** Phase 1, building (started 2026-12-29).

Shared contract (first commit): migrations `0054_rider_device`, `0055_rider_outcomes`; `DeviceType 'rider'`; `DeliveryBagChecked`; `by`, `rider_said`, `after_came_back`; `queuedFloor`; `actor.deviceType`.

| Lane (branch) | Tasks | State |
|---|---|---|
| A `rider/p1-devices` | 1.2, 1.3, 1.9 | building |
| B `rider/p1-outcomes` | 1.5 (folds), 1.6, 1.7, 1.8 | building |
| C `rider/p1-counter` | 1.10, 1.11, spec rows of 1.0 | building |
| D `rider/ahead-pure` | 3.1, 6.2, 7.1 (TypeScript side): pure functions nobody waits for | building |

**Owner's to-do:** Google developer account (STOP 1).
**Machine:** 7 GB, 2 cores: one heavy command at a time (`flock /tmp/pos-gate.lock`), `turbo --concurrency=1`. Android cannot be built here: `rider.yml` on GitHub.
