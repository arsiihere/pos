import { afterEach, describe, expect, it } from 'vitest';
import type { HubResult } from '../../../api/hub-admin';
import { setLanguage } from '../../../i18n';
import type { BillingTransport } from '../../billing/api';
import { withRequestFacts } from '../data/devices-live';
import type { PhoneRequest } from '../data/devices-types';

// ⚠️ 05 v1.0.46 DU-44 (DB-44 (3)) → ⚠️ 05 v1.0.65 QA10-3: a cash-difference card reads its reason and note by alert id
// through THE one request-facts read (`GET /queries/request-note`, variance folded in); a failed read leaves the card as the row has it.

const card = (over: Partial<PhoneRequest>): PhoneRequest => ({
  alert_id: 'V1',
  kind: 'shift_variance',
  raised_at: 0,
  title: '',
  bill: null,
  item: null,
  amount_minor: -55_000,
  total_minor: null,
  after_minor: null,
  percent_bp: null,
  reason: null,
  requester_name: 'Ali',
  requester_device: null,
  requester_today_minor: null,
  counted_minor: 1_245_000,
  expected_minor: 1_300_000,
  note: null,
  needs_pin: true,
  yes: 'approve',
  no: 'reject',
  ...over,
});

function transport(answers: Record<string, HubResult<unknown>>): { t: BillingTransport; paths: string[] } {
  const paths: string[] = [];
  const t = {
    async query<T>(path: string) {
      paths.push(path);
      return (answers[path] ?? { ok: false, error: { kind: 'network' } }) as HubResult<T>;
    },
    async page() {
      throw new Error('not read');
    },
    async command() {
      throw new Error('not sent');
    },
  } as unknown as BillingTransport;
  return { t, paths };
}

afterEach(() => setLanguage('en'));

describe('[05 v1.0.46 DU-44, DB-44] the cash-difference card’s reason and note', () => {
  it('reads only the shift_variance cards; the reason is its label, the note as typed', async () => {
    const { t, paths } = transport({
      '/queries/request-note?alert_id=V1': { ok: true, data: { alert_id: 'V1', kind: 'shift_variance', reason_code: 'change', note: 'gave 1000 for 500' } },
    });
    const out = await withRequestFacts(t, [card({}), card({ alert_id: 'D1', kind: 'discount' })]);
    expect(paths).toEqual(['/queries/request-note?alert_id=V1', '/queries/request-note?alert_id=D1']);
    expect(out[0]).toMatchObject({ alert_id: 'V1', reason: 'Wrong change given', note: 'gave 1000 for 500' });
    expect(out[1]).toMatchObject({ alert_id: 'D1', reason: null, note: null });
  });

  it('not explained yet (nulls) or a failed read: the card stays as the row has it', async () => {
    const { t } = transport({ '/queries/request-note?alert_id=V1': { ok: true, data: { alert_id: 'V1', kind: 'shift_variance', reason_code: null, note: null } } });
    expect((await withRequestFacts(t, [card({})]))[0]).toMatchObject({ reason: null, note: null });
    const { t: t2 } = transport({});
    expect((await withRequestFacts(t2, [card({})]))[0]).toMatchObject({ reason: null, note: null });
  });

  it('Urdu: the reason label is the Urdu one', async () => {
    setLanguage('ur');
    const { t } = transport({ '/queries/request-note?alert_id=V1': { ok: true, data: { alert_id: 'V1', kind: 'shift_variance', reason_code: 'unknown', note: null } } });
    expect((await withRequestFacts(t, [card({})]))[0]!.reason).toBe('معلوم نہیں');
  });
});

