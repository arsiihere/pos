import type { FastifyInstance } from 'fastify';
import { registerOrderNeedsQuery } from './queries/order-needs.js';

/** 15 v0.3: purchase orders. */
export function registerPurchase(app: FastifyInstance): void {
  registerOrderNeedsQuery(app);
}
