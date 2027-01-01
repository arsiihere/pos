import type { FastifyInstance } from 'fastify';
import { registerCustomerBackfill } from './backfill.js';
import { registerArchiveCustomer } from './commands/archive-command.js';
import { registerCustomerBlacklistCommands } from './commands/blacklist-commands.js';
import { registerCustomerAddressCommands } from './commands/address-commands.js';
import { registerCustomerPhoneCommands } from './commands/phone-commands.js';
import { registerCustomerQueries } from './queries/customer-queries.js';

// ⚠️ 13 v1.1 §11: the customers module's routes (commands §6.1, queries §6.2).
export function registerCustomers(app: FastifyInstance): void {
  registerCustomerPhoneCommands(app); // §6.1 #1 – #5
  registerCustomerAddressCommands(app); // §6.1 #6 – #8
  registerCustomerBlacklistCommands(app); // §6.1 #9 – #10
  registerArchiveCustomer(app); // §6.1 L4 (12r v0.10 §6.8)
  registerCustomerQueries(app); // §6.2 Q1 – Q3
  registerCustomerBackfill(app); // §6.1 #11, §6.1a
}
