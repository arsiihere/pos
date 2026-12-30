import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { HubConfig } from '../config/schema.js';
import { qrPath } from '../lib/qr.js';
import { defineQuery, queryRegistry } from '../queries/registry.js';

// 02q R12-3, §6.4: what the cards page prints: per table the address in its QR, and the guest Wi-Fi's. Admin with
// manage-devices only: a code opens a table's visit. `door: null` = the installer has not set the guest door up.

/** The Wi-Fi QR both phone systems read; `\ ; , : "` are escaped. */
export function wifiText(wifi: { ssid: string; password: string | null }): string {
  const esc = (s: string) => s.replace(/([\\;,:"])/g, '\\$1');
  return wifi.password === null ? `WIFI:T:nopass;S:${esc(wifi.ssid)};;` : `WIFI:T:WPA;S:${esc(wifi.ssid)};P:${esc(wifi.password)};;`;
}

export function registerTableCardsQuery(app: FastifyInstance, guest: HubConfig['guest']): void {
  queryRegistry(app).register(
    defineQuery({
      resource: 'table-cards',
      sessionKind: 'admin',
      session: 'none',
      countsAsActivity: false,
      querySchema: z.object({}),
      handle(ctx) {
        const staffId = ctx.session?.staff_id;
        const grant = staffId == null ? 'not_granted' : ctx.directory.resolve(staffId, 'manage-devices').grant;
        if (grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'manage-devices', grant });
        const codes = new Map((ctx.db.prepare('SELECT table_id, code FROM table_qr_codes').all() as Array<{ table_id: string; code: string }>).map((r) => [r.table_id, r.code]));
        const host = guest === undefined ? null : guest.port === 80 ? guest.address : `${guest.address}:${guest.port}`;
        const bySort = <T extends { sort_order: number }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => a.sort_order - b.sort_order);
        const card = (code: string | undefined) => {
          if (code === undefined || host === null) return null;
          const url = `http://${host}/q/${code}`;
          return { url, qr: qrPath(url) };
        };
        return {
          data: {
            door: guest === undefined ? null : { enabled: guest.enabled },
            wifi: guest?.wifi === undefined ? null : { ...guest.wifi, qr: qrPath(wifiText(guest.wifi)) },
            floors: bySort(ctx.branchConfig?.floors ?? []).map((f) => ({ floor_id: f.floor_id, name: f.name, tables: bySort(f.tables).map((t) => ({ table_id: t.table_id, name: t.name, card: card(codes.get(t.table_id)) })) })),
          },
        };
      },
    }),
  );
}
