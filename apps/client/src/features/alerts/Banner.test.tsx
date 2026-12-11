import { afterEach, describe, expect, it, vi } from 'vitest';
import { MIN, NOW, VOID_CARD, row } from '../../../test/alert-rows';
import { mount, type Mounted } from '../../../test/dom';
import { Banners } from './Banner';
import type { AlertRow } from './store';
import { pendingHandovers } from '../staff/tables/cards/pending-handovers';
import { forceMoveNotice } from '../staff/tables/cards/ResultBanner';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import { createLiveBus } from '../staff/shell/live';
import { flush } from '../../../test/dom';
// the ui-kit CSS read from disk (vitest serves `.css?raw` empty), as css-qa2.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
const staffCss = readFileSync(join(__dirname, '../../../../../packages/ui-kit/components/pulse-staff.css'), 'utf8');

// 01d §8.1 (B01), DQ3: at most 2 banners, newest on top, then "{n} more new · Open inbox"; Open is the tinted
// button; no close and no snooze; lock text only on an always-on screen with nobody signed in.

let m: Mounted;
afterEach(() => m?.unmount());

const a = row({ alert_id: 'A', card: VOID_CARD, raised_at: NOW - 2 * MIN });
const b = row({ alert_id: 'B', raised_at: NOW - 3 * MIN });
const c = row({ alert_id: 'C', raised_at: NOW - 4 * MIN });
const d = row({ alert_id: 'D', raised_at: NOW - 5 * MIN });

