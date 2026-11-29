import type { FastifyInstance } from 'fastify';
import { registeredTicks, registerTick } from '../../alerts/tick.js';
import type { ProjectionRegistry } from '../../projections/registry.js';
import type { HubDeps } from '../../server.js';
import { registerKdsConfigQuery } from '../../queries/kds-config.js';
import { registerKdsConfigHook } from '../config-hook.js';
import { provideKds } from '../contracts.js';
import { BAG_READY_DEADLINE_TICK, bagReadyDeadlineTick, registerBagReady } from '../bag-ready.js';
import { registerOrderScreens } from '../order-screens.js';
import { registerKdsAudiences } from '../../ws/kds-audiences.js';
import { registerPointCatchUp } from '../../ws/point-catch-up.js';
import { bindPassIdleHold } from '../pass-idle-hold.js';
import { bindPresence, KDS_PRESENCE_TICK, kdsPresenceTick, stationPresenceOf } from '../presence.js';

// 03b lane B6 (b20, b21, b22, b23): this lane's wiring lines go here and only here (phase 0 P0.11). Only lane B6 edits this file.
// register(): commands, queries, catch-ups, audiences, ticks, provideKds(...) — called once per server by registerKds.
// registerProjections(): this lane's projections, in the order kds/index.ts calls the lanes (after 02b's orders).

export function register(app: FastifyInstance, deps: HubDeps): void {
  // b20 (§3.6, §6.20; G-13): the per-db presence host, the tick (process-wide, registered once), stationPresence()
  bindPresence(app, deps);
  if (!registeredTicks().some((t) => t.name === KDS_PRESENCE_TICK)) registerTick(kdsPresenceTick);
  provideKds({ stationPresence: () => stationPresenceOf(deps.db) }); // this hub's host, by its db
  // b21 (§6.15, §6.16): the point_view part and the point_lines frame
  registerPointCatchUp(app, deps);
  // b22 (§6.17): line and Pass event audiences (incl. the takeover set)
  registerKdsAudiences(app, deps);
  // ⚠️ 03b v1.0.16 §3.5 step 4, §6.21 (run 3 verify): the order → counter screen map of the ready_to_serve device filter
  registerOrderScreens(deps);
  // ⚠️ 03b v1.0.16 §3.5 (R8, D8; run 3 R3-B-3): the order-level counter alert and R8 epoch, before every commit
  registerBagReady(deps);
  if (!registeredTicks().some((t) => t.name === BAG_READY_DEADLINE_TICK)) registerTick(bagReadyDeadlineTick); // process-wide, once
  // b23 (§3.10, §6.12): the archived-station hook + station_notice; GET /admin/queries/kds-config
  registerKdsConfigHook(app);
  registerKdsConfigQuery(app);
  // ⚠️ 03b v1.0.22 §3.4a (owner 2026-11-29 QA-R4, R4-1): the Pass idle hold
  bindPassIdleHold(deps);
}

export function registerProjections(projections: ProjectionRegistry): void {
  void projections;
}
