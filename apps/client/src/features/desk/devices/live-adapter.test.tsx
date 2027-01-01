import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flush, mount, type Mounted } from '../../../../test/dom';
import type { HubResult } from '../../../api/hub-admin';
import type { BillingTransport } from '../../billing/api';
import type { ToVerifyRow } from '../../billing/contracts';
import { phoneVerifyApi } from '../data/devices-live';
import { PhoneToVerify } from './PhoneToVerify';

// 05 v1.0.43 DU-25 (PHASE 2); 05 v1.0.41 DB-4: the phone's To verify through the live adapter — desk-build's
// `toVerify` / `verifyPayment` (billing/api.ts) over a scripted transport: the path and command the hub gets, the cursor
// walk, the frame's order (newest first; the hub lists oldest first), the hub's errors.

const PKT = 5 * 3_600_000;
const at = (h: number, m: number) => Date.UTC(2026, 10, 28, h - 5, m);

const row = (id: string, identifier: string, amount_minor: number, recorded_at: number, over: Partial<ToVerifyRow> = {}): ToVerifyRow => ({
  payment_id: id,
  bill_id: `B-${identifier}`,
  identifier,
  mode_id: 'qr_easypaisa',
  mode_name: 'Easypaisa',
  wallet: 'easypaisa',
  amount_minor,
  reference: `REF ${id}`,
  taken_by_name: 'Sana',
  recorded_at,
  state: 'unverified',
  by_name: null,
  at: null,
  ...over,
});

interface Script {
  pages: Record<string, { payments: ToVerifyRow[]; next_cursor: string | null } | 'fail'>;
  command?: (type: string, payload: unknown) => HubResult<unknown>;
}

function scripted(s: Script) {
  const log: string[] = [];
  const t: BillingTransport = {
    async query() {
      throw new Error('no query expected');
    },
    async page<T>(path: string) {
      log.push(`GET ${path}`);
      const cursor = new URLSearchParams(path.split('?')[1]).get('cursor') ?? '';
      const p = s.pages[cursor];
      if (p === undefined || p === 'fail') return { ok: false, error: { kind: 'api', status: 500, code: 'INTERNAL', details: {} } } as HubResult<{ data: T; next_cursor: string | null }>;
      return { ok: true, data: { data: { payments: p.payments } as T, next_cursor: p.next_cursor } };
    },
    async command<T>(type: string, payload: unknown) {
      log.push(`${type} ${JSON.stringify(payload)}`);
      return (s.command?.(type, payload) ?? { ok: true, data: { changed: true } }) as HubResult<T>;
    },
  };
  return { transport: t, log };
}

let m: Mounted;
beforeEach(() => {
  m = mount();
});
afterEach(() => m.unmount());
const $$ = (sel: string) => [...m.container.querySelectorAll<HTMLElement>(sel)];

describe('[05 v1.0.43 DU-25; 05 v1.0.41 DB-4] phoneVerifyApi over a scripted transport', () => {
  it('toVerify asks `GET /queries/to-verify?limit=50&state=unverified`; verifyPayment sends VerifyPayment', async () => {
    const { transport, log } = scripted({ pages: { '': { payments: [], next_cursor: null } } });
    const api = phoneVerifyApi(transport);
    const r = await api.toVerify({ state: 'unverified' });
    expect(r.ok && r.data).toEqual({ data: { payments: [] }, next_cursor: null });
    await api.verifyPayment({ payment_id: 'P-1', outcome: 'verified' });
    expect(log).toEqual(['GET /queries/to-verify?limit=50&state=unverified', 'VerifyPayment {"payment_id":"P-1","outcome":"verified"}']);
  });

  it('PhoneToVerify walks every page, draws newest first, counts and sums the waiting ones', async () => {
    const { transport, log } = scripted({
      pages: {
        '': { payments: [row('P-3', 'T12', 115_400, at(13, 41)), row('P-2', '#55', 127_000, at(13, 58))], next_cursor: 'c2' },
        c2: { payments: [row('P-1', 'T7', 599_600, at(14, 6))], next_cursor: null },
      },
    });
    m.render(<PhoneToVerify api={phoneVerifyApi(transport)} online utcOffsetMs={PKT} onInbox={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(log).toEqual(['GET /queries/to-verify?limit=50&state=unverified', 'GET /queries/to-verify?limit=50&state=unverified&cursor=c2']);
    expect($$('.ph-b > .ph-card .dk-u4-bill').map((e) => e.textContent)).toEqual(['T7', 'Token 55', 'T12']);
    expect(m.container.querySelector('.ph-top2 small')!.textContent).toBe('3 to verify · Rs 8,420');
  });

  it('Matched sends VerifyPayment { verified } and reloads; the hub’s own_payment refusal says that someone else must check it', async () => {
    const toasts: string[] = [];
    const { transport, log } = scripted({
      pages: { '': { payments: [row('P-1', 'T7', 599_600, at(14, 6))], next_cursor: null } },
      command: () => ({ ok: false, error: { kind: 'api', status: 403, code: 'PERMISSION_DENIED', details: { reason: 'own_payment' } } }),
    });
    m.render(<PhoneToVerify api={phoneVerifyApi(transport)} online utcOffsetMs={PKT} onInbox={() => undefined} toast={(x) => toasts.push(x.text)} />);
    await flush(8);
    m.click(m.container.querySelector('.ph-acts .tk-btn--ok'));
    await flush(8);
    expect(log).toEqual(['GET /queries/to-verify?limit=50&state=unverified', 'VerifyPayment {"payment_id":"P-1","outcome":"verified"}', 'GET /queries/to-verify?limit=50&state=unverified']);
    expect(toasts).toEqual(['Someone else must check your own payment']); // 12r v0.12 DP-12, second round (QA R-33)
  });

  it('a failed page: the error line with Try again; no cards', async () => {
    const { transport } = scripted({ pages: { '': 'fail' } });
    m.render(<PhoneToVerify api={phoneVerifyApi(transport)} online utcOffsetMs={PKT} onInbox={() => undefined} toast={() => undefined} />);
    await flush(8);
    expect(m.container.querySelector('.dk-u4-err')).not.toBeNull();
    expect($$('.ph-b > .ph-card')).toHaveLength(0);
  });
});
