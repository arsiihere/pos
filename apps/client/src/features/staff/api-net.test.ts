import { afterEach, describe, expect, it, vi } from 'vitest';
import { reply } from '../../../test/dom';
import { createStaffApi } from './api';

// ⚠️ 00 v1.16 §8.7 (QA14-5, QA14-6, QA14-29): the staff api's request rules — time limit, one read in flight per
// query, session-tagged 401, reads aborted on a PIN switch, current-only reads, read health.

afterEach(() => vi.useRealTimers());

type Call = { url: string; init: RequestInit; answer: (r: Response) => void; token: string | undefined };

function hub(o: { now?: () => number } = {}) {
  const calls: Call[] = [];
  let signedOut = 0;
  const a = createStaffApi({
    device: { token: 'DEV', id: 'D1', type: 'cashier_kiosk' },
    meta: { tenantId: 'T', branchId: 'B', branchName: 'G', hubNowMs: 0, utcOffsetMs: 0 },
    fetch: (url, init) => {
      const token = (init?.headers as Record<string, string> | undefined)?.['X-Session-Token'];
      if (url === '/auth/pin') {
        const staff = (JSON.parse(String(init?.body)) as { staff_id: string }).staff_id;
        return Promise.resolve(reply(200, { data: { session_token: `TOK-${staff}`, session_id: `S-${staff}`, staff_id: staff, display_name: staff, role_ids: [], idle_ttl_ms: 1 } }));
      }
      return new Promise<Response>((resolve, reject) => {
        calls.push({ url, init: init ?? {}, answer: resolve, token });
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    },
    onSignedOut: () => void (signedOut += 1),
    ...(o.now === undefined ? {} : { now: o.now }),
  });
  return { a, calls, signedOut: () => signedOut };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('[00 v1.16 CR-1] time limit', () => {
  it('[QA14-5] a query with no answer ends as no answer after 10 s, and counts against read health', async () => {
    vi.useFakeTimers();
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    const answer = h.a.query('/queries/shift');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answer).toMatchObject({ ok: false, error: { kind: 'network' } });
    expect(h.calls[0]!.init.signal!.aborted).toBe(true);
    expect(h.a.health.ok()).toBe(false);
  });

  it('[QA14-5] a command with no answer ends as no answer after 10 s (the caller keeps its command id)', async () => {
    vi.useFakeTimers();
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    const answer = h.a.command('VerifyPayment', { payment_id: 'P' }, { commandId: 'CMD-1' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await answer).toEqual({ ok: false, error: { kind: 'network' } });
  });
});

describe('[00 v1.16 CR-2] one read in flight per query', () => {
  it('[QA14-29] two identical reads at once make one request; both get its answer', async () => {
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    const one = h.a.query('/queries/shift');
    const two = h.a.query('/queries/shift');
    await settle();
    expect(h.calls.filter((c) => c.url === '/queries/shift')).toHaveLength(1);
    h.calls[0]!.answer(reply(200, { data: { n: 1 } }));
    expect(await one).toEqual({ ok: true, data: { n: 1 } });
    expect(await two).toEqual({ ok: true, data: { n: 1 } });
    expect(h.a.health.ok()).toBe(true);
  });

  it('[QA14-5] a read in flight for more than 3 s is aborted and sent again; every caller gets the new answer', async () => {
    let t = 0;
    const h = hub({ now: () => t });
    await h.a.signIn('ALI', '1234', false);
    const first = h.a.query('/queries/payment-modes');
    t = 3_001;
    const second = h.a.query('/queries/payment-modes');
    await settle();
    expect(h.calls).toHaveLength(2);
    expect(h.calls[0]!.init.signal!.aborted).toBe(true);
    h.calls[1]!.answer(reply(200, { data: { modes: [] } }));
    expect(await first).toEqual({ ok: true, data: { modes: [] } });
    expect(await second).toEqual({ ok: true, data: { modes: [] } });
  });

  it('[IQ26-1] a read asked after another identical one has left never takes that earlier answer: it gets one shared follow-up read', async () => {
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    // a frame starts the desk's read before a change commits on the hub
    const before = h.a.query('/queries/open-bills');
    await settle();
    // the change commits; the desk mounts and a frame arrives: two later reads of the same path
    const after1 = h.a.query('/queries/open-bills');
    const after2 = h.a.query('/queries/open-bills');
    await settle();
    // one in flight, the later callers wait (no second request yet: never two at once)
    expect(h.calls).toHaveLength(1);
    h.calls[0]!.answer(reply(200, { data: { asked: false } }));
    expect(await before).toEqual({ ok: true, data: { asked: false } });
    await settle();
    // one follow-up request for both later callers, started after the first answered
    expect(h.calls).toHaveLength(2);
    h.calls[1]!.answer(reply(200, { data: { asked: true } }));
    expect(await after1).toEqual({ ok: true, data: { asked: true } });
    expect(await after2).toEqual({ ok: true, data: { asked: true } });
    expect(h.calls).toHaveLength(2);
  });

  it('[IQ26-1] a follow-up read is joined by a read that started after the caller asked (a stuck read sent again)', async () => {
    let t = 0;
    const h = hub({ now: () => t });
    await h.a.signIn('ALI', '1234', false);
    const first = h.a.query('/queries/open-bills');
    await settle();
    const later = h.a.query('/queries/open-bills');
    t = 3_001;
    const resent = h.a.query('/queries/open-bills');
    await settle();
    // the stuck read is aborted and sent again; the waiting caller takes that new read (it started after it asked)
    expect(h.calls).toHaveLength(2);
    expect(h.calls[0]!.init.signal!.aborted).toBe(true);
    h.calls[1]!.answer(reply(200, { data: { n: 2 } }));
    expect(await first).toEqual({ ok: true, data: { n: 2 } });
    expect(await resent).toEqual({ ok: true, data: { n: 2 } });
    expect(await later).toEqual({ ok: true, data: { n: 2 } });
    await settle();
    expect(h.calls).toHaveLength(2);
  });

  it('different paths are never joined', async () => {
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    void h.a.query('/queries/bill?bill_id=A');
    void h.a.query('/queries/bill?bill_id=B');
    await settle();
    expect(h.calls).toHaveLength(2);
  });
});

describe('[00 v1.16 CR-4] session-tagged replies (QA14-6)', () => {
  it('a sign-in of another person aborts the earlier session\'s reads: no sign-out', async () => {
    const h = hub();
    await h.a.signIn('SANA', '1234', false);
    const poll = h.a.query('/queries/my-requests');
    await settle();
    await h.a.signIn('ZAIN', '1234', true);
    expect(h.calls[0]!.init.signal!.aborted).toBe(true);
    expect(await poll).toEqual({ ok: false, error: { kind: 'network', aborted: true } });
    expect(h.signedOut()).toBe(0);
    expect(h.a.sessionToken()).toBe('TOK-ZAIN');
  });

  it('a 401 SESSION_* answered for an earlier token never signs the current person out', async () => {
    const h = hub();
    await h.a.signIn('SANA', '1234', false);
    // a command (not aborted on a switch) whose 401 lands after the switch
    const late = h.a.command('MarkAlertsSeen', { alert_ids: [] });
    await settle();
    await h.a.signIn('ZAIN', '1234', true);
    h.calls[0]!.answer(reply(401, { error: { code: 'SESSION_INVALID', details: {} } }));
    expect(await late).toEqual({ ok: false, error: { kind: 'network', aborted: true } });
    expect(h.signedOut()).toBe(0);
    expect(h.a.sessionToken()).toBe('TOK-ZAIN');
  });

  it('a 401 SESSION_* for the current session still signs out', async () => {
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    const read = h.a.query('/queries/shift');
    await settle();
    h.calls[0]!.answer(reply(401, { error: { code: 'SESSION_EXPIRED', details: {} } }));
    expect(await read).toEqual({ ok: false, error: { kind: 'signed_out' } });
    expect(h.signedOut()).toBe(1);
  });

  it('drop() (an idle end, a 4401) aborts the session\'s reads', async () => {
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    const read = h.a.query('/queries/shift');
    await settle();
    h.a.drop();
    expect(await read).toEqual({ ok: false, error: { kind: 'network', aborted: true } });
  });
});

describe('[00 v1.16 CR-5] current-only reads', () => {
  it('a read with its own signal is never joined and ends aborted when the caller aborts', async () => {
    const h = hub();
    await h.a.signIn('ALI', '1234', false);
    const own = new AbortController();
    const slow = h.a.query('/queries/bill?order_id=TOKEN4', undefined, { signal: own.signal });
    const plain = h.a.query('/queries/bill?order_id=TOKEN4');
    await settle();
    expect(h.calls).toHaveLength(2);
    own.abort();
    expect(await slow).toEqual({ ok: false, error: { kind: 'network', aborted: true } });
    h.calls[1]!.answer(reply(200, { data: { ok: 1 } }));
    expect(await plain).toEqual({ ok: true, data: { ok: 1 } });
    // a caller's own abort is no sign of a bad network
    expect(h.a.health.ok()).toBe(true);
  });
});
