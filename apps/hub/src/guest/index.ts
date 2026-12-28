import type { FastifyInstance } from 'fastify';
import type { HubDeps } from '../server.js';
import { registerTableCodeCommands } from './commands/table-codes.js';
import { registerVisitFolds } from './visit-folds.js';

// 02q wiring on the main listener. The guest listener itself is its own server (§6.1), never a route here.
export function registerGuest(app: FastifyInstance, deps: HubDeps): void {
  registerTableCodeCommands(app);
  registerVisitFolds(deps.writer, deps.db, (line) => app.log.error(line, 'guest visits: a fold failed'));
}
