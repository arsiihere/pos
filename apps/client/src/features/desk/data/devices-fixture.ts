import { createAnswerSender, type HubLink } from '../../alerts/answer';
import type { PhoneAnswering, PhoneRequest } from './devices-types';

// PHASE 1 ONLY (05 v1.0.42 DU-25, lane U4): the approver's phone on the frames' data (gen/frames_mgr.py `phone_card`,
// `phone_var`; 2:04 PM PKT): Sana asks a 10 % discount on Table 7, Ali's shift closed Rs 550 short. Answers go through
// today's 01d AnswerRequest sender (alerts/answer.ts) over a fake hub reply — the PIN `1234` answers, any other is
// `PIN_INVALID`, `0000` locks out — so the screen runs the real PIN path. PHASE 2 deletes this file.

const pkt = (h: number, m: number) => Date.UTC(2026, 10, 28, h - 5, m);

/** FIXTURE DB-7 (01d v1.3.13 DN-4) / G-4: the frames' two requests */
export const FIXTURE_PHONE_REQUESTS: PhoneRequest[] = [
  {
    alert_id: 'alert-discount-t7',
    kind: 'discount',
    raised_at: pkt(14, 7),
    title: 'Discount request',
    bill: { order_type: 'dine_in', identifier: 'T7', place_name: null },
    amount_minor: 57_100,
    total_minor: 662_400, // FIXTURE DB-7 details.total
    after_minor: 596_100, // FIXTURE (no DB row: the total after the discount at the current class)
    percent_bp: 1_000, // FIXTURE DB-7 details.percent_bp
    reason: 'Regular customer',
    requester_name: 'Sana',
    requester_device: 'Counter 1 kiosk', // FIXTURE G-4
    requester_today_minor: 2_400, // FIXTURE G-4
    counted_minor: null,
    expected_minor: null,
    note: null,
    needs_pin: true,
    yes: 'approve',
    no: 'reject',
  },
  {
    alert_id: 'alert-variance-ali',
    kind: 'shift_variance',
    raised_at: pkt(14, 8),
    title: 'Cash difference',
    bill: null,
    amount_minor: -55_000,
    total_minor: null,
    after_minor: null,
    percent_bp: null,
    reason: 'Wrong change given',
    requester_name: 'Ali',
    requester_device: 'Counter 1 kiosk', // FIXTURE G-4
    requester_today_minor: null,
    counted_minor: 5_123_000, // FIXTURE G-4 (the shift view after the count)
    expected_minor: 5_178_000, // FIXTURE G-4
    note: 'Gave 1000 instead of 500 at T6, I think',
    needs_pin: true,
    yes: 'approve',
    no: 'reject',
  },
];

export interface PhoneFixture extends PhoneAnswering {
  requests(): readonly PhoneRequest[];
  subscribe(cb: () => void): () => void;
  /** the inbox count on the tray button (frame: 3) */
  inboxCount(): number;
  setUp(up: boolean): void;
  answers(): Array<{ alert_id: string; decision: string; pin: boolean }>;
}

export function createPhoneFixture(o: { now?: number; requests?: PhoneRequest[] } = {}): PhoneFixture {
  let rows = [...(o.requests ?? FIXTURE_PHONE_REQUESTS)];
  let up = true;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const cb of [...listeners]) cb();
  };
  const answers: Array<{ alert_id: string; decision: string; pin: boolean }> = [];
  const link: HubLink = {
    isUp: () => up,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetch = async (_url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as { payload: { alert_id: string; decision: string; method: string; pin?: string } };
    const p = body.payload;
    if (!rows.some((r) => r.alert_id === p.alert_id)) return reply(404, { error: { code: 'ALERT_NOT_FOUND', details: {} } });
    if (p.method === 'pin' && p.pin === '0000') return reply(423, { error: { code: 'PIN_LOCKED_OUT', details: {} } });
    if (p.method === 'pin' && p.pin !== '1234') return reply(401, { error: { code: 'PIN_INVALID', details: {} } });
    answers.push({ alert_id: p.alert_id, decision: p.decision, pin: p.method === 'pin' });
    rows = rows.filter((r) => r.alert_id !== p.alert_id);
    queueMicrotask(changed);
    return reply(200, { data: { result: { alert_id: p.alert_id, decision: p.decision, answered_at: o.now ?? pkt(14, 9) } } });
  };
  const sender = createAnswerSender({
    link,
    context: () => ({ deviceToken: 'fixture', sessionToken: 'fixture', tenantId: 'tenant-a', branchId: 'branch-1', deviceId: 'device-imran-phone', staffId: 'staff-imran' }),
    fetch,
    newCommandId: () => '01JFIXTURE0000000000000000',
    now: () => o.now ?? pkt(14, 9),
  });
  return {
    sender,
    link,
    requests: () => rows,
    subscribe: link.subscribe,
    inboxCount: () => 3,
    setUp(next) {
      up = next;
      changed();
    },
    answers: () => answers,
  };
}
