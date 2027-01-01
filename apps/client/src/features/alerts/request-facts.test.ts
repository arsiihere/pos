import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../i18n';
import type { HubError, HubResult } from '../../api/hub-admin';
import { billingApi, type BillingTransport } from '../billing/api';
import type { RequestNote } from '../billing/contracts';
import { createRequestFactsStore, factsLine, factsOf } from './request-facts';

// ⚠️ 05 v1.0.65 QA10-3 / QA10-4 (R10-3, R10-4): THE request facts line — the phone, the inbox, the answer sheet and
// Manager home all print this text (the Money trail's own difference words)
afterEach(() => setLanguage('en'));

describe('[05 v1.0.65 QA10-3] a cash difference: Extra / Short + amount + reason + note', () => {
  it('Extra Rs 62 · Don’t know · Recounted', () => {
    const f = factsOf('shift_variance', { alert_id: 'V', kind: 'shift_variance', reason_code: 'unknown', note: 'Recounted' });
    expect(factsLine('shift_variance', 6_200, f)).toBe('Extra Rs 62 · Don’t know · Recounted');
  });
  it('Short Rs 33 (never "−Rs 33"), before the facts are read', () => {
    expect(factsLine('shift_variance', -3_300, null)).toBe('Short Rs 33');
  });
});

describe('[05 v1.0.65 QA10-4] a return / a reopen names the payment method', () => {
  it('Paid by Card · HBL', () => {
    const f = factsOf('reopen_bill', { alert_id: 'R', kind: 'reopen_bill', reason_code: null, note: null, paid_by: [{ mode_id: 'card_hbl', mode_name: 'HBL', mode_kind: 'card', wallet: null }] });
    expect(factsLine('reopen_bill', 120_000, f)).toBe('Paid by Card · HBL');
  });
});

// ⚠️ 12 v1.8 §8 H4-m15 (12r QA R-88): a read without an answer is not "no note": it is asked again while the card is open
describe('[12r QA R-88] the note of a request whose first read got no answer', () => {
  afterEach(() => vi.useRealTimers());
  const note: HubResult<RequestNote> = { ok: true, data: { alert_id: 'S', kind: 'rider_short', reason_code: null, note: 'Bike puncture' } };
  const failed = (error: HubError): HubResult<RequestNote> => ({ ok: false, error });

  it.each<[string, () => Promise<HubResult<RequestNote>>]>([
    ['the page let it go', () => Promise.resolve(failed({ kind: 'network', aborted: true }))],
    ['the hub had a fault', () => Promise.resolve(failed({ kind: 'api', status: 503, code: 'X', details: {} }))],
    ['it threw', () => Promise.reject(new Error('gone'))],
  ])('%s: read again, then kept', async (_what, first) => {
    vi.useFakeTimers();
    const read = vi.fn((): Promise<HubResult<RequestNote>> => Promise.resolve(note)).mockImplementationOnce(first);
    const store = createRequestFactsStore(read);
    store.watch('S', 'rider_short');
    await vi.advanceTimersByTimeAsync(0);
    expect(store.get('S')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(store.get('S')?.note).toBe('Bike puncture');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('nobody looks any more: not asked again; a refusal is an answer: asked once', async () => {
    vi.useFakeTimers();
    const lost = vi.fn(() => Promise.resolve(failed({ kind: 'network' })));
    const a = createRequestFactsStore(lost);
    const [one, two] = [a.watch('S', 'rider_short'), a.watch('S', 'rider_short')];
    await vi.advanceTimersByTimeAsync(0);
    one();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lost).toHaveBeenCalledTimes(2); // the second card still looks
    two();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lost).toHaveBeenCalledTimes(2);
    const no = vi.fn(() => Promise.resolve(failed({ kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: {} })));
    createRequestFactsStore(no).watch('S', 'discount');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(no).toHaveBeenCalledTimes(1);
  });

  it("a rider's short that is not in the requests to answer yet is no answer; one that is there without a note is", async () => {
    const query = (requests: unknown[]) => billingApi({ query: () => Promise.resolve({ ok: true, data: { requests } }) } as unknown as BillingTransport).requestNote('S', 'rider_short');
    expect((await query([])).ok).toBe(false);
    expect(await query([{ alert_id: 'S' }])).toMatchObject({ ok: true, data: { note: null } });
  });
});
