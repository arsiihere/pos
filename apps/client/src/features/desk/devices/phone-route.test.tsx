import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOW, requestRow } from '../../../../test/alert-rows';
import { flush, mount, reply, type Mounted } from '../../../../test/dom';
import type { SocketLike } from '../../alerts/socket';
import { fakeTimers, recordingSink } from '../../alerts/test-fakes';
import type { Device, PageMeta } from '../../staff/api';
import { StaffApp } from '../../staff/StaffApp';

// 05 v1.0.43 DU-25 (lane U4): the phone routes inside the staff shell — `#/approve` draws the 01d requests this person
// can answer as the phone cards (the 01d request row through data/devices-live.ts; lines with no hub field not drawn)
// and answers through the shell's own AnswerRequest sender; `#/to-verify` on a phone is the card list (PhoneToVerify)
// over desk-build's billing api (05 v1.0.41 DB-4) on the shell's transport.

class FakeSocket implements SocketLike {
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  send(): void {}
  close(): void {}
}

const META: PageMeta = { tenantId: 'TEN-1', branchId: 'BR-1', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 };
const PHONE: Device = { token: 'DEV-TOK', id: 'D-P1', type: 'phone' };
const ALLOWED = { grant: 'allowed', scope: { kind: 'branch' } };

const DISCOUNT = requestRow({
  alert_id: 'AL-D1',
  kind: 'discount',
  lock: { kind_label_key: 'alert.discount.lock', table_code: 'T7', point_code: null, requester_name: 'Sana' },
  card: { kind_label_key: 'alert.discount.card', table_code: 'T7', point_code: null, requester_name: 'Sana', device_name: 'Counter 1', details: { amount: 57_100, identifier: 'T7' } },
});

let m: Mounted;
let posted: unknown[] = [];
let verifyAsked: string[] = [];
beforeEach(() => {
  window.location.hash = '';
  window.localStorage.clear();
  window.sessionStorage.clear(); // 05 v1.0.50 R3-35: a phone keeps its sign-in per tab — each test is a fresh tab
  posted = [];
  verifyAsked = [];
});
afterEach(() => m?.unmount());

function hub() {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split('?')[0]!;
    switch (`${init?.method ?? 'GET'} ${path}`) {
      case 'GET /queries/staff-roster':
        return reply(200, { data: { staff: [{ staff_id: 'S-IMRAN', display_name: 'Imran', locked_until: null }], active_session: null } });
      case 'POST /auth/pin':
        return reply(200, { data: { session_token: 'SESS-1', session_id: 'X1', staff_id: 'S-IMRAN', display_name: 'Imran', role_ids: [], idle_ttl_ms: 600_000 } });
      case 'GET /queries/session':
        return reply(200, {
          data: {
            permissions: { 'take-order': ALLOWED, 'close-shift-for-others': ALLOWED, 'view-reports': ALLOWED },
            device: { device_id: 'D-P1', screens: ['manager'], access: 'listed', point_id: null },
          },
        });
      case 'GET /queries/alerts-inbox':
        return reply(200, { data: { alerts: [] }, meta: { next_cursor: null } });
      case 'GET /queries/branch-config':
        return reply(200, { data: { config_version: 1, snapshot_hash: 'h', snapshot: {}, hub_time: { now_ms: NOW, utc_offset_ms: 0 } } });
      case 'GET /queries/requests-to-answer':
        return reply(200, { data: { requests: [DISCOUNT] } });
      case 'GET /queries/to-verify':
        verifyAsked.push(url);
        return reply(200, {
          data: {
            payments: [
              { payment_id: 'P-1', bill_id: 'B-T7', identifier: 'T7', mode_id: 'qr_ep', mode_name: 'Easypaisa', wallet: 'easypaisa', amount_minor: 599_600, reference: 'TID 7041', taken_by_name: 'Sana', recorded_at: NOW, state: 'unverified', by_name: null, at: null },
            ],
          },
          meta: { next_cursor: null },
        });
      case 'POST /commands/answer-request':
        posted.push(JSON.parse(String(init?.body)));
        return reply(200, { data: { result: { alert_id: 'AL-D1', decision: 'approve', answered_at: NOW } } });
      default:
        return reply(404, { error: { code: 'NOT_FOUND', details: {} } });
    }
  });
}