describe('[05 v1.0.56 L3 R5-45] every manager card reads the cashier\'s reason and note', () => {
  it('QA T4+T5: a payment removal ("Other" + note) → the card says "Other" and the note; a kind with none is not read', async () => {
    const { t, paths } = transport({
      '/queries/request-note?alert_id=R1': { ok: true, data: { alert_id: 'R1', kind: 'remove_payment', reason_code: 'other', note: 'customer paid by card instead' } },
      '/queries/request-note?alert_id=R2': { ok: true, data: { alert_id: 'R2', kind: 'remove_payment', reason_code: 'wrong_amount', note: null } },
    });
    const out = await withRequestFacts(t, [card({ alert_id: 'R1', kind: 'remove_payment' }), card({ alert_id: 'R2', kind: 'remove_payment' }), card({ alert_id: 'K1', kind: 'running_late' })]);
    expect(paths).toEqual(['/queries/request-note?alert_id=R1', '/queries/request-note?alert_id=R2']);
    expect(out[0]).toMatchObject({ reason: 'Other', note: 'customer paid by card instead' });
    expect(out[1]).toMatchObject({ reason: 'Wrong amount', note: null });
    expect(out[2]).toMatchObject({ alert_id: 'K1', note: null });
  });

  // ⚠️ 12 v1.7 D-1 (a), H4-m15 (12r QA R-86): a rider's short: its note comes with the requests to answer (`note_now`), answerers only
  it("[12r QA R-86] a rider's short: the cashier's note is on the card, its reason stays the row's; without a note, or not an answerer, none", async () => {
    const { t, paths } = transport({ '/queries/requests-to-answer': { ok: true, data: { requests: [{ alert_id: 'S1', kind: 'rider_short', note_now: 'JazzCash of D35 not in the account' }, { alert_id: 'S2', kind: 'rider_short' }] } } });
    const out = await withRequestFacts(t, [card({ alert_id: 'S1', kind: 'rider_short', reason: 'Other' }), card({ alert_id: 'S2', kind: 'rider_short', reason: 'Lost' })]);
    expect(paths.every((p) => p === '/queries/requests-to-answer')).toBe(true);
    expect(out).toMatchObject([{ reason: 'Other', note: 'JazzCash of D35 not in the account' }, { reason: 'Lost', note: null }]);
  });

  it('a failed read leaves the card as the row has it', async () => {
    const { t } = transport({});
    expect((await withRequestFacts(t, [card({ alert_id: 'R1', kind: 'remove_payment', reason: 'Wrong amount' })]))[0]).toMatchObject({ reason: 'Wrong amount', note: null });
  });
});

// ⚠️ 05 v1.0.61 QA8-16 (R8-16): a return's card names the money it reverses ("Paid by Card · HBL"), by the full-name rule
describe('[05 v1.0.61 QA8-16 R8-16] a return card says what the bill was paid by', () => {
  it('request-note `paid_by` → "Card · HBL" (never just "Card"); a cash + card bill names both', async () => {
    const { t } = transport({
      '/queries/request-note?alert_id=RT1': { ok: true, data: { alert_id: 'RT1', kind: 'return_items', reason_code: 'cold', note: null, paid_by: [{ mode_id: 'card_hbl', mode_name: 'HBL', mode_kind: 'card', wallet: null }] } },
      '/queries/request-note?alert_id=RT2': {
        ok: true,
        data: { alert_id: 'RT2', kind: 'return_items', reason_code: 'cold', note: null, paid_by: [{ mode_id: 'cash', mode_name: 'Cash', mode_kind: 'cash', wallet: null }, { mode_id: 'card_hbl', mode_name: 'HBL', mode_kind: 'card', wallet: null }] },
      },
    });
    const out = await withRequestFacts(t, [card({ alert_id: 'RT1', kind: 'return_items' }), card({ alert_id: 'RT2', kind: 'return_items' })]);
    expect(out[0]!.paid_by).toBe('Card · HBL');
    expect(out[1]!.paid_by).toBe('Cash + Card · HBL');
  });
});

// ⚠️ 05 v1.0.65 QA10-4 (R10-4): a reopen of a card bill names the card, by the same read and the same words as a return
describe('[05 v1.0.65 QA10-4 R10-4] a reopen card says what the bill was paid by', () => {
  it('request-note `paid_by` on reopen_bill → "Card · HBL"', async () => {
    const { t } = transport({
      '/queries/request-note?alert_id=RO1': { ok: true, data: { alert_id: 'RO1', kind: 'reopen_bill', reason_code: 'wrong_items', note: null, paid_by: [{ mode_id: 'card_hbl', mode_name: 'HBL', mode_kind: 'card', wallet: null }] } },
    });
    const out = await withRequestFacts(t, [card({ alert_id: 'RO1', kind: 'reopen_bill' })]);
    expect(out[0]!.paid_by).toBe('Card · HBL');
  });
});
