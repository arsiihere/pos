import type { FastifyInstance } from 'fastify';
import type { ProjectionRegistry } from '../../projections/registry.js';
import type { HubDeps } from '../../server.js';
import { registerPassReceiversQuery } from '../../queries/pass-receivers.js';
import { registerHandoverCommand } from '../commands/handover.js';
import { registerReadyCommands } from '../commands/ready.js';
import { provideKds } from '../contracts.js';
import { bindPassProjectionLog, passProjection } from '../pass-projection.js';
import { readyTileMarks } from '../ready-tile-marks.js';
import { registerTileMarks } from '../../tables/tile-marks.js';
import { undoReadyForLines } from '../undo-ready.js';

// 03b lane B4 (b13, b14, b15, b9b): this lane's wiring lines go here and only here (phase 0 P0.11). Only lane B4 edits this file.
// register(): commands, queries, catch-ups, audiences, ticks, provideKds(...) — called once per server by registerKds.
// registerProjections(): this lane's projections, in the order kds/index.ts calls the lanes (after 02b's orders).

export function register(app: FastifyInstance, deps: HubDeps): void {
  void app;
  void deps;
  // b13 (§5, §7 logging): the pass projection's `kds.fold_skipped` line (ids and counts only)
  bindPassProjectionLog(deps.projections, (line) => {
    app.log.warn(line, 'kds.fold_skipped');
  });
  // b14 (§6.6, §6.7): MarkReadyToServe, UndoReadyToServe
  registerReadyCommands(app);
  // b15 (§6.8, §6.11): Handover, GET /queries/pass-receivers
  registerHandoverCommand(app);
  registerPassReceiversQuery(app);
  // b9b (§3.2 step 5): the Ready part of UndoDone; per server build (a test that cleared it gets it back)
  provideKds({ undoReadyForLines });
  // ⚠️ 03b v1.0.24 §4.2 (DN-K): the floor tile's `ready_lines` reader (02a registerTileMarks; deduped per function)
  registerTileMarks(readyTileMarks);
}

export function registerProjections(projections: ProjectionRegistry): void {
  void projections;
  // b13 (§5): projection `pass` (with reset)
  projections.register(passProjection(projections));
}
