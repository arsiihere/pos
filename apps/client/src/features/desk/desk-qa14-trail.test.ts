import { describe, expect, it, vi } from 'vitest';
import type { HubResult } from '../../api/hub-admin';
import type { AuditEntryView, AuditPage, AuditQuery } from '../audit/api';
import type { BillingTransport } from '../billing/api';
import { liveManager, trailRow, type TrailSource } from './data/manager-live';

// ⚠️ 05 v1.0.72 (lead Q2, DESK's two mapping-only lines in data/manager-live.ts):
// - QA14-12: a held round removed at pay is a Money-trail row (audit `held_removed`: who, the amount taken off);
// - QA14-10: the Day-2 Money trail starts at the PREVIOUS day's close (`prev_closed_at`; ⚠️ 05 v1.0.81 QA21-6: of the business day read), so a Not received
//   marked between days ("After close · reason · note") is on Day 2's trail — and the home badge, the same read, counts it.

const ok = <T>(data: T): HubResult<T> => ({ ok: true, data });
const PKT = 5 * 3_600_000;
const NOW = Date.UTC(2026, 11, 9, 4, 0); // Day 2, 9:00 AM PKT
const entry = (over: Partial<AuditEntryView>): AuditEntryView => ({
  seq: 1,
  event_id: 'E1',
  recorded_at: NOW - 60_000,
  action: 'held_removed',
  actor_staff_id: 'S-SANA',
  approver_staff_id: null,
  method: 'pin',
  device_id: 'D-KIOSK',
  subject_type: 'bill',
  subject_id: 'B-T8',
  order_id: null,
  table_code: 'T8',
  table_id: 'TB-8',
  reason: null,
  outcome: null,
  amount_minor: 4_000,
  detail_json: '{"order_id":"O-NAAN","lines":[{"order_item_id":"NAAN_4","units":1}]}',
  actor_name: 'Sana',
  approver_name: null,
  table_name: 'T8',
  ...over,
});
function source(pages: AuditPage[]) {
  const log = vi.fn<(q: AuditQuery, cursor: string | null, limit?: number) => Promise<HubResult<AuditPage>>>(async () => ok(pages.shift() ?? { entries: [], next_cursor: null }));
  const trail: TrailSource = { log, allowed: () => true, now: () => NOW, utcOffsetMs: () => PKT };
  return { trail, log };
}
// ⚠️ 05 v1.0.81 QA21-6: the trail's window is the business day's (`/queries/business-day`), no longer the X's — the
// same facts (opened, the previous close) scripted there
function transport(x: { day_opened_at: number; prev_closed_at?: number | null }): BillingTransport {
  const day = { business_date: '2026-12-09', opened_at: x.day_opened_at, closed_at: null, prev_closed_at: x.prev_closed_at ?? null, z_no: null };
  const query = vi.fn(async (path: string) => (path.startsWith('/queries/business-day') ? ok({ day }) : { ok: false, error: { kind: 'api', status: 404, code: 'NOT_SCRIPTED', details: {} } }));
  return { query, page: query, command: vi.fn() } as unknown as BillingTransport;
}
const modes = () => [{ name: 'Cash', kind: 'cash' }];

describe('[05 v1.0.72 QA14-12] Remove from bill at pay is a Money-trail row', () => {
  it('audit `held_removed` → a void-kind row: "Held items removed at pay", who, the bill, the amount taken off', () => {
    expect(trailRow(entry({}))).toEqual({
      id: 'E1',
      at: NOW - 60_000,
      kind: 'void',
      bill_id: 'B-T8',
      bill: 'T8',
      amount_minor: 4_000,
      reason: 'Held items removed at pay',
      asked: { name: 'Sana', device: null },
      approved: null,
    });
  });

  it('the trail asks the audit log for `held_removed`', async () => {
    const { trail, log } = source([{ entries: [], next_cursor: null }]);
    await liveManager({ transport: transport({ day_opened_at: NOW - 3_600_000 }), modes, trail }).moneyTrail();
    expect(log.mock.calls[0]![0].actions).toContain('held_removed');
  });
});

describe('[05 v1.0.72 QA14-10] the Day-2 Money trail starts at the previous day\'s close', () => {
  it('the X\'s prev_closed_at is the window\'s start (an after-close mark between days is on Day 2); none → the day\'s opening (QA9-11)', async () => {
    const opened = NOW - 3_600_000;
    const closed = NOW - 8 * 3_600_000;
    const a = source([{ entries: [], next_cursor: null }]);
    await liveManager({ transport: transport({ day_opened_at: opened, prev_closed_at: closed }), modes, trail: a.trail }).moneyTrail();
    expect(a.log.mock.calls.map((c) => c[0].from)).toEqual([closed]);
    const b = source([{ entries: [], next_cursor: null }]);
    await liveManager({ transport: transport({ day_opened_at: opened, prev_closed_at: null }), modes, trail: b.trail }).moneyTrail();
    expect(b.log.mock.calls.map((c) => c[0].from)).toEqual([opened]);
  });

  it('the between-days mark reads "After close · Not in the account · <note>" on Day 2\'s trail', async () => {
    const mark = entry({ event_id: 'N1', action: 'payment_not_received', reason: 'not_in_account', after_close: true, note_text: 'not in the Easypaisa app at 06:10', amount_minor: 210_000, recorded_at: NOW - 3 * 3_600_000 } as Partial<AuditEntryView>);
    const { trail } = source([{ entries: [mark], next_cursor: null }]);
    const r = await liveManager({ transport: transport({ day_opened_at: NOW - 3_600_000, prev_closed_at: NOW - 8 * 3_600_000 }), modes, trail }).moneyTrail();
    expect(r.ok && r.data.map((x) => [x.kind, x.reason])).toEqual([['not_received', 'After close · Not in the account · not in the Easypaisa app at 06:10']]);
  });
});
