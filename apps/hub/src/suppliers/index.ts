// 14 v0.3: the module's commands and queries.
import type { FastifyInstance } from 'fastify';
import { commandRegistry } from '../commands/route.js';
import { AddSupplier, AddSupplierBill, AgreeSupplierBalance, ChangeDeliverySupplier, EnterOpeningBalance, MarkSupplierBill, RecordSupplierPayment, ReduceSupplierBill } from './commands/bills.js';
import { PaySupplierFromCounter, TakeSupplierMoneyBack } from './commands/counter.js';
import { registerSupplierQueries } from './queries/suppliers.js';
import { registerPrintSupplierStatement } from './commands/print-statement.js';
import { JoinPettyCash, UnjoinPettyCash } from './commands/petty-join.js';
import { UndoSupplierEntry } from './commands/undo.js';

export function registerSuppliers(app: FastifyInstance): void {
  const commands = commandRegistry(app);
  commands.register(AddSupplier);
  commands.register(EnterOpeningBalance);
  commands.register(AddSupplierBill);
  commands.register(ReduceSupplierBill);
  commands.register(ChangeDeliverySupplier);
  commands.register(MarkSupplierBill);
  commands.register(AgreeSupplierBalance);
  commands.register(RecordSupplierPayment);
  commands.register(PaySupplierFromCounter);
  commands.register(TakeSupplierMoneyBack);
  commands.register(UndoSupplierEntry);
  commands.register(JoinPettyCash); // 15 v0.3 §3.5
  commands.register(UnjoinPettyCash);
  registerPrintSupplierStatement(app);
  registerSupplierQueries(app);
}
