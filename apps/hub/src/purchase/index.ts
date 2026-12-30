import type { FastifyInstance } from 'fastify';
import { commandRegistry } from '../commands/route.js';
import type { HubDeps } from '../server.js';
import { ClosePurchaseOrderLines, MovePurchaseOrder, SendPurchaseOrder } from './commands/orders.js';
import { PrintPurchaseOrder } from './commands/print-order.js';
import { registerOrderNeedsQuery } from './queries/order-needs.js';
import { registerPurchaseOrderQueries } from './queries/orders.js';

/** 15 v0.3: purchase orders. */
export function registerPurchase(app: FastifyInstance, deps: Pick<HubDeps, 'config'>): void {
  const commands = commandRegistry(app);
  commands.register(SendPurchaseOrder);
  commands.register(MovePurchaseOrder);
  commands.register(ClosePurchaseOrderLines);
  commands.register(PrintPurchaseOrder);
  registerOrderNeedsQuery(app);
  registerPurchaseOrderQueries(app, () => deps.config.provisioned?.branch_name ?? '');
}
