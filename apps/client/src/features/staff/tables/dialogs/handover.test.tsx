import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../../../test/dom';
import type { HubResult } from '../../../../api/hub-admin';
import type { Resolution } from '../../api';
import { ShellContext, type Shell } from '../../shell/hooks';
import { createLiveBus } from '../../shell/live';
import { createPermissions } from '../../shell/permissions';
import { createToastBus } from '../../shell/toast';
import type { HandoverCandidate, MapTile, TableMapBody, TablesApi } from '../contracts';
import { pendingHandovers } from '../cards/pending-handovers';
import { createLocalFlags } from '../local-flags';
import { TableSheet } from '../sheet/TableSheet';

// 02a §8 Table sheet, §3.8, §6.7, §6.8, §6.18 (02a-D20 HandOver, HandOverGone; 02a-D21 ForceMove).

vi.mock('../../orders/table-view/OrdersPart', () => ({ OrdersPart: () => null }));

const ME = 'ST-ALI';
const NOW = 1_700_000_000_000;
const allow: Resolution = { grant: 'allowed', scope: 'branch' };

function tile(over: Partial<MapTile> = {}): MapTile {
  return {
    table_id: 'TB2',
    name: 'F2',
    seats: 4,
    archived: false,
    state: 'ORDERED',
    seating_id: 'S2',
    party_size: null,
    primary_table_id: 'TB2',
    joined_table_names: ['F2'],
    holder: { staff_id: ME, name: 'Ali' },
    assignee: null,
    lock: null,
    opened_at: NOW - 60_000,
    bill_requested_at: null,
    live_order_count: 1,
    ...over,
  };
}
const mapOf = (t: MapTile): TableMapBody => ({ as_of_seq: 1, floors: [{ floor_id: 'FL1', name: 'Hall', archived: false, zones: [{ zone_id: 'Z1', name: 'Z', tables: [t] }] }] });

const SARA: HandoverCandidate = { staff_id: 'ST-SAR', name: 'Sara', is_assignee: true, working: true, tables_held: 2 };
const HAMZA: HandoverCandidate = { staff_id: 'ST-HAM', name: 'Hamza', is_assignee: false, working: true, tables_held: 1 };
const MUHAMMAD: HandoverCandidate = { staff_id: 'ST-MUH', name: 'Muhammad', is_assignee: false, working: false, tables_held: 0 };

type Call = { name: keyof TablesApi; payload: unknown };
function fakeShell(o: { perms: string[] | Record<string, Resolution>; tile?: MapTile; candidates?: HandoverCandidate[][]; answers?: Partial<Record<keyof TablesApi, Array<HubResult<unknown>>>>; online?: boolean; candidatesFail?: number }) {
  const calls: Call[] = [];
  const answers = o.answers ?? {};
  const lists = [...(o.candidates ?? [[MUHAMMAD, SARA, HAMZA]])];
  let fails = o.candidatesFail ?? 0;
  const tables = new Proxy({} as TablesApi, {
    get: (_t, name: keyof TablesApi) => async (payload: unknown) => {
      calls.push({ name, payload });
      if (name === 'tableMap') return { ok: true, data: mapOf(o.tile ?? tile()) };
      if (name === 'handoverCandidates' && fails > 0) {
        fails -= 1;
        return { ok: false, error: { kind: 'network' } };
      }
      if (name === 'handoverCandidates') return { ok: true, data: { staff: lists.length > 1 ? lists.shift() : lists[0] } };
      return answers[name]?.shift() ?? { ok: false, error: { kind: 'network' } };
    },
  });
  const perms = Array.isArray(o.perms) ? Object.fromEntries(o.perms.map((p) => [p, allow])) : o.perms;
  const shell: Shell = {
    device: { token: 'T', id: 'DEV1', type: 'tablet' },
    meta: { tenantId: 'TEN', branchId: 'BR', branchName: 'Gulberg', hubNowMs: NOW, utcOffsetMs: 0 },
    api: {} as never,
    tables,
    orders: {} as never,
    live: createLiveBus(),
    config: { snapshot: () => null } as never,
    permissions: createPermissions(perms),
    toasts: createToastBus(),
    enqueue: {} as never,
    localFlags: createLocalFlags(),
    clock: { nowMs: () => NOW, utcOffsetMs: 0 },
    me: { staff_id: ME, name: 'Ali' },
    online: o.online ?? true,
    phone: false,
    portrait: false,
  };
  return { shell, calls };
}

