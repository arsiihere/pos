# 10 Hub Appliance v0.4.1 — hostile review, run 3

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.4.1.md` (delta: §3.4a quiet state, A6b build choice, I-3, A17).
- Against: run 2, code at `main` `0cd8c36`: `db/migrations/0001_event_store.sql` (events table), `lib/boot.ts:198,267`, `auth/pin.ts:141–151`, `tables/ordering.ts:142–153`, `lib/net.ts:56`, `packages/events` (event names).
- Method: every new rule read against the real schema and the real writers of events; then the launcher's choice walked through install, upgrade, failed update and a lost `current.json` on both OSes.

**Verdict: REQUEST CHANGES** — 0 Blocker / 1 Major / 3 Minor / 1 Nit. All fixed in v0.4.2.

---

## Major

**HA3-1 — The quiet state misses real work, and names a column that does not exist.** A15a defines activity as "the `created_at` of the newest event whose `actor_id` is not null".
1. The events table has no `created_at`; it has `occurred_at` and `recorded_at` (`0001_event_store.sql:10–11`).
2. `actor_id` null does **not** mean "the hub did it". Events caused by a person at a device are written with `actor_id: null` and the device's id, for example `StaffPinLockedOut` / `DevicePinLockedOut` (`auth/pin.ts:141–151`, `device_id: o.eventDeviceId`). Hub-made events are the ones with `device_id: 'hub'` (`tables/ordering.ts:142–153`, `lib/boot.ts`). With the A15a rule, staff working only through such paths would count as "idle": the installer would not warn, and in P2 the updater could switch during service.
**Fix:** a person event = `device_id <> 'hub' OR actor_id IS NOT NULL`; its time = `recorded_at` (hub clock, the same clock as `now`). Boot read: `SELECT recorded_at FROM events WHERE device_id <> 'hub' OR actor_id IS NOT NULL ORDER BY seq DESC LIMIT 1` (walks back from the newest row; no new index). T21 adds a device-made, actor-null event that must reset `idle_minutes`, and a hub tick that must not.

## Minor

**HA3-2 — The rollback query is wrong too.** A17's `inspect-seq` uses `WHERE type NOT IN ('HubStarted','ClockAlarm', <migration audit types>)`. The column is `event_type`, and migrations write **no** events (`packages/events` has `HubStarted`, `HubProvisioned`, `ClockAlarm`; nothing for migrations). **Fix:** `SELECT MAX(seq) FROM events WHERE event_type NOT IN ('HubStarted','ClockAlarm')`. Deliberately strict: any other event after the backup (a tick, a fiscal submission, an order) blocks the automatic restore, because restoring would erase it (a fiscal submission erased locally would be sent twice). T20 runs the query on a DB built by the real migrations.

**HA3-3 — Linux install writes no `COMMITTED` marker.** A6b rule 3 falls back to committed builds only; I-2 and I-3 write the marker, but I-4 (`install.sh`) does not. A Linux hub that loses `current.json` would find nothing runnable and stop with `no_runnable_build`. **Fix:** I-4 writes `COMMITTED` before `current.json`, like the installer; T9 runs for both OS layouts.

**HA3-4 — Folder cleanup can remove what the launcher needs.** I-3 "keeps the newest 2 committed app folders"; A17 removes "app folders other than `to` and `from`". Neither says it never removes the folder `current.json` names or one named by an update in progress. **Fix:** one cleanup rule (A6e): delete only folders that are not named by `current.json`, not `from` / `to` of a non-final `update-state.json`, and not among the 2 highest committed builds. Installer and hub both call it.

## Nit

**HA3-5** A15b rule 2 says "no business day open → ok" before the open-items rule. Correct as written (05 closes a day only with nothing open), but say why in the rule so a later change to day close does not silently break it.
