// ⚠️ 12 v1.5 DR-5, §6.1 #12 `SetDeliveryAreaPause` (§11 task 11a, test 65): a manager pauses an area until a time, or
// lifts it (`until_ms: null`). Permission `pause-delivery-area` (allowed-only, 01b v1.21). The area must be in the
// snapshot (`DELIVERY_AREA_INVALID`); `until_ms` > now and ≤ the business day's latest time (01a `businessDayLatestMs`,
// as 02b's pickup) else 422 PICKUP_TIME_INVALID. The same value again (or a lift of an area not paused, or a pause
// already over) → `{ changed: false }`. Event `DeliveryAreaPauseSet` on stream `delivery` / `area:<area_id>`.
// A pause ends by time with no event (readers compare `until_ms` with now). Statements: the pause row 1 + 1 append.
import { BUSINESS_DAY_END_LOCAL_MS_DEFAULT, businessDayLatestMs, DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import { DeliveryAreaPauseSet, DeliveryAreaPauseSetPayload, draftOf, type EventDraft } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { defineCommand } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { hubTime } from '../../lib/hub-time.js';
import { branchConfig } from '../../sync/branch-config-holder.js';
import { areaPausedUntil } from '../pauses.js';

export const SetDeliveryAreaPausePayload = z.object({ area_id: z.string().min(1).max(64), until_ms: z.number().int().nullable() }).strict();

export const SetDeliveryAreaPause = defineCommand({
  commandType: 'SetDeliveryAreaPause',
  payloadSchema: SetDeliveryAreaPausePayload,
  sessionKind: 'device',
  permission: 'pause-delivery-area',
  handle(ctx, p): { events: EventDraft[]; result: { changed: boolean } } {
    const state = ctx.state as EngineState;
    const config = branchConfig();
    if (config === null || state.business_day === null) throw new DomainError('BUSINESS_DAY_NOT_OPEN');
    const delivery = config.delivery;
    if (delivery === undefined || !delivery.enabled) throw new DomainError('DELIVERY_DISABLED', {});
    if (!delivery.areas.some((a) => a.area_id === p.area_id)) throw new DomainError('DELIVERY_AREA_INVALID', { area_id: p.area_id });
    const { now_ms: now, utc_offset_ms } = hubTime(ctx.clock);
    if (p.until_ms !== null) {
      const latest_ms = businessDayLatestMs(state.business_day.opened_at, config.day_min_gap_hours, config.business_day_end_local_ms ?? BUSINESS_DAY_END_LOCAL_MS_DEFAULT, utc_offset_ms);
      if (p.until_ms <= now) throw new DomainError('PICKUP_TIME_INVALID', { reason: 'too_early', pickup_at_ms: p.until_ms, earliest_ms: now + 1, latest_ms });
      if (p.until_ms > latest_ms) throw new DomainError('PICKUP_TIME_INVALID', { reason: 'after_day_end', pickup_at_ms: p.until_ms, earliest_ms: now + 1, latest_ms });
    }
    const current = areaPausedUntil(ctx.tx.db, p.area_id, now); // 1
    if (current === p.until_ms) return { events: [], result: { changed: false } };
    const payload = DeliveryAreaPauseSetPayload.parse({ area_id: p.area_id, until_ms: p.until_ms });
    const event = draftOf(DeliveryAreaPauseSet, { stream_type: 'delivery', stream_id: `area:${p.area_id}`, payload, occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId });
    return { events: [event], result: { changed: true } };
  },
});

export function registerPauseCommand(app: FastifyInstance): void {
  commandRegistry(app).register(SetDeliveryAreaPause);
}