let m: Mounted;
/** ⚠️ 02a v1.1.15 DN-22 (#113): a slot's button — Add's own (the order screen; its sub-line is Quick add) */
const slotBtn = (id: 'add' | 'serve' | 'bill' | 'more'): HTMLElement =>
  m.container.querySelector<HTMLElement>(id === 'add' ? '[data-slot="add"] .dn-slot__main, button[data-slot="add"]' : `button[data-slot="${id}"]`)!;
/** ⚠️ 02a v1.1.16 DN-23: the More slot opens More's own sheet (frame SheetMore) in place of the table sheet */
const moreSheet = () => m.container.querySelector<HTMLElement>('[data-frame="SheetMore"]');
function inMore(label: string): HTMLElement {
  if (moreSheet() === null) m.click(slotBtn('more'));
  return m.button(label, moreSheet()!);
}
beforeEach(() => {
  window.location.hash = '/tables/TB2?seating_id=S2';
});
afterEach(() => {
  m?.unmount();
  pendingHandovers.disconnect();
});

async function render(shell: Shell) {
  m = mount();
  m.render(
    <ShellContext.Provider value={shell}>
      <TableSheet table_id="TB2" seating_id="S2" />
    </ShellContext.Provider>,
  );
  await flush();
}
const dlg = () => m.container.querySelector<HTMLElement>('.dlg');
const give = () => m.container.querySelector<HTMLElement>('[data-frame="GiveTable"]');
const rows = () => [...give()!.querySelectorAll<HTMLElement>('[role="radio"]')];
const row = (name: string) => rows().find((r) => r.querySelector('b')?.textContent === name)!;
const goBtn = () => give()!.querySelector<HTMLButtonElement>('.dn-sh__f button')!;

