import type { FastifyInstance } from 'fastify';
import { registerTableCodeCommands } from './commands/table-codes.js';

// 02q wiring on the main listener. The guest listener itself is its own server (§6.1), never a route here.
export function registerGuest(app: FastifyInstance): void {
  registerTableCodeCommands(app);
}