function narrow(): () => void {
  const real = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 760px'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  return () => void (window.matchMedia = real);
}

async function signedIn(): Promise<FakeSocket[]> {
  const sockets: FakeSocket[] = [];
  const timers = fakeTimers();
  m = mount();
  m.render(
    <StaffApp
      device={PHONE}
      meta={META}
      fetch={hub()}
      createSocket={() => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      }}
      sink={recordingSink(timers)}
      timers={timers}
    />,
  );
  await flush();
  if (m.container.querySelector('.pin__keys') === null) m.click(m.button('Imran'));
  const keys = m.container.querySelector('.pin__keys')!;
  for (const d of '1234') m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === d));
  m.click([...keys.querySelectorAll('button')].find((b) => b.textContent === 'Sign in'));
  await flush(8);
  for (const s of sockets) {
    s.readyState = 1;
    act(() => s.onopen?.({}));
    act(() => s.onmessage?.({ data: JSON.stringify({ type: 'catch_up', as_of_seq: 0, state: {} }) }));
  }
  await flush(4);
  return sockets;
}

describe('[05 v1.0.43 DU-25] the phone routes in the staff shell', () => {
  it('#/approve: the hub’s request as the phone card; Approve → PIN → AnswerRequest with the PIN', async () => {
    const restore = narrow();
    try {
      await signedIn();
      act(() => void (window.location.hash = '#/approve'));
      await flush(6);
      const card = m.container.querySelector('.dk-u4-phone .ph-b > .ph-card')!;
      expect(card.querySelector('h2')!.textContent).toBe('Discount on T7');
      expect(card.querySelector('.ph-amt')!.textContent).toBe('− Rs 571');
      expect(card.textContent).toContain('Sana asks');
      expect(card.textContent).not.toContain('→');
      m.click(m.button('Approve', card));
      await flush(2);
      for (const d of '1234') m.click([...m.container.querySelectorAll('.tk-keypad button')].find((b) => b.textContent === d));
      m.click(m.container.querySelector('.dk-u4-pinok'));
      await flush(8);
      expect(posted).toHaveLength(1);
      expect((posted[0] as { command_type: string; payload: unknown }).command_type).toBe('AnswerRequest');
      expect((posted[0] as { payload: unknown }).payload).toEqual({ alert_id: 'AL-D1', decision: 'approve', method: 'pin', pin: '1234' });
    } finally {
      restore();
    }
  });

  it('#/to-verify on a phone: To verify as cards (PhoneToVerify) from the hub’s `GET /queries/to-verify` (DB-4)', async () => {
    const restore = narrow();
    try {
      await signedIn();
      // the phone's home (Manager tools, 05 v1.0.43 DU-21) reads To verify for its own row; count this screen's reads only
      verifyAsked = [];
      act(() => void (window.location.hash = '#/to-verify'));
      await flush(6);
      expect(m.container.querySelector('.dk-u4-phone[data-phone="verify"] .ph-top2 b')!.textContent).toBe('To verify');
      expect(m.container.querySelector('table.dk-tbl')).toBeNull();
      expect(verifyAsked).toEqual(['/queries/to-verify?limit=50&state=unverified']);
      expect([...m.container.querySelectorAll('.dk-u4-phone .ph-b > .ph-card .dk-u4-bill')].map((e) => e.textContent)).toEqual(['T7']);
      expect(m.container.querySelector('.dk-u4-phone .ph-top2 small')!.textContent).toBe('1 to verify · Rs 5,996');
    } finally {
      restore();
    }
  });
});