// ⚠️ 02a v1.1.16 §8 Give the table to… (DN-26, frame GiveTable; review H-5, H-14): Hand over and Force move are one sheet.
describe('[02a v1.1.16 DN-26] Give the table to…', () => {
  it('#129 as the holder: "Give F2 to…", "your table", candidates working first ("working · 2 tables"), not-working greyed "not signed in"; the cart note; Give → RequestTableHandover with the Why chip as note', async () => {
    const { shell, calls } = fakeShell({ perms: ['take-order'], answers: { requestTableHandover: [{ ok: true, data: { alert_id: 'AL1' } }, { ok: true, data: { alert_id: 'AL2' } }] } });
    await render(shell);
    m.click(inMore('Give the table to…'));
    await flush();
    expect(calls.find((c) => c.name === 'handoverCandidates')?.payload).toBe('TB2');
    const box = give()!;
    expect(m.container.querySelector('[data-sheet-foot]')).toBeNull(); // in place of the table sheet
    expect(box.querySelector('.dn-sh__t b')?.textContent).toBe('Give F2 to…');
    expect(box.querySelector('.dn-sh__t small')?.textContent).toBe('your table');
    expect(box.textContent).toContain('Who takes F2 from Ali?');
    expect(rows().map((r) => r.querySelector('b')?.textContent)).toEqual(['Sara', 'Hamza', 'Muhammad']);
    expect(row('Sara').querySelector('small')?.textContent).toBe('working · 2 tables');
    expect(row('Hamza').querySelector('small')?.textContent).toBe('working · 1 table');
    expect(row('Muhammad').querySelector('small')?.textContent).toBe('not signed in');
    expect(row('Muhammad').getAttribute('aria-disabled')).toBe('true');
    expect([...box.querySelectorAll('.tk-pick button')].map((b) => b.textContent)).toEqual(['Shift ended', 'Too many tables', 'Guest asked']);
    expect(box.querySelector('.tk-hint')?.textContent).toBe('An unsent cart on Ali’s tablet stays there as held — it is never lost.');
    expect(goBtn().disabled).toBe(true);
    expect(goBtn().textContent).toBe('Give F2 to …');
    m.click(row('Muhammad'));
    expect(row('Muhammad').getAttribute('aria-checked')).toBe('false');
    m.click(row('Sara'));
    expect(row('Sara').getAttribute('aria-checked')).toBe('true');
    expect(goBtn().disabled).toBe(false); // the Why is optional for Hand over
    m.click(m.button('Too many tables', box));
    m.click(m.button('Give F2 to Sara', box));
    await flush();
    expect(calls.find((c) => c.name === 'requestTableHandover')?.payload).toEqual({ table_id: 'TB2', seating_id: 'S2', to_staff_id: 'ST-SAR', note: 'rebalance' });
    expect(shell.toasts.current()?.text).toBe('Sent to Sara');
    expect(give()).toBeNull();
    // no chip → no note
    m.click(inMore('Give the table to…'));
    await flush();
    m.click(row('Hamza'));
    m.click(goBtn());
    await flush();
    expect(calls.filter((c) => c.name === 'requestTableHandover')[1]?.payload).toEqual({ table_id: 'TB2', seating_id: 'S2', to_staff_id: 'ST-HAM' });
  });

  it('[02a §8 Handover waiting card] IR-4: a sent handover is remembered (alert_id → table, seating, receiver) and the sheet shows the waiting card above the actions', async () => {
    pendingHandovers.connect({ staff_id: ME, load: async () => ({ ok: true, data: { requests: [] } }), now: () => NOW });
    const { shell } = fakeShell({ perms: ['take-order'], answers: { requestTableHandover: [{ ok: true, data: { alert_id: 'AL1' } }] } });
    await render(shell);
    expect(m.text()).not.toContain('Waiting for');
    m.click(inMore('Give the table to…'));
    await flush();
    m.click(row('Sara'));
    m.click(goBtn());
    await flush();
    expect(pendingHandovers.forTable('TB2', null)).toMatchObject({ alert_id: 'AL1', table_id: 'TB2', seating_id: 'S2', receiver_name: 'Sara' });
    const head = m.container.querySelector('.tv__h')!;
    expect(head.textContent).toContain('Waiting for Sara');
    const card = [...head.children].find((c) => (c.textContent ?? '').includes('Waiting for Sara'))!;
    expect(card).toBeTruthy();
    expect(card.compareDocumentPosition(m.container.querySelector('.dn-slots')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('[02a §8 Table sheet] 409 HANDOVER_TARGET_UNAVAILABLE not_working → "Sara isn\'t signed in now", list refreshed', async () => {
    const { shell, calls } = fakeShell({
      perms: ['take-order'],
      candidates: [[SARA, HAMZA], [{ ...SARA, working: false }, HAMZA]],
      answers: { requestTableHandover: [{ ok: false, error: { kind: 'api', status: 409, code: 'HANDOVER_TARGET_UNAVAILABLE', details: { reason: 'not_working' } } }] },
    });
    await render(shell);
    m.click(inMore('Give the table to…'));
    await flush();
    m.click(row('Sara'));
    m.click(goBtn());
    await flush();
    expect(give()?.textContent).toContain("Sara isn't signed in now. Pick someone else.");
    expect(calls.filter((c) => c.name === 'handoverCandidates')).toHaveLength(2);
    expect(rows().map((r) => r.querySelector('b')?.textContent)).toEqual(['Hamza', 'Sara']);
    expect(row('Sara').getAttribute('aria-disabled')).toBe('true');
    expect(rows().some((r) => r.getAttribute('aria-checked') === 'true')).toBe(false);
  });

  it('[02a §8 Table sheet] Hand over: 409 TABLE_HANDOVER_PENDING → toast, the sheet closes', async () => {
    const { shell } = fakeShell({
      perms: ['take-order'],
      answers: { requestTableHandover: [{ ok: false, error: { kind: 'api', status: 409, code: 'TABLE_HANDOVER_PENDING', details: { alert_id: 'A0', to_staff_id: 'ST-HAM' } } }] },
    });
    await render(shell);
    m.click(inMore('Give the table to…'));
    await flush();
    m.click(row('Hamza'));
    m.click(goBtn());
    await flush();
    expect(shell.toasts.current()?.text).toBe('A handover is already waiting for an answer');
    expect(give()).toBeNull();
  });

  it('[02a §8 Table sheet] a failed handover-candidates read shows an error with Try again, never "Loading…" forever (review #166)', async () => {
    const { shell, calls } = fakeShell({ perms: ['take-order'], candidatesFail: 1 });
    await render(shell);
    m.click(inMore('Give the table to…'));
    await flush();
    expect(give()!.textContent).toContain('That did not work. Try again.');
    expect(give()!.textContent).not.toContain('Loading');
    m.click(m.button('Try again', give()!));
    await flush();
    expect(calls.filter((c) => c.name === 'handoverCandidates')).toHaveLength(2);
    expect(rows().map((r) => r.querySelector('b')?.textContent)).toEqual(['Sara', 'Hamza', 'Muhammad']);
  });

  it('#129 a manager on another\'s table: "Bilal’s table · you are the manager"; no Me row; Give disabled until a Why chip; ForceMoveTable { reason }', async () => {
    const theirs = tile({ holder: { staff_id: 'ST-BIL', name: 'Bilal' } });
    const { shell, calls } = fakeShell({
      perms: ['take-order', 'force-release-table-lock'],
      tile: theirs,
      candidates: [[SARA, HAMZA]],
      answers: { forceMoveTable: [{ ok: true, data: { changed: true } }] },
    });
    await render(shell);
    m.click(inMore('Give the table to…'));
    await flush();
    const box = give()!;
    expect(box.querySelector('.dn-sh__t small')?.textContent).toBe('Bilal’s table · you are the manager');
    expect(box.textContent).toContain('Who takes F2 from Bilal?');
    expect(box.querySelector('.tk-hint')?.textContent).toBe('An unsent cart on Bilal’s tablet stays there as held — it is never lost.');
    expect(rows().map((r) => r.querySelector('b')?.textContent)).toEqual(['Sara', 'Hamza']);
    m.click(row('Sara'));
    expect(goBtn().disabled).toBe(true); // the Why is required (review H-5)
    m.click(m.button('Shift ended', box));
    expect(goBtn().disabled).toBe(false);
    m.click(m.button('Give F2 to Sara', box));
    await flush();
    expect(calls.find((c) => c.name === 'forceMoveTable')?.payload).toEqual({ table_id: 'TB2', seating_id: 'S2', to_staff_id: 'ST-SAR', reason: 'shift_ended' });
    expect(calls.some((c) => c.name === 'requestTableHandover')).toBe(false);
    expect(give()).toBeNull();
  });

  it('#129 an empty candidate list reads "Nobody else can take F2 now." with Give disabled (review H-14)', async () => {
    const { shell } = fakeShell({ perms: ['take-order'], candidates: [[]] });
    await render(shell);
    m.click(inMore('Give the table to…'));
    await flush();
    expect(give()!.textContent).toContain('Nobody else can take F2 now.');
    expect(goBtn().disabled).toBe(true);
    expect(dlg()).toBeNull();
  });
});
