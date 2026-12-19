import type { FastifyInstance } from 'fastify';
import { registerCustomerPhoneCommands } from './commands/phone-commands.js';

// ⚠️ 13 v1.1 §11: the customers module's routes (commands now; queries in task 10).
export function registerCustomers(app: FastifyInstance): void {
  registerCustomerPhoneCommands(app); // §6.1 #1 – #5
}
