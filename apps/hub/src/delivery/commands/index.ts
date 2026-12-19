// ⚠️ 12 v1.4 §6.1: the delivery commands, registered once per server by buildHubServer (after 02b's).
import type { FastifyInstance } from 'fastify';
import { registerDispatchTrip } from './dispatch-trip.js';

export function registerDeliveryCommands(app: FastifyInstance): void {
  registerDispatchTrip(app); // #2 (§11 task 8a)
}
