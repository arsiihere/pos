import { DomainError, type Doc, type DocBlock } from '@pos/domain';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { deviceProfile } from '../auth/device-profile.js';
import { currentDirectory } from '../auth/guards.js';
import { commandRegistry } from '../commands/route.js';
import { defineCommand } from '../commands/registry.js';
import { loadHubConfig } from '../config/load.js';
import { writeHubConfigAtomic } from '../config/write.js';
import { hubTime } from '../lib/hub-time.js';
import { encodeDoc } from '../print/escpos.js';
import { lanTestPrint } from '../print/routes.js';
import type { PrintTimers } from '../print/transport/lan.js';
import type { HubDeps } from '../server.js';
import { formatKeyCode, keyCodeGroups, keyCodeLast4, normalizeKeyCode } from './key-code.js';

// 10 A23, A23a (HA5-21, HA16-13): the backup key card.
// - buildKeyCardDoc: pure renderer into 03c's receipt `Doc` — branch name, date, the key as Crockford base-32 groups
//   plus one check group (key-code.ts), and a QR of the same code. The check group is the last group printed, so "the
//   last 4 characters of the card" are the check group (the last-4 confirm).
// - POST /admin/commands/print-key-card { printer_id } (admin, `manage-devices`): an active LAN printer only; the card
//   goes straight over 03c's LAN transport, with the status read after it, as the test print (03c P-1: `lanTestPrint`,
//   which writes nothing). Not a 00 §3.7 command: nothing is written to `print_jobs`, `processed_commands` or any
//   table. Answer `{ printed: true, status }`; a send failure → 409 KEY_CARD_NOT_PRINTED. The key, its code and the
//   document bytes are never logged (§7.2): the log line carries printer_id, printed and status only.
// - POST /admin/commands/confirm-key-card (command `ConfirmKeyCard { last4 }`, admin, `manage-devices`): the last 4
//   characters (read as key-code.ts reads them) match the check group → `key_card_printed_at` = now, written through
//   A9a (the file read again first, only that field changes); no match → 409 KEY_CARD_MISMATCH. No event (§5 has none).

const GROUPS_PER_LINE = 4;

export function buildKeyCardDoc(o: { branch_name: string; date: string; key: Uint8Array; cols: 32 | 48 }): Doc {
  const groups = keyCodeGroups(o.key);
  const lines: DocBlock[] = [];
  for (let i = 0; i < groups.length; i += GROUPS_PER_LINE) {
    lines.push({ text: groups.slice(i, i + GROUPS_PER_LINE).join(' '), bold: true, h: 2 });
  }
  return {
    width_cols: o.cols,
    blocks: [
      { text: 'BACKUP KEY CARD', align: 'center', bold: true, w: 2, h: 2 },
      { text: o.branch_name, align: 'center', bold: true },
      { text: o.date, align: 'center' },
      { rule: true },
      { text: 'Needed to restore a backup of this hub.' },
      { text: 'Keep it away from the hub and the USB drive.' },
      { rule: true },
      ...lines,
      { feed: 1 },
      { qr: formatKeyCode(o.key) },
      { cut: true },
    ],
  };
}

export interface KeyCardOptions {
  timers?: PrintTimers;
}

interface PrinterRow {
  printer_id: string;
  connection: 'lan' | 'usb';
  address: string;
  paper_width_mm: number;
}

function requireManageDevices(app: FastifyInstance, request: FastifyRequest): void {
  const staffId = request.session?.staff_id ?? null;
  const view = currentDirectory(app).forSession({ staff_id: staffId, device_id: request.session?.device_id ?? null, kind: request.session?.kind }, deviceProfile);
  const resolution = staffId === null ? ({ grant: 'not_granted' } as const) : view.resolve(staffId, 'manage-devices');
  if (resolution.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'manage-devices', grant: resolution.grant });
}

function backupKey(deps: HubDeps): Buffer {
  const provisioned = deps.config.provisioned;
  if (provisioned === undefined) throw new DomainError('HUB_NOT_PROVISIONED');
  const key = deps.config.backup_encryption_key;
  if (key === undefined) throw new DomainError('INTERNAL_ERROR');
  return Buffer.from(key, 'base64');
}

const PrintBody = z.object({ printer_id: z.string().min(1) });
const ConfirmPayload = z.object({ last4: z.string().min(1).max(16) });

export function registerKeyCard(app: FastifyInstance, deps: HubDeps, o: KeyCardOptions = {}): void {
  app.post('/admin/commands/print-key-card', { config: { group: 'admin' } }, async (request) => {
    requireManageDevices(app, request);
    const body = PrintBody.safeParse(request.body ?? {});
    if (!body.success) throw new DomainError('VALIDATION_FAILED', { field: 'printer_id', issues: body.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    const p = deps.db
      .prepare('SELECT printer_id, connection, address, paper_width_mm FROM printers WHERE printer_id = ? AND archived_at IS NULL')
      .get(body.data.printer_id) as PrinterRow | undefined;
    if (p === undefined) throw new DomainError('PRINTER_NOT_FOUND', { printer_id: body.data.printer_id });
    if (p.connection !== 'lan') throw new DomainError('VALIDATION_FAILED', { field: 'printer_id', issues: [{ path: 'printer_id', message: 'not a LAN printer' }] });
    const key = backupKey(deps);
    const { now_ms, utc_offset_ms } = hubTime(deps.clock);
    const cols = p.paper_width_mm === 58 ? 32 : 48;
    const doc = buildKeyCardDoc({ branch_name: deps.config.provisioned!.branch_name, date: new Date(now_ms + utc_offset_ms).toISOString().slice(0, 10), key, cols });
    const result = await lanTestPrint(p.address, encodeDoc(doc, cols), { timers: o.timers });
    app.log.info({ printer_id: p.printer_id, printed: result.printed, status: result.status }, 'key_card.printed');
    if (!result.printed) throw new DomainError('KEY_CARD_NOT_PRINTED', { printer_id: p.printer_id, error: result.error, status: result.status });
    return { data: { printed: true, status: result.status } };
  });

  commandRegistry(app).register(
    defineCommand({
      commandType: 'ConfirmKeyCard',
      payloadSchema: ConfirmPayload,
      sessionKind: 'admin',
      permission: 'manage-devices',
      handle(ctx, payload) {
        if (normalizeKeyCode(payload.last4) !== keyCodeLast4(backupKey(deps))) throw new DomainError('KEY_CARD_MISMATCH');
        if (deps.configPath === undefined) throw new DomainError('INTERNAL_ERROR');
        const at = ctx.clock.branchNow();
        const fresh = loadHubConfig(deps.configPath);
        writeHubConfigAtomic(deps.configPath, { ...fresh, key_card_printed_at: at }, undefined, deps.host);
        deps.config.key_card_printed_at = at;
        return { events: [], result: { key_card_printed_at: at } };
      },
    }),
  );
}
