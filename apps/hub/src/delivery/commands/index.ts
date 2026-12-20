// ⚠️ 12 v1.4 §6.1: the delivery commands, registered once per server by buildHubServer (after 02b's).
import type { FastifyInstance } from 'fastify';
import { registerAddressCommand } from './address.js';
import { registerBlacklistedCodCommand } from './blacklisted-cod.js';
import { registerChargeCommand } from './charge.js';
import { registerDispatchTrip } from './dispatch-trip.js';
import { registerMarkCommands } from './mark.js';
import { registerRiderShortCommands } from './rider-shorts.js';

export function registerDeliveryCommands(app: FastifyInstance): void {
  registerDispatchTrip(app); // #2 (§11 task 8a)
  registerMarkCommands(app); // #3, #4 (§11 task 8b)
  registerAddressCommand(app); // #5 (§11 task 8b)
  registerChargeCommand(app); // #6 (§11 task 8c)
  registerBlacklistedCodCommand(app); // #7 (§11 task 8c)
  registerRiderShortCommands(app); // #9, #10 (§11 task 10)
}
