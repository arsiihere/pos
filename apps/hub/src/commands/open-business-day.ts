import { DomainError, type Unit } from '@pos/domain';
import type { DayDraws } from '@pos/engine';
import { DayFormsTaken, draftOf, isStockTracked } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { formsForDay } from '../forms/settings.js';
import { branchConfig } from '../sync/branch-config-holder.js';
import { defineCommand } from './registry.js';
import { requireBranchScope } from './set-precooked-stock.js';
import { commandRegistry } from './route.js';

const Payload = z.object({}).strict();

// §6.18a, S33 (01c §6.20: BusinessDayOpened v2): opens a day only when none is open; while one is open it is a no-op.
export function registerOpenBusinessDay(app: FastifyInstance): void {
  commandRegistry(app).register(
    defineCommand({
      commandType: 'OpenBusinessDay',
      payloadSchema: Payload,
      // ⚠️ 02b v1.0.28 QR2-2 (owner 2026-11-28 QA-R2, BUG-9; 01a §6.18a): Start day on the staff app too, under the
      // permission of Close day (`close-business-day`, scope branch); the hub admin page keeps `manage-stock` at branch
      sessionKind: 'both',
      permission: 'manage-stock',
      devicePermission: 'close-business-day',
      handle(ctx) {
        if (ctx.actor.kind === 'admin') requireBranchScope(ctx);
        else if (ctx.permission !== null && 'scope' in ctx.permission && ctx.permission.scope !== 'branch') {
          throw new DomainError('PERMISSION_DENIED', { permission: 'close-business-day', reason: 'outside_scope', required_scope: 'branch' });
        }
        const day = ctx.state.business_day;
        if (day !== null && day.closed_at === null) {
          return {
            events: [],
            result: { business_date: day.business_date, opened_at: day.opened_at, changed: false, reason: 'already_open' },
          };
        }
        const now = ctx.clock.branchNow();
        const businessDate = localDate(now);
        // S44, 01c §6.20: frozen for the day are the stock_unit of every stock item and the sale_unit and
        // draws of every tracked item.
        const config = branchConfig();
        const stockUnits: Record<string, Unit> = {};
        for (const stockItem of config?.stock_items ?? []) stockUnits[stockItem.stock_item_id] = stockItem.stock_unit;
        const draws: Record<string, DayDraws> = {};
        for (const item of config?.items ?? []) {
          if (!isStockTracked(item)) continue;
          draws[item.item_id] = { sale_unit: item.sale_unit, stock_draws: item.stock_draws.map((draw) => ({ ...draw })) };
        }
        // Appended here so the result's opened_at is the event's recorded_at, the day's start.
        const [opened] = ctx.tx.append([
          {
            stream_type: 'hub',
            stream_id: ctx.branch.branchId,
            event_type: 'BusinessDayOpened',
            schema_version: 2,
            payload: { business_date: businessDate, stock_units: stockUnits, draws },
            occurred_at: now,
            actor_id: ctx.actor.staffId,
            device_id: ctx.actor.deviceId,
          },
        ]);
        // ⚠️ 17 v0.4 C-7, C-10: the day's own copy of the opening and closing forms; what cannot be read never stops a day
        const forms = formsForDay(config?.forms, opened!.event_id, app.log);
        return {
          events: forms === null ? [] : [draftOf(DayFormsTaken, { stream_type: 'audit', stream_id: opened!.event_id, payload: forms, occurred_at: now, actor_id: ctx.actor.staffId, device_id: ctx.actor.deviceId })],
          result: { business_date: businessDate, opened_at: opened!.recorded_at, changed: true, reason: 'opened' },
        };
      },
    }),
  );
}

// S33: a label only, the hub's local date at the open.
export function localDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
