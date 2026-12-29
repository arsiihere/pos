// ⚠️ 12 v1.4 §6.1: the delivery commands, registered once per server by buildHubServer (after 02b's).
import type { FastifyInstance } from 'fastify';
import { registerAddressCommand } from './address.js';
import { registerAttendanceCommand } from './attendance.js';
import { registerBlacklistedCodCommand } from './blacklisted-cod.js';
import { registerChargeCommand } from './charge.js';
import { registerCloseDoorPayment } from './close-door-payment.js';
import { registerConfirmBag } from './confirm-bag.js';
import { registerDispatchTrip } from './dispatch-trip.js';
import { registerMarkCommands } from './mark.js';
import { registerRiderShortCommands } from './rider-shorts.js';
import { registerPauseCommand } from './pause.js';
import { registerPayPlanCommand } from './pay-plan.js';
import { registerPrintDoorReturnSlip } from './print-door-return.js';
import { registerRecordDoorPayment } from './record-door-payment.js';
import { registerReprintCommand } from './reprint.js';
import { registerSettleRider } from './settle.js';

export function registerDeliveryCommands(app: FastifyInstance): void {
  registerDispatchTrip(app); // #2 (§11 task 8a)
  registerMarkCommands(app); // #3, #4 (§11 task 8b)
  registerConfirmBag(app); // #18 (12r v0.9 RC-8)
  registerRecordDoorPayment(app); // #16 (12r v0.10 §6.2)
  registerCloseDoorPayment(app); // #17, #19 (12r v0.10 §6.4)
  registerAddressCommand(app); // #5 (§11 task 8b)
  registerChargeCommand(app); // #6 (§11 task 8c)
  registerBlacklistedCodCommand(app); // #7 (§11 task 8c)
  registerRiderShortCommands(app); // #9, #10 (§11 task 10)
  registerPauseCommand(app); // #12 (12 v1.5 DR-5, task 11a)
  registerAttendanceCommand(app); // #15 (12 v1.5 DR-15, task 11a)
  registerReprintCommand(app); // #13 (12 v1.5 DR-6, task 11a)
  registerPayPlanCommand(app); // #14 (12 v1.5 DR-7, task 11a)
  registerSettleRider(app); // #8 (12 v1.6 S-1 – S-12, task 10)
  registerPrintDoorReturnSlip(app); // 12r v0.10 §6.4a
}