describe('[01d §8.1 B01] Banners', () => {
  it('shows two, then the more-new bar; Open and Open inbox call back', () => {
    const onOpen = vi.fn();
    const onOpenInbox = vi.fn();
    m = mount();
    m.render(<Banners banners={[a, b, c, d]} nowMs={NOW} lockOnly={false} onOpen={onOpen} onOpenInbox={onOpenInbox} />);
    const shown = m.container.querySelectorAll('.abn');
    expect(shown.length).toBe(2);
    expect(shown[0]!.getAttribute('role')).toBe('alert');
    expect(shown[0]!.textContent).toContain('Chicken Karahi — Full ×1 · Rs 2,200');
    expect(m.text()).toContain('2 more new');
    const open = m.button('Open', shown[0]!);
    expect(open.className).toContain('btn--tone');
    m.click(open);
    expect(onOpen).toHaveBeenCalledWith(a);
    m.click(m.button('Open inbox'));
    expect(onOpenInbox).toHaveBeenCalledOnce();
    expect(m.text()).not.toMatch(/Later|Snooze/);
    expect(m.container.querySelector('[aria-label="Close"]')).toBeNull();
  });

  it('lock text only when the screen shows lock text (always-on, signed out)', () => {
    m = mount();
    m.render(<Banners banners={[a]} nowMs={NOW} lockOnly onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(m.text()).not.toMatch(/2,200|Karahi/);
    expect(m.text()).toContain('T12');
  });

  it('nothing when there are no banners', () => {
    m = mount();
    m.render(<Banners banners={[]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(m.container.querySelector('.abns')).toBeNull();
  });
});

describe('[01d v1.3.29 #134; QA18-1] Banners on a phone (single)', () => {
  const act = (id: string, at: number) => row({ alert_id: id, family: 'action', raised_at: at });
  const urg = (id: string, at: number) => row({ alert_id: id, family: 'urgent', raised_at: at });

  it('one card, the most urgent (urgent > action, newest first) even when the action is newer; the rest in "{n} more new"', () => {
    m = mount();
    m.render(<Banners banners={[act('PRINTER', NOW), urg('RETURN', NOW - MIN), urg('OLD', NOW - 3 * MIN)]} nowMs={NOW} lockOnly={false} single onOpen={() => {}} onOpenInbox={() => {}} />);
    const shown = [...m.container.querySelectorAll('.abn[data-alert]')].map((e) => [e.getAttribute('data-alert'), e.getAttribute('data-family')]);
    expect(shown).toEqual([['RETURN', 'urgent']]);
    expect(m.container.querySelector('[data-more-new]')?.textContent).toContain('2 more new');
  });

  it('keeps the room of the "more" bar (invisible) while its one card shows, so a first "1 more new" moves nothing', () => {
    m = mount();
    m.render(<Banners banners={[urg('A1', NOW)]} nowMs={NOW} lockOnly={false} single onOpen={() => {}} onOpenInbox={() => {}} />);
    const room = m.container.querySelector<HTMLElement>('.abn__more--room')!;
    expect(room.classList.contains('abn__more--room')).toBe(true);
    expect(staffCss).toMatch(/\.abn__more\.abn__more--room \{ visibility: hidden; pointer-events: none; \}/);
    expect(room.getAttribute('aria-hidden')).toBe('true');
    expect(m.container.querySelector('[data-more-new]')).toBeNull();
  });

  it('for 1 s after a tap the card shown at the tap stays; a newer urgent one counts into "{n} more new", then takes the slot', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    try {
      m = mount();
      const first = act('LATE', NOW - MIN);
      m.render(<Banners banners={[first]} nowMs={NOW} lockOnly={false} single onOpen={() => {}} onOpenInbox={() => {}} />);
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      m.render(<Banners banners={[urg('SAFE', NOW), first]} nowMs={NOW} lockOnly={false} single onOpen={() => {}} onOpenInbox={() => {}} />);
      expect([...m.container.querySelectorAll('.abn[data-alert]')].map((e) => e.getAttribute('data-alert'))).toEqual(['LATE']);
      expect(m.container.querySelector('[data-more-new]')?.textContent).toContain('1 more new');
      vi.advanceTimersByTime(1_000);
      m.render(<Banners banners={[urg('SAFE', NOW), first]} nowMs={NOW} lockOnly={false} single onOpen={() => {}} onOpenInbox={() => {}} />);
      expect([...m.container.querySelectorAll('.abn[data-alert]')].map((e) => e.getAttribute('data-alert'))).toEqual(['SAFE']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('not single (a tablet): two cards as before', () => {
    m = mount();
    m.render(<Banners banners={[act('P', NOW), urg('R', NOW - MIN)]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(m.container.querySelectorAll('.abn[data-alert]').length).toBe(2);
  });
});

describe('[02a §8, 02b §3.9] Banners for the 02 kinds (23b)', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it('[02a §8 Table sheet] a handover banner reads "3 orders · Rs 14,250" from Ali; Open opens the answer sheet', () => {
    const onOpen = vi.fn();
    const handover = row({
      alert_id: 'H1',
      kind: 'table_handover',
      family: 'action',
      lock: { kind_label_key: 'alert.table_handover.lock', table_code: 'F4 + F5', point_code: null, requester_name: 'Ali' },
      card: { kind_label_key: 'alert.table_handover.card', table_code: 'F4 + F5', point_code: null, requester_name: 'Ali', device_name: null, details: { quantity: 3, amount: 1_425_000 } },
    });
    m = mount();
    m.render(<Banners banners={[handover]} nowMs={NOW} lockOnly={false} onOpen={onOpen} onOpenInbox={() => {}} />);
    const abn = m.container.querySelector('.abn.c-info')!;
    expect(abn.querySelector('.ac__title')?.textContent).toBe('F4 + F5Table handover');
    expect(abn.querySelector('.ac__det')?.textContent).toBe('3 orders · Rs 14,250');
    expect(abn.textContent).toContain('from Ali');
    m.click(m.button('Open', abn));
    expect(onOpen).toHaveBeenCalledWith(handover);
  });

  it('[02a Q-12] a call_waiter banner is the call card "F4 · Call · Ali"', () => {
    const call = row({
      alert_id: 'C1',
      kind: 'call_waiter',
      family: 'action',
      lock: { kind_label_key: 'alert.call_waiter.lock', table_code: 'F4', point_code: null, requester_name: 'Ali' },
      card: { kind_label_key: 'alert.call_waiter.card', table_code: 'F4', point_code: null, requester_name: 'Ali', device_name: null, details: null },
    });
    m = mount();
    m.render(<Banners banners={[call]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(m.container.querySelector('.abn .tcode')?.textContent).toBe('F4');
    expect(m.container.querySelector('.abn .ac__title b')?.textContent).toBe('Call · Ali');
  });

  it('[02b Q-25] takeaway comp card "Comp · Takeaway order"; zone_stock_low / _out card generic, tap → the general tap rule (01d v1.3 §3.13.7)', () => {
    const onOpen = vi.fn();
    const comp = row({
      alert_id: 'C1',
      kind: 'comp',
      family: 'action',
      lock: { kind_label_key: 'alert.comp.lock', table_code: null, point_code: null, requester_name: 'Bilal' },
      card: { kind_label_key: 'alert.comp.card', table_code: null, point_code: null, requester_name: 'Bilal', device_name: null, details: { item: 'Raita', quantity: 1, amount: 15_000, reason: 'Spilled' } },
    });
    const low = row({ alert_id: 'Z1', kind: 'zone_stock_low', family: 'action', lock: { kind_label_key: 'alert.zone_stock_low.lock', table_code: null, point_code: null, requester_name: null } });
    m = mount();
    m.render(<Banners banners={[comp, low]} nowMs={NOW} lockOnly={false} onOpen={onOpen} onOpenInbox={() => {}} />);
    const [c, z] = [...m.container.querySelectorAll('.abn')];
    expect(c!.querySelector('.ac__title b')?.textContent).toBe('Comp · Takeaway order');
    expect(z!.querySelector('.ac__title b')?.textContent).toBe('A zone item is running low');
    expect(z!.querySelector('.tcode')).toBeNull();
    m.click(m.button('Open', z!));
    // 01d v1.3 §3.13.7: no special navigate('/zones') any more; the shell's tap lands on the row (#/zones?focus=item:…)
    expect(onOpen).toHaveBeenCalledWith(low);
    m.unmount();
    const out = row({ alert_id: 'Z2', kind: 'zone_stock_out', family: 'action', lock: { kind_label_key: 'alert.zone_stock_out.lock', table_code: null, point_code: null, requester_name: null } });
    m = mount();
    m.render(<Banners banners={[out]} nowMs={NOW} lockOnly={false} onOpen={onOpen} onOpenInbox={() => {}} />);
    expect(m.container.querySelector('.ac__title b')?.textContent).toBe('A zone item ran out');
  });

  it('[02a Q-14] a request_result banner reports itself to the handover store; one the store shows as a handover result is not shown here', async () => {
    const seen = vi.spyOn(pendingHandovers, 'resultSeen').mockResolvedValue();
    const mine = vi.spyOn(pendingHandovers, 'isHandoverResult').mockImplementation((id) => id === 'RR1');
    const result = (id: string) =>
      row({ alert_id: id, kind: 'request_result', family: 'info', outcome: 'rejected', lock: { kind_label_key: 'alert.request_result.lock', table_code: 'F4', point_code: null, requester_name: 'Ali' } });
    m = mount();
    m.render(<Banners banners={[result('RR1'), result('RR2')]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(seen.mock.calls.map((c) => [c[0], c[1]]).sort()).toEqual([['RR1', 'F4'], ['RR2', 'F4']]);
    expect([...m.container.querySelectorAll('.abn')].map((a) => a.getAttribute('data-alert'))).toEqual(['RR2']);
    seen.mockRestore();
    mine.mockRestore();
  });

  it('[05 v1.0.47 QA-28, F32] a result banner never reads "from {requester}" — the requester is the reader (Sana gets "approved", never "from Sana")', () => {
    const result = row({
      alert_id: 'RR3',
      kind: 'request_result',
      family: 'info',
      outcome: 'approved',
      lock: { kind_label_key: 'alert.request_result.lock', table_code: '12', point_code: null, requester_name: 'Sana' },
      card: { kind_label_key: 'alert.request_result.card', table_code: '12', point_code: null, requester_name: 'Sana', device_name: null, details: {} },
    });
    m = mount();
    m.render(<Banners banners={[result]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    const b = m.container.querySelector('.abn')!;
    expect(b.querySelector('.ac__title b')!.textContent).toBe('Request approved');
    expect(b.textContent).not.toContain('Sana');
  });

  it('[05 v1.0.47 QA-28, F32; 01d v1.3.15] a result banner names the ANSWERER from the hub (by_name): "by Imran"', () => {
    const result = row({
      alert_id: 'RR4',
      kind: 'request_result',
      family: 'info',
      outcome: 'approved',
      by_name: 'Imran',
      lock: { kind_label_key: 'alert.request_result.lock', table_code: '12', point_code: null, requester_name: 'Sana' },
    } as Parameters<typeof row>[0]);
    m = mount();
    m.render(<Banners banners={[result]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    const b = m.container.querySelector('.abn')!;
    expect(b.querySelector('.ac__who')!.textContent).toBe('by Imran');
    expect(b.textContent).not.toContain('Sana');
  });
});


describe('[01d §8.1 B01, 02a Q-14] one stack for 01d banners and handover cards (23b follow-up)', () => {
  const shell = { live: createLiveBus() } as unknown as Shell;
  const declined = (id: string) => ({ alert_id: id, kind: 'table_handover', state: 'rejected' as const, close_reason: 'answered' as const, decision: 'decline' as const, answerer_name: 'Sara', raised_at: 0, waiting_ms: 0, ask_in_person: false, lock: { kind_label_key: 'alert.table_handover.lock', table_code: id } });
  const pending = (id: string) => ({ ...declined(id), state: 'pending' as const, decision: null, close_reason: null, answerer_name: null });

  /** two handover results, the newer at `NOW` */
  async function twoResults(): Promise<void> {
    const times = [NOW - MIN, NOW];
    const replies = [[pending('F1'), pending('F2')], [declined('F1'), pending('F2')], [declined('F2')]];
    pendingHandovers.connect({ staff_id: `ST-STACK-${Math.random()}`, load: async () => ({ ok: true, data: { requests: replies.shift() ?? [] } }), now: () => times.shift() ?? NOW });
    await pendingHandovers.refresh();
    await pendingHandovers.refresh();
    await pendingHandovers.refresh();
  }
  afterEach(() => {
    pendingHandovers.disconnect();
    forceMoveNotice.set(null);
  });

  it('[01d §8.1 B01] without handover cards the store order is kept exactly (not urgent-first, not by raised_at)', () => {
    const olderAction = row({ alert_id: 'A', family: 'action', kind: 'test_alert', raised_at: NOW - 5 * MIN });
    const newerUrgent = row({ alert_id: 'U', raised_at: NOW - MIN });
    m = mount();
    m.render(
      <ShellContext.Provider value={shell}>
        <Banners banners={[olderAction, newerUrgent]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />
      </ShellContext.Provider>,
    );
    expect([...m.container.querySelectorAll('.abns > .abn')].map((c) => c.getAttribute('data-alert'))).toEqual(['A', 'U']);
  });

  it('[01d §8.1 B01] shared limit of 2: a card takes the slot of an older non-urgent banner, never one an urgent banner holds; hidden handover cards are not counted in "{n} more new"', async () => {
    await twoResults();
    const urgent = row({ alert_id: 'U', raised_at: NOW - 10 * MIN });
    const action = row({ alert_id: 'A', family: 'action', kind: 'test_alert', raised_at: NOW - MIN / 2 });
    m = mount();
    m.render(
      <ShellContext.Provider value={shell}>
        <Banners banners={[action, urgent]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />
      </ShellContext.Provider>,
    );
    await flush();
    const cards = [...m.container.querySelectorAll('.abns > .abn')];
    // the store order was A, U: the newest card takes A's slot (A is older and not urgent) and sits above the older U
    expect(cards.map((c) => c.getAttribute('data-alert') ?? c.getAttribute('data-handover'))).toEqual(['F2', 'U']);
    // only the 01d action row is hidden and reachable from the Inbox; the hidden handover card is not counted
    expect(m.text()).toContain('1 more new');
  });

  it('[01d §8.1 B01] two handover cards and no urgent row: the two newest, newest first', async () => {
    await twoResults();
    const older = row({ alert_id: 'A', family: 'action', kind: 'test_alert', raised_at: NOW - 5 * MIN });
    m = mount();
    m.render(
      <ShellContext.Provider value={shell}>
        <Banners banners={[older]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />
      </ShellContext.Provider>,
    );
    await flush();
    const cards = [...m.container.querySelectorAll('.abns > .abn')];
    expect(cards.map((c) => c.getAttribute('data-alert') ?? c.getAttribute('data-handover'))).toEqual(['F2', 'F1']);
    expect(m.text()).toContain('1 more new');
  });

  it('[01d §8.1 F01] the lock screen never shows handover cards or the force-move notice', async () => {
    await twoResults();
    forceMoveNotice.set({ kind: 'force_moved_to_me', table: 'F2' }, NOW);
    const urgent = row({ alert_id: 'U', raised_at: NOW - MIN });
    m = mount();
    m.render(
      <ShellContext.Provider value={shell}>
        <Banners banners={[urgent]} nowMs={NOW} lockOnly onOpen={() => {}} onOpenInbox={() => {}} />
      </ShellContext.Provider>,
    );
    await flush();
    expect(m.container.querySelectorAll('.abns > .abn')).toHaveLength(1);
    expect(m.text()).not.toMatch(/declined|gave you/);
  });
  const ids = () => [...m.container.querySelectorAll('.abns > .abn')].map((c) => c.getAttribute('data-alert') ?? c.getAttribute('data-handover'));
  const inShell = (banners: AlertRow[]) => (
    <ShellContext.Provider value={shell}>
      <Banners banners={banners} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />
    </ShellContext.Provider>
  );

  it('[02a Q-14] a request_result raised after a handover result was learnt (a later void on the same table) keeps its own banner: Banners passes the row\'s raised_at', async () => {
    await twoResults();
    const voidResult = row({ alert_id: 'RV', kind: 'request_result', family: 'info', outcome: 'rejected', raised_at: NOW + MIN, lock: { kind_label_key: 'alert.request_result.lock', table_code: 'F2', point_code: null, requester_name: null } });
    m = mount();
    m.render(inShell([voidResult]));
    await flush();
    m.render(inShell([voidResult]));
    expect(pendingHandovers.isHandoverResult('RV')).toBe(false);
    expect(ids()).toEqual(['RV', 'F2']);
  });

  it('[01d §8.1 B01] a card never takes the slot of a NEWER non-urgent banner', async () => {
    await twoResults();
    const a = row({ alert_id: 'A', family: 'action', kind: 'test_alert', raised_at: NOW + MIN });
    const b = row({ alert_id: 'B', family: 'action', kind: 'test_alert', raised_at: NOW + 2 * MIN });
    m = mount();
    m.render(inShell([b, a]));
    await flush();
    expect(ids()).toEqual(['B', 'A']);
  });

  it('[01d §8.1 B01] a card older than a shown banner sits below it (cards are not always on top)', async () => {
    await twoResults();
    const b = row({ alert_id: 'B', family: 'action', kind: 'test_alert', raised_at: NOW + MIN });
    m = mount();
    m.render(inShell([b]));
    await flush();
    expect(ids()).toEqual(['B', 'F2']);
  });
});

// ⚠️ 02b v1.0.33 QR3-5 (owner 2026-11-28 QA-R3, UX): a "Running late" banner says which order, what and how late — the
// token (a takeaway has no table: its token from this device's book, by the alert's order target), "about N min late"
// and the late items — never a bare "Running late"
describe('[02b v1.0.33 QR3-5] Running late banner', () => {
  const slip = (over: Partial<AlertRow> = {}) =>
    row({
      alert_id: 'S1',
      kind: 'slip_warning',
      family: 'action',
      lock: { kind_label_key: 'alert.slip_warning.lock', table_code: null, point_code: null, requester_name: null },
      card: {
        kind_label_key: 'alert.slip_warning.card',
        table_code: null,
        point_code: null,
        requester_name: null,
        device_name: null,
        details: { minutes_late: 7, lines: [{ name: 'Naan', quantity: 2, state: 'cooking' }, { name: 'Chicken Karahi', quantity: 1, state: 'added' }] },
      },
      target: { type: 'order', order_id: 'O57' },
      ...over,
    });

  it('a takeaway: token #57, "about 7 min late", "Naan ×2 · Chicken Karahi ×1"', async () => {
    const live = createLiveBus();
    const order = { order_id: 'O57', order_type: 'takeaway', table_key: 'tk:57', business_date: '2025-10-20', token: 57, placed_by: 'S1', placed_at: NOW, cancelled: false, billed: false, lines: [] };
    live.frame({ type: 'catch_up', as_of_seq: 1, state: { orders: { orders: [order], zone_stock: [] } } } as never);
    const shell = { live } as unknown as Shell;
    m = mount();
    m.render(
      <ShellContext.Provider value={shell}>
        <Banners banners={[slip()]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />
      </ShellContext.Provider>,
    );
    await flush();
    const abn = m.container.querySelector('.abn[data-alert="S1"]')!;
    expect(abn.querySelector('.ac__title .tcode')?.textContent).toBe('Token 57');
    expect(abn.querySelector('.ac__title')?.textContent).toContain('Running late');
    // ⚠️ 02b v1.0.34 QR4-7: the count first ("2× Naan")
    expect(abn.querySelector('.ac__det')?.textContent).toBe('about 7 min late · 2× Naan · 1× Chicken Karahi');
  });

  it('a dine-in slip keeps its table and adds how late and the items', () => {
    m = mount();
    const s = slip({ lock: { kind_label_key: 'alert.slip_warning.lock', table_code: '12', point_code: null, requester_name: null } });
    m.render(<Banners banners={[{ ...s, card: { ...s.card!, table_code: '12' } }]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    const abn = m.container.querySelector('.abn[data-alert="S1"]')!;
    expect(abn.querySelector('.ac__title .tcode')?.textContent).toBe('T12');
    // ⚠️ 02b v1.0.34 QR4-7: the count first ("2× Naan")
    expect(abn.querySelector('.ac__det')?.textContent).toBe('about 7 min late · 2× Naan · 1× Chicken Karahi');
  });
});

// ⚠️ 02b v1.0.34 QR4-7, 01d v1.3.11 §8.1 B01 (owner 2026-11-29 QA-R4, UX-8): items grouped "4× Naan"; one Running late
// banner at a time, the others counted into "{n} more new"
describe('[02b v1.0.34 QR4-7; 01d v1.3.11 #129] Running late: grouped items, one at a time', () => {
  const slip = (alert_id: string, raised_at: number, lines: Array<{ name: string; quantity: number }>) =>
    row({
      alert_id,
      kind: 'slip_warning',
      family: 'action',
      raised_at,
      lock: { kind_label_key: 'alert.slip_warning.lock', table_code: '12', point_code: null, requester_name: null },
      card: { kind_label_key: 'alert.slip_warning.card', table_code: '12', point_code: null, requester_name: null, device_name: null, details: { minutes_late: 3, lines: lines.map((l) => ({ ...l, state: 'cooking' })) } },
    });

  it('the same item\'s lines are summed with the count first', () => {
    m = mount();
    m.render(<Banners banners={[slip('S1', NOW, [{ name: 'Naan', quantity: 1 }, { name: 'Naan', quantity: 3 }, { name: 'Chicken Karahi', quantity: 1 }])]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(m.container.querySelector('.abn[data-alert="S1"] .ac__det')?.textContent).toBe('about 3 min late · 4× Naan · 1× Chicken Karahi');
  });

  it('three open Running late rows: the newest shows, "2 more new"; another kind keeps its slot', () => {
    m = mount();
    const other = row({ alert_id: 'X', raised_at: NOW - 5 });
    m.render(
      <Banners banners={[slip('S3', NOW, [{ name: 'Naan', quantity: 1 }]), slip('S2', NOW - 1, [{ name: 'Naan', quantity: 1 }]), other, slip('S1', NOW - 9, [{ name: 'Naan', quantity: 1 }])]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />,
    );
    expect([...m.container.querySelectorAll('.abn')].map((e) => e.getAttribute('data-alert'))).toEqual(['S3', 'X']);
    expect(m.container.querySelector('.abn__more')?.textContent).toContain('2 more new');
  });
});

// ⚠️ 01d v1.3.28 #133 (6) (lead 9 Dec): on the takeaway screen the stack (at the screen's bottom) never reaches the item
// search or the category chips: a short tablet menu shows only the cards that fit; the ones shown are the most urgent,
// newest first; the rest count into "{n} more new", and the whole bar opens the Inbox.
describe('[01d v1.3.28 #133 (6)] the takeaway stack shows only what fits under the chips', () => {
  const screenEl = document.createElement('div');
  const rect = (l: number, t: number, r: number, b: number) => ({ left: l, top: t, right: r, bottom: b, x: l, y: t, width: r - l, height: b - t, toJSON: () => ({}) }) as DOMRect;
  let spy: ReturnType<typeof vi.spyOn> | null = null;
  afterEach(() => {
    spy?.mockRestore();
    spy = null;
    screenEl.remove();
  });
  /** a 1280 × 800 tablet: the chips end at 515 (a warning strip above the menu); each card 113 px, the bar 64 */
  function tablet(): void {
    screenEl.innerHTML = '<div class="osc osc--tk"><div class="tk-ksearch"><div class="search"></div></div><div class="menu"><nav class="pills"></nav></div></div>';
    document.body.append(screenEl);
    spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.classList.contains('abns')) {
        const h = this.querySelectorAll('.abn').length * 123 + (this.querySelector('.abn__more') === null ? 0 : 74);
        return rect(16, 784 - h, 486, 784);
      }
      if (this.classList.contains('pills')) return rect(12, 459, 828, 515);
      if (this.classList.contains('search')) return rect(12, 395, 828, 451);
      if (this.classList.contains('menu')) return rect(0, 385, 840, 800);
      return rect(0, 0, 0, 0);
    });
  }
  const info1 = row({ alert_id: 'I1', family: 'info', kind: 'test_alert', raised_at: NOW - 1 * MIN });
  const info2 = row({ alert_id: 'I2', family: 'info', kind: 'test_alert', raised_at: NOW - 2 * MIN });
  const act = row({ alert_id: 'A1', family: 'action', kind: 'test_alert', raised_at: NOW - 5 * MIN });
  const urg = row({ alert_id: 'U1', family: 'urgent', raised_at: NOW - 6 * MIN });
  const shownIds = () => [...m.container.querySelectorAll('.abn[data-alert]')].map((e) => e.getAttribute('data-alert'));

  it('room for two: the two most urgent show (urgent, action), drawn in the store\'s order; the two info rows count into "2 more new"', () => {
    screenEl.innerHTML = '<div class="osc osc--tk"><div class="menu"><nav class="pills"></nav></div></div>';
    document.body.append(screenEl);
    m = mount();
    m.render(<Banners banners={[info1, info2, act, urg]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(shownIds()).toEqual(['A1', 'U1']);
    expect(m.text()).toContain('2 more new');
  });

  it('a short tablet menu: one card fits — the urgent one; "3 more new"; never over the chips; the whole bar opens the Inbox', () => {
    tablet();
    const onOpenInbox = vi.fn();
    m = mount();
    m.render(<Banners banners={[info1, info2, act, urg]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={onOpenInbox} />);
    expect(shownIds()).toEqual(['U1']);
    expect(m.text()).toContain('3 more new');
    const stack = m.container.querySelector('.abns')!.getBoundingClientRect();
    expect(stack.top, 'the stack ends below the chips').toBeGreaterThanOrEqual(515 + 8);
    // the bar itself (not only its button) opens the full list
    m.click(m.container.querySelector<HTMLElement>('[data-more-new]')!);
    expect(onOpenInbox).toHaveBeenCalledOnce();
    m.click(m.button('Open inbox'));
    expect(onOpenInbox).toHaveBeenCalledTimes(2);
  });

  it('a hidden card is never more urgent than a shown one: two info rows and an action — the action shows', () => {
    tablet();
    m = mount();
    m.render(<Banners banners={[info1, info2, act]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(shownIds()).toEqual(['A1']);
    expect(m.text()).toContain('2 more new');
  });

  it('a new set of cards starts again from two (one card and nothing hidden: no bar)', () => {
    tablet();
    m = mount();
    m.render(<Banners banners={[info1, info2, act, urg]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(shownIds()).toEqual(['U1']);
    m.render(<Banners banners={[info1]} nowMs={NOW} lockOnly={false} onOpen={() => {}} onOpenInbox={() => {}} />);
    expect(shownIds()).toEqual(['I1']);
    expect(m.container.querySelector('[data-more-new]')).toBeNull();
  });
});
