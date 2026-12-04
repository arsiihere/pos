import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { BillingTransport } from '../billing/api';
import { createLiveBus } from '../staff/shell/live';
import { deskToPay, setDeskToPay } from '../alerts/DeskStrip';
import { useDeskCount } from './DeskRoute';

// ⚠️ 05 v1.0.61 QA8-13 (R8-13, lead 2026-12-04 golden-day step): the counter's to-pay list is read on EVERY tab (the
// Cash desk tab's own open-bills read, `useDeskCount`), never only while the desk is on screen — on the inbox route the
// desk is not mounted, and a null list hid every Ready card there (paid or not).

const row = (o: Record<string, unknown>) => ({
  bill_id: null, seating_id: null, order_id: 'O1', identifier: 'Token 5', order_type: 'takeaway', state: 'open',
  total_default_minor: 30_000, paid_minor: 0, due_minor: 30_000, open_total_minor: 30_000, open_paid_minor: 0,
  check_printed_at: null, opened_at: 50, open_minutes: 1, flagged: false, partly_paid: false, has_open_request: false,
  phone_last4: null, asked_at: null, block_reasons: [], ...o,
});

function transport(bills: unknown[]): BillingTransport {
  return {
    async query<T>(path: string) {
      return path.startsWith('/queries/open-bills')
        ? { ok: true as const, data: { bills, as_of_seq: 1 } as T }
        : { ok: false as const, error: { kind: 'api' as const, status: 404, code: 'NOT_FOUND', details: {} } };
    },
    async page<T>() {
      return { ok: true as const, data: { data: [] as unknown as T, next_cursor: null } };
    },
    async command<T>() {
      return { ok: true as const, data: {} as T };
    },
  };
}

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
  setDeskToPay(null);
});

function Probe(p: { t: BillingTransport; enabled: boolean }) {
  useDeskCount({ enabled: p.enabled, transport: p.t, live: createLiveBus(), nowMs: () => 0 });
  return null;
}

describe('[05 v1.0.61 QA8-13 R8-13] the to-pay list follows the Cash desk tab read, on every tab', () => {
  it('a cashier on any tab: the open bills (orders and seatings) are the to-pay list', async () => {
    m = mount();
    m.render(<Probe t={transport([row({}), row({ order_id: null, seating_id: 'S7', bill_id: 'B7', identifier: 'T7', order_type: 'dine_in' })])} enabled />);
    await flush(6);
    expect([...(deskToPay() ?? [])].sort()).toEqual(['O1', 'S7']);
  });

  it('no Cash desk tab (not a cashier): no list', async () => {
    setDeskToPay(['X']);
    m = mount();
    m.render(<Probe t={transport([row({})])} enabled={false} />);
    await flush(6);
    expect(deskToPay()).toBeNull();
  });
});
