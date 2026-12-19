import type { FastifyInstance } from 'fastify';
import { registerCustomerBlacklistCommands } from './commands/blacklist-commands.js';
import { registerCustomerAddressCommands } from './commands/address-commands.js';
import { registerCustomerPhoneCommands } from './commands/phone-commands.js';

// ⚠️ 13 v1.1 §11: the customers module's routes (commands now; queries in task 10).
export function registerCustomers(app: FastifyInstance): void {
  registerCustomerPhoneCommands(app); // §6.1 #1 – #5
  registerCustomerAddressCommands(app); // §6.1 #6 – #8
  registerCustomerBlacklistCommands(app); // §6.1 #9 – #10
}
