import { createAnswerSender, type HubLink } from '../../alerts/answer';
import type { HubResult } from '../../../api/hub-admin';
import type { ToVerifyRow } from '../../billing/contracts';
import type { PhoneAnswering, PhoneRequest, PhoneVerifyApi } from '../data/devices-types';

// TEST ONLY (05 v1.0.43 DU-25): the approver's phone on the frames' data (gen/frames_mgr.py `phone_card`, `phone_var`,
// gen/frames_more.py `phone_verify`; 2:04 PM PKT) for the screen tests — Sana asks a 10 % discount on Table 7, Ali's
// shift closed Rs 550 short, three wallet payments wait in To verify. Answers go through the real 01d AnswerRequest
// sender (alerts/answer.ts) over a fake hub reply — the PIN `1234` answers, any other is `PIN_INVALID`, `0000` locks
// out. Imported only by *.test.ts(x); no app file imports from desk/testing/.

const pkt = (h: number, m: number) => Date.UTC(2026, 10, 28, h - 5, m);

/** the frames' two requests (some lines carry values no hub row gives today — the screen draws them when present) */
export const FAKE_PHONE_REQUESTS: PhoneRequest[] = [
  {
    alert_id: 'alert-discount-t7',
    kind: 'discount',
    raised_at: pkt(14, 7),
    title: 'Discount request',
    bill: { order_type: 'dine_in', identifier: 'T7', place_name: null },
    item: null,
    amount_minor: 57_100,
    total_minor: 662_400,
    after_minor: 596_100,
    percent_bp: 1_000,
    reason: 'Regular customer',
    requester_name: 'Sana',
    requester_device: 'Counter 1 kiosk',
    requester_today_minor: 2_400,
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
    item: null,
    amount_minor: -55_000,
    total_minor: null,
    after_minor: null,
    percent_bp: null,
    reason: 'Wrong change given',
    requester_name: 'Ali',
    requester_device: 'Counter 1 kiosk',
    requester_today_minor: null,
    counted_minor: 5_123_000,
    expected_minor: 5_178_000,
    note: 'Gave 1000 instead of 500 at T6, I think',
    needs_pin: true,
    yes: 'approve',
    no: 'reject',
  },
];

export interface PhoneFake extends PhoneAnswering {
  requests(): readonly PhoneRequest[];
  subscribe(cb: () => void): () => void;
  /** the inbox count on the tray button (frame: 3) */
  inboxCount(): number;
  setUp(up: boolean): void;
  answers(): Array<{ alert_id: string; decision: string; pin: boolean; decision_values?: { book_as_owed?: boolean } }>;
}

export function createPhoneFake(o: { now?: number; requests?: PhoneRequest[] } = {}): PhoneFake {
  let rows = [...(o.requests ?? FAKE_PHONE_REQUESTS)];
  let up = true;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const cb of [...listeners]) cb();
  };
  const answers: Array<{ alert_id: string; decision: string; pin: boolean; decision_values?: { book_as_owed?: boolean } }> = [];
  const link: HubLink = {
    isUp: () => up,
    subscribe(cb) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
  };
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetch = async (_url: string, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as { payload: { alert_id: string; decision: string; method: string; pin?: string; decision_values?: { book_as_owed?: boolean } } };
    const p = body.payload;
    if (!rows.some((r) => r.alert_id === p.alert_id)) return reply(404, { error: { code: 'ALERT_NOT_FOUND', details: {} } });
    if (p.method === 'pin' && p.pin === '0000') return reply(423, { error: { code: 'PIN_LOCKED_OUT', details: {} } });
    if (p.method === 'pin' && p.pin !== '1234') return reply(401, { error: { code: 'PIN_INVALID', details: {} } });
    answers.push({ alert_id: p.alert_id, decision: p.decision, pin: p.method === 'pin', ...(p.decision_values === undefined ? {} : { decision_values: p.decision_values }) });
    rows = rows.filter((r) => r.alert_id !== p.alert_id);
    queueMicrotask(changed);
    return reply(200, { data: { result: { alert_id: p.alert_id, decision: p.decision, answered_at: o.now ?? pkt(14, 9) } } });
  };
  const sender = createAnswerSender({
    link,
    context: () => ({ deviceToken: 'fake', sessionToken: 'fake', tenantId: 'tenant-a', branchId: 'branch-1', deviceId: 'device-imran-phone', staffId: 'staff-imran' }),
    fetch,
    newCommandId: () => '01JFAKE00000000000000000000',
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

const VER: ToVerifyRow[] = (
  [
    ['P-1', 'T7', 'easypaisa', 'Easypaisa', 'TID 7041 3392 18', 599_600, 'Sana', 14, 6, 'unverified'],
    ['P-2', '#55', 'jazzcash', 'JazzCash', '0094 1173 22', 127_000, 'Sana', 13, 58, 'unverified'],
    ['P-3', 'T12', 'bank_raast', 'Raast', 'RAAST 88214 5521', 115_400, 'Sana', 13, 41, 'unverified'],
    ['P-6', 'LEA 220', 'jazzcash', 'JazzCash', '0093 8812 07', 154_000, 'Ali', 12, 10, 'flagged'],
  ] as const
).map(([id, bill, wallet, name, ref, amt, who, h, m, state]) => ({
  payment_id: id,
  bill_id: `B-${bill}`,
  identifier: bill,
  mode_id: `qr_${wallet}`,
  mode_name: name,
  wallet,
  amount_minor: amt,
  reference: ref,
  taken_by_name: who,
  recorded_at: pkt(h, m),
  state,
  by_name: state === 'unverified' ? null : 'Imran',
  at: state === 'unverified' ? null : pkt(13, 30),
}));

export interface VerifyFake extends PhoneVerifyApi {
  calls: Array<{ kind: 'VerifyPayment'; payload: unknown }>;
}

/** desk-build's `toVerify` / `verifyPayment` (billing/api.ts) over the frames' rows, oldest first as the hub lists them; `failing` answers 500 */
export function createVerifyFake(o: { failing?: () => boolean } = {}): VerifyFake {
  const rows = VER.map((r) => ({ ...r }));
  const calls: VerifyFake['calls'] = [];
  const fail = (status: number, code: string, details: Record<string, unknown> = {}): HubResult<never> => ({ ok: false, error: { kind: 'api', status, code, details } });
  return {
    calls,
    async toVerify(q = {}) {
      if (o.failing?.() === true) return fail(500, 'INTERNAL');
      const state = q.state ?? 'unverified';
      const payments = state === 'all' ? rows : rows.filter((r) => r.state === state);
      // the hub's order: oldest first
      return { ok: true, data: { data: { payments: payments.map((r) => ({ ...r })).sort((a, b) => a.recorded_at - b.recorded_at) }, next_cursor: null } };
    },
    async verifyPayment(p) {
      calls.push({ kind: 'VerifyPayment', payload: p });
      const row = rows.find((r) => r.payment_id === p.payment_id);
      if (row === undefined) return fail(409, 'PAYMENT_NOT_VERIFIABLE', { reason: 'removed' });
      // ⚠️ 05 v1.0.50 S5: not_received needs its reason; the hub marks the payment (it leaves the waiting list)
      if (p.outcome === 'not_received' && !('reason_code' in p)) return fail(400, 'VALIDATION_FAILED', { field: 'reason_code' });
      const changed = row.state !== p.outcome;
      row.state = p.outcome;
      row.by_name = 'Imran';
      row.at = pkt(14, 4);
      return { ok: true, data: { payment_id: p.payment_id, outcome: p.outcome, changed } };
    },
  };
}
