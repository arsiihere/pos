import { afterEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../../test/dom';
import { requestClosed } from '../../../../alerts/request-closes';
import { createLiveBus } from '../../../shell/live';
import type { CartDelivery } from '../shared/intake-model';
import { useCashPermit } from './use-intake';

// 12 v1.5 §8 "permit answer at once" (owner 2026-12-20): the permit wait reads my-requests on the 01d `alert_closed`
// frame of its own pending request (01d §6.2 step (10) sends it to the requester), not only on the 15 s poll.

const AL1 = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
const row = (state: string, waiting_for: string[] = []) => ({ alert_id: AL1, kind: 'blacklisted_cod', state, close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: null, point_code: null, requester_name: null, device_name: null, kind_label_key: 'k' }, waiting_for });
const PENDING: CartDelivery = { pay_plan: 'prepaid', permit: { alert_id: AL1, state: 'pending', waiting_for: ['Bilal'] } } as unknown as CartDelivery;

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

function harness() {
  const reads: number[] = [];
  let rows: unknown[] = [row('pending', ['Bilal'])];
  const changes: CartDelivery[] = [];
  const shell = {
    api: {
      query: async () => {
        reads.push(Date.now());
        return { ok: true, data: { requests: rows } };
      },
      command: async () => ({ ok: true, data: {} }),
    },
    live: createLiveBus(),
    toasts: { show: () => {} },
    online: true,
  };
  function Probe() {
    useCashPermit(shell as never, PENDING, 'C1', (next) => changes.push(next));
    return null;
  }
  m = mount();
  m.render(<Probe />);
  return { reads, changes, approve: () => (rows = [row('approved')]) };
}

describe('[12 v1.5 §8, 01d §6.2 (10)] the permit wait hears its own request close', () => {
  it('reads my-requests at once on its own alert_closed, not on another request’s', async () => {
    const h = harness();
    await flush();
    expect(h.reads).toHaveLength(1);
    requestClosed('OTHER');
    await flush();
    expect(h.reads).toHaveLength(1);
    h.approve();
    requestClosed(AL1);
    await flush();
    expect(h.reads).toHaveLength(2);
    expect(h.changes.at(-1)).toMatchObject({ pay_plan: 'cod', permit: { alert_id: AL1, state: 'approved' } });
  });
});

describe('[12 v1.6 #7, owner 12-Q51] the ask tells the manager what it is about', () => {
  function asker(about: { order_id?: string; amount?: number }) {
    const sent: Array<Record<string, unknown>> = [];
    const shell = {
      api: {
        query: async () => ({ ok: true, data: { requests: [] } }),
        command: async (_type: string, payload: Record<string, unknown>) => {
          sent.push(payload);
          return { ok: true, data: { needed: false } };
        },
      },
      live: createLiveBus(),
      toasts: { show: () => {} },
      online: true,
    };
    let ask: (() => Promise<void>) | undefined;
    function Probe() {
      ask = useCashPermit(shell as never, { pay_plan: 'cod' } as unknown as CartDelivery, 'C1', () => {}, () => about).ask;
      return null;
    }
    m = mount();
    m.render(<Probe />);
    return { sent, ask: () => ask!() };
  }

  it('a new order sends the cart total as amount; a placed delivery sends its order_id', async () => {
    const a = asker({ amount: 97_000 });
    await a.ask();
    expect(a.sent).toEqual([{ customer_id: 'C1', amount: 97_000 }]);
    m?.unmount();
    m = null;
    const b = asker({ order_id: 'O12' });
    await b.ask();
    expect(b.sent).toEqual([{ customer_id: 'C1', order_id: 'O12' }]);
  });
});

// ⚠️ 12 v1.6 (QA, owner 2026-12-21 09:31, R3-22 (2) no silent failures): Take back (01d WithdrawRequest) that the hub
// refused or did not answer says so — the ask stays pending, never a silent no-op
describe('[12 v1.6 R3-22 (2)] Take back that failed says so', () => {
  it('a refused or unanswered WithdrawRequest shows "Could not take the request back"; the permit stays', async () => {
    for (const answer of [{ ok: false, error: { kind: 'network' } }, { ok: false, error: { kind: 'api', status: 409, code: 'ALERT_ALREADY_CLOSED', details: {} } }]) {
      const toasts: Array<{ text: string; tone?: string }> = [];
      const changes: CartDelivery[] = [];
      const shell = {
        api: { query: async () => ({ ok: true, data: { requests: [row('pending', ['Bilal'])] } }), command: async () => answer },
        live: createLiveBus(),
        toasts: { show: (x: { text: string; tone?: string }) => toasts.push(x) },
        online: true,
      };
      let takeBack: (() => Promise<void>) | undefined;
      function Probe() {
        takeBack = useCashPermit(shell as never, PENDING, 'C1', (next) => changes.push(next)).takeBack;
        return null;
      }
      m = mount();
      m.render(<Probe />);
      await flush();
      await takeBack!();
      expect(toasts).toEqual([{ text: 'Could not take the request back. Try again.', tone: 'warn' }]);
      expect(changes.some((c) => c.permit === undefined)).toBe(false);
      m.unmount();
      m = null;
    }
  });
});
