// 02b §6.13 (AD-5 pattern of 02a): the zone stock kinds register at module load, before boot replays the alerts projection.
import { registerSendHeldOrder } from './commands/send-held-order.js';
import { registerLineMoneyChanged } from './open-order-bill.js';
import './zone-kinds.js';
// 02b §6.12: kind `comp`, the same way (top level, before the boot replay).
import './comp-kind.js';
// ⚠️ 02b v1.0.25 §6.12a (OR-7): kind `hand_over_unpaid`, the same way (top level, before the boot replay).
import './hand-over-unpaid-kind.js';
// ⚠️ 02b v1.0.25 TK-16 (R3-m-4): its audit actions, before the audit projection seals the registry.
import './unpaid-audit-map.js';
import type { FastifyInstance } from 'fastify';
import type { ProjectionRegistry } from '../projections/registry.js';
import { registerMarkServed } from './commands/mark-served.js';
import { registerTakeBackFollowUp } from './take-back-follow-up.js';
import { registerTakeBack } from './commands/take-back.js';
import { registerReleaseBoost } from './commands/release-boost.js';
import { registerReturnToKitchen } from './commands/return-to-kitchen.js';
import { ordersProjection } from './projection.js';
import { registerSubmitOrder } from './commands/submit-order.js';
import { registerEtaPreviewQuery } from './queries/eta-preview.js';
import { registerZoneStock } from './commands/zone-stock.js';
import type { HubDeps } from '../server.js';
import { registerRemoveItems } from './commands/remove-items.js';
import { registerSetLineWeight } from './commands/set-line-weight.js';
import { registerSeatingTotals } from '../tables/handover.js';
import { seatingTotals } from './exports.js';
import { registerCompLine } from './commands/comp-line.js';
import { registerRequestUnpaidHandover } from './commands/request-unpaid-handover.js';
import { registerContactAudience, registerLineCompedAudience } from './audiences.js'; // §6.19: its fixed audiences register at this module's load
import { registerOrdersCatchUp } from './catch-up.js';
import { registerOpenOrdersQuery } from './queries/open-orders.js';
import { registerOrderContactQuery } from './queries/order-contact.js';
import { registerCustomerOrdersQuery } from './queries/customer-orders.js';
import { registerGivenOutQuery } from './queries/given-out.js';
import { registerOrderViewQuery } from './queries/order-view.js';
import { registerSeatingOrdersQuery } from './queries/seating-orders.js';
import { registerZoneStockQuery } from './queries/zone-stock.js';
import { registerTopItemsQuery } from './queries/top-items.js';
import { registeredTicks, registerTick } from '../alerts/tick.js';
import { servedEstimateTick } from './served-estimate-tick.js';

// 02b wiring entry (§4.2; plan "02b exports and contracts"): commands, kinds, queries, catch-up, audiences.
// Called once from buildHubServer. Each lane appends its lines under its own marker (and its own import lines
// above), so the lanes' commits stay additive. The `void` lines stay: they keep no-unused-vars on.
export function registerOrders(app: FastifyInstance, deps: HubDeps): void {
  void app;
  void deps;
  // wave 1 lane A (projection orders, exports seatingTotals / orderLines / ordersOf)

  // wave 1 lane B (ledger lineShares, food rules foodDrafts)

  // wave 1 lane C (buildSubmit, zone routing)

  // wave 2 lane A (SubmitOrder, zone-served submit, eta-preview)
  registerSubmitOrder(app, deps); // §6.1 (queueable, §3.12); ⚠️ 12 v1.4: deps.deliveryBillingReady
  registerEtaPreviewQuery(app, deps.writer, deps.clock); // §6.14 (countsAsActivity false)

  // wave 2 lane B (RemoveItems + lineChangeDrafts, SetLineWeight, CompLine, comp kind)
  registerRemoveItems(app); // §6.2 (not queueable, §3.12)
  registerSetLineWeight(app); // §6.3 (not queueable, §3.12)
  registerCompLine(app); // §6.8 (approvable; online only, §3.12); kind `comp` (§6.12) registers at module load

  // wave 2 lane C (MarkServed, ReleaseItems, BoostOrder, ReturnToKitchen)
  registerMarkServed(app);
  registerTakeBack(app); // 24 §3 (not queueable); kind `take_back_request` (T-10) registers at module load
  registerTakeBackFollowUp(deps.writer, deps.db); // 24 T-4, T-10: closes cards and requests, before commit
  registerReleaseBoost(app);
  // ⚠️ 02b v1.0.38 §6.6a S6b: Send on a held round
  registerSendHeldOrder(app);
  registerReturnToKitchen(app);

  // wave 2 lane D (AddZoneStock, SetZoneStock)
  registerZoneStock(app);

  // wave 3 lane A (queries, catch-up, audiences)
  registerSeatingOrdersQuery(app); // §6.15
  registerOpenOrdersQuery(app); // §6.16
  registerZoneStockQuery(app); // §6.17
  registerTopItemsQuery(app); // §6.18c (⚠️ built by 02b v1.0.44 DN-B36)
  registerOrderContactQuery(app); // §6.18 (countsAsActivity true)
  registerGivenOutQuery(app); // 24 §2
  registerCustomerOrdersQuery(app); // ⚠️ 12 v1.5 DR-12: §6.18b (countsAsActivity true)
  registerOrderViewQuery(app); // ⚠️ 02b v1.0.11 §6.18a (Q-8; countsAsActivity false)
  const stopOrdersCatchUp = registerOrdersCatchUp(deps.clock); // catch-up part `orders`; removed when this server closes
  const stopCompAudience = registerLineCompedAudience(app); // §6.19 LineComped (directory per server)
  const stopContactAudience = registerContactAudience(deps.readDb); // ⚠️ 12 v1.4 §3.11: OrderContactSet by order type
  app.addHook('onClose', async () => {
    stopOrdersCatchUp();
    stopCompAudience();
    stopContactAudience();
  });

  // ⚠️ 02b v1.0.25 OR-7 (lane L-ORDERS-1 unpaid, U-2): RequestUnpaidHandover (§6.4a; not queueable)
  registerRequestUnpaidHandover(app);
  // ⚠️ 02b v1.0.25 §6.19 (run 3 R3-M-8; L-UNPAID-3 task 1): OpenOrderBillChanged after a line money change, before commit
  registerLineMoneyChanged(deps.writer);

  // wave 3 lane B (queued replays)

  // wave 3 lane C (handover card amount, G-1)
  registerSeatingTotals(seatingTotals);

  // 03b task 0e (G-2; §3.7, §6.11): tick served_estimate over 03b's handoversDue. The tick list is process-wide and
  // registerTick throws on a second name; every server build gets here (before 03b's pass ticks: registerKds runs after).
  if (!registeredTicks().some((t) => t.name === servedEstimateTick.name)) registerTick(servedEstimateTick);
}

// G-3: the `orders` projection (§5), registered where the hub's projection registry is created (boot, test hub).
// The lane appends its lines under its marker; the `void` line stays.
export function registerOrdersProjection(projections: ProjectionRegistry): void {
  void projections;
  // wave 1 lane A (projection orders)
  projections.register(ordersProjection());
}
