import type { InventoryDayResponse } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flush, mount, type Mounted } from '../../../test/dom';
import type { HubResult } from '../../api/hub-admin';
import { setLanguage } from '../../i18n';
import type { Resolution } from '../staff/api';
import { ShellContext, type Shell } from '../staff/shell/hooks';
import type { LiveMessage } from '../staff/shell/live';
import type { InventoryApi } from './api';
import { InventoryScreen } from './InventoryScreen';
import { ALLOW, DAY_ID, dayView, fakeHub, KEEPER, lost, MANAGER, NOW, ok, refused, setValue, shellFor } from './test-fixtures';

// 08 v1.4.5 §8.4 (08e S-1b), tests #47 – #49: one entry, once, on its day (docs/design/08e/phase-2/).

let m: Mounted | null = null;
let listeners: ((x: LiveMessage) => void)[] = [];
beforeEach(() => {
  window.localStorage.clear();
  listeners = [];
});
afterEach(() => {
  m?.unmount();
  m = null;
  setLanguage('en');
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const live = { part: () => null as unknown, subscribe: (f: (x: LiveMessage) => void) => (listeners.push(f), () => (listeners = listeners.filter((x) => x !== f))) };
const say = async (x: unknown) => {
  act(() => [...listeners].forEach((f) => f(x as LiveMessage)));
  await flush();
};
const BILAL = (over: Record<string, unknown> = {}, perms: Record<string, Resolution> = MANAGER) => ({ ...shellFor(perms), live, ...over }) as unknown as Shell;
const IMRAN = (over: Record<string, unknown> = {}, perms: Record<string, Resolution> = MANAGER) => ({ ...shellFor(perms, 'S-IMRAN'), live, ...over }) as unknown as Shell;
async function render(api: InventoryApi, s: Shell = BILAL()) {
  m ??= mount();
  m.render(
    <ShellContext.Provider value={s}>
      <InventoryScreen api={api} />
    </ShellContext.Provider>,
  );
  await flush();
}
async function restart(api: InventoryApi, s?: Shell) {
  m!.unmount();
  m = null;
  await render(api, s);
}
const $ = (sel: string) => m!.container.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...m!.container.querySelectorAll<HTMLElement>(sel)];
const field = (name: string) => m!.container.querySelector<HTMLInputElement>(`[name="${name}"]`);
const btn = (label: string, within = '') => $$(`${within} button`).find((x) => (x.textContent ?? '').trim() === label) as HTMLButtonElement | undefined;
const press = (label: string, within = '') => {
  expect(btn(label, within), `button "${label}"`).toBeDefined();
  m!.click(btn(label, within)!);
};
const pick = (i: number, id: string) => {
  act(() => field(`search.${i}`)!.focus());
  m!.click($(`[data-picker="${i}"] [data-pick="${id}"]`));
};
const card = () => $('[data-entry]')?.textContent ?? null;
const no = () => $('[data-refused]')?.textContent ?? null;
const settled = () => $('.inv__settled')?.textContent ?? null;
const storedEntry = () => JSON.parse(window.localStorage.getItem('pos.inventory.entry.B1') ?? 'null') as { command_id: string; tries: number } | null;

type Kind = 'receive' | 'transfer' | 'waste';
const TITLE = { receive: 'Receive', transfer: 'Transfer in', waste: 'Waste' } as const;
const DONE = { receive: ok({ grn_id: 'G', lines: [] }), transfer: ok({ transfer_id: 'X', lines: [] }), waste: ok({ waste_id: 'W', qty_stock_units: 1, unit_cost: null }) } as const;
/** opens the form and types it: 2 kg beef, or 2400 g of the packet */
async function type(kind: Kind) {
  press(TITLE[kind]);
  await flush();
  pick(0, kind === 'transfer' ? 'TP1' : 'BEEF');
  setValue(field('qty.0'), '2');
  if (kind === 'transfer') setValue(field('from'), 'CK');
  if (kind === 'waste') press('Spoiled');
}
async function save(kind: Kind) {
  await type(kind);
  press('Save');
  await flush();
  await flush();
}
const NEXT = '01JDAY0000000000000000000E';
const nextDay = (over: Partial<InventoryDayResponse> = {}) => dayView({ business_day_id: NEXT, business_date: '2026-12-10', my_entries: [], closable_day: { business_day_id: DAY_ID, business_date: '2026-12-09' }, ...over });
const counted = (over: Partial<InventoryDayResponse> = {}): InventoryDayResponse => {
  const v = dayView({ day_state: 'closed', ...over });
  return { ...v, a_items: v.a_items.map((a) => ({ ...a, count: a.count ?? { qty_stock_units: 5, is_estimated: false, counted_by_name: 'Bilal', counted_at: NOW } })) };
};
/** a hub that knows its days: null = the open one, else the closed default */
function days(open: () => InventoryDayResponse | null, all: Record<string, () => InventoryDayResponse | null>): Pick<InventoryApi, 'day'> & { asked: (string | null)[] } {
  const asked: (string | null)[] = [];
  return {
    asked,
    day: (id) => {
      asked.push(id);
      const v = id === null ? open() : (all[id]?.() ?? null);
      return Promise.resolve(v === null ? (refused(404, 'BUSINESS_DAY_NOT_FOUND', { business_day_id: id }) as never) : ok(v));
    },
  };
}
function held() {
  let answer: (r: HubResult<unknown>) => void = () => {};
  const p = new Promise<HubResult<unknown>>((r) => (answer = r));
  return { p: p as never, answer: async (r: HubResult<unknown>) => (answer(r), await flush()) };
}

describe('[08 #47] the entry is stored first and settled once (S1b-6 – S1b-8a)', () => {
  for (const kind of ['receive', 'transfer', 'waste'] as const) {
    it(`[08 #47; S1b-6; S1b-8] ${kind}: no answer → the card; its own button opens nothing, another kind takes typing; "Try again" is the same command and payload`, async () => {
      const hub = fakeHub({ [kind]: [lost, DONE[kind]] });
      await render(hub.api);
      await save(kind);
      expect($('.inv-form')).toBeNull();
      expect(card()).toContain('Not confirmed yet');
      expect(card()).toContain('· Bilal · 10:10 PM');
      expect($('.inv-un__at')?.textContent).toBe('10:10 PM'); // QA P2-09: kept on one line (inventory-kit.test.ts)
      expect(card()).toContain('Do not enter it again, here or on another tablet.');
      expect(card()).toContain('as the hub has it:');
      press(TITLE[kind]);
      expect($('.inv-form')).toBeNull();
      expect(card()).toContain('Finish the entry above first.');
      const other: Kind = kind === 'waste' ? 'receive' : 'waste';
      await type(other);
      expect(btn('Save', '.inv-form')!.disabled).toBe(true);
      expect($('.inv-ft')!.textContent).toContain('Finish the entry above first.');
      press('Try again');
      await flush();
      expect(card()).toBeNull();
      expect(settled()).toContain('Saved: ');
      expect(field('qty.0')!.value).toBe('2');
      expect(btn('Save', '.inv-form')!.disabled).toBe(false);
      const [a, b] = hub.calls.filter((c) => c.m === kind);
      expect(b).toEqual(a);
    });
  }

  it('[08 #47; S1b-6] the entry is on the device before the request; a double tap is one send', async () => {
    const h = held();
    let sends = 0;
    let before: unknown = null;
    await render({ ...fakeHub().api, receive: () => ((before = storedEntry()), (sends += 1), h.p) });
    await type('receive');
    act(() => {
      btn('Save', '.inv-form')!.click();
      btn('Save', '.inv-form')!.click();
    });
    expect(sends).toBe(1);
    expect(before).toMatchObject({ cmd: 'receive', payload: { expected_open_day_id: DAY_ID } });
    expect(card()).toBeNull(); // still sending: no card
    await h.answer(DONE.receive);
    expect(storedEntry()).toBeNull();
  });

  it('[QA P9-21] the second of a double tap on Save falls on nothing of the page that comes', async () => {
    delete document.body.dataset['held'];
    const h = held();
    await render({ ...fakeHub().api, receive: () => h.p });
    await type('receive');
    press('Save');
    expect(document.body.dataset['held']).toBeUndefined();
    await h.answer(DONE.receive);
    expect(document.body.dataset['held']).toBe('');
  });

  it('[08 #47; S1b-6] a late first reply never ends a newer entry', async () => {
    const h = held();
    await render({ ...fakeHub().api, receive: () => h.p });
    await type('receive');
    press('Save');
    const hub = fakeHub({ receive: [DONE.receive], waste: [lost] });
    await restart(hub.api);
    press('Try again'); // the app was started again while the first request still ran
    await flush();
    await save('waste');
    const newer = storedEntry()!.command_id;
    await h.answer(refused(422, 'INVENTORY_ITEM_NOT_TRACKED'));
    expect(storedEntry()!.command_id).toBe(newer);
    expect(card()).toContain('Waste · Beef 2 kg');
  });

  it('[08 #47; S1b-7] 5xx, 401, 403, 426, an unprovisioned hub, no session and a refusal of the client itself keep it; 409, 422 and "already used" end it', async () => {
    const api = (status: number, code = 'X', details = {}) => refused(status, code, details);
    for (const a of [lost, api(500), api(503), api(401), api(403, 'PERMISSION_DENIED'), api(426, 'CLIENT_OUTDATED'), api(409, 'HUB_NOT_PROVISIONED'), api(0, 'CLIENT_SESSION_WITHOUT_ACTOR'), { ok: false, error: { kind: 'signed_out' } } as never]) {
      await render(fakeHub({ receive: [a] }).api);
      await save('receive');
      expect(storedEntry(), JSON.stringify(a)).not.toBeNull();
      expect(card()).toContain('Not confirmed yet');
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
    for (const a of [api(409, 'INVENTORY_ENTRY_REVERSED'), api(422, 'INVENTORY_ITEM_NOT_TRACKED')]) {
      await render(fakeHub({ receive: [a] }).api);
      await save('receive');
      expect(storedEntry()).toBeNull();
      expect(field('qty.0')!.value).toBe('2'); // the form as it was, with the hub's line
      expect($('.inv-ft .inv__msg')).not.toBeNull();
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
    // after a new pairing the hub says the id is used: it has the entry
    await render(fakeHub({ reverse: [lost, api(400, 'VALIDATION_FAILED', { issues: [{ path: 'command_id', message: 'command_id already used' }] })] }).api);
    m!.click($('.inv__undo'));
    setValue(field('undo-note'), 'wrong');
    press('Undo', '.inv-dlg');
    await flush();
    expect($('.inv-dlg')).toBeNull();
    expect(card()).toContain('Undo entry · Paye 18.5 kg · Bilal');
    m!.click($('.inv__undo')); // the same entry: nothing opens
    expect($('.inv-dlg')).toBeNull();
    press('Try again');
    await flush();
    expect([card(), settled()]).toEqual([null, 'Saved: Undo entry · Paye 18.5 kg']);
  });

  it('[08 #47; S1b-7; S19] the hub says the entry is already undone: the day is read again and the entry goes from the list (QA P2-07)', async () => {
    for (const first of [[], [lost]]) {
      const after = dayView({ my_entries: [] });
      const hub = fakeHub({ reverse: [...first, refused(409, 'INVENTORY_ENTRY_REVERSED', { event_id: 'EV-GRN' })] });
      let undone = false;
      await render({ ...hub.api, day: () => Promise.resolve(ok(undone ? after : dayView())) });
      m!.click($('.inv__undo'));
      setValue(field('undo-note'), 'wrong');
      undone = first.length === 0; // undone on another tablet meanwhile
      press('Undo', '.inv-dlg');
      await flush();
      if (first.length > 0) {
        undone = true;
        press('Try again');
        await flush();
      }
      expect($('.inv-dlg')).not.toBeNull(); // the box stays and says why
      press('Cancel', '.inv-dlg');
      expect($$('.inv__entry')).toEqual([]);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('[08 #47; S1b-8] in Urdu the card names the entry, it does not order it: pictures 6 and 8b (QA P2-08)', async () => {
    setLanguage('ur');
    const NAMED = { receive: 'مال وصول', transfer: 'ٹرانسفر آمد', waste: 'ضائع', count: 'گنتی', reverse: 'اندراج کی واپسی', close: 'شیٹ کی بندش' };
    for (const [cmd, name] of Object.entries(NAMED)) {
      window.localStorage.setItem('pos.inventory.entry.B1', JSON.stringify({ command_id: 'C1', cmd, payload: {}, day: { id: DAY_ID, date: '2026-12-09' }, open: null, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'BEEF', name: 'Beef', qty: '2 kg' }], draft: { key: 'k', form: null, counts: {} } }));
      await render(fakeHub().api);
      expect($('.inv-un__w')!.textContent!.split(' · ')[0], cmd).toBe(name);
      m!.unmount();
      m = null;
    }
  });

  it('[08 #47; S1b-8; S1a-8] a new send takes the "Saved" of the one before away: never under "Not confirmed yet" (QA P2-11)', async () => {
    await render(fakeHub({ waste: [DONE.waste], reverse: [lost] }).api);
    await save('waste');
    expect($$('.inv__msg').map((x) => x.textContent)).toEqual(['Saved']);
    m!.click($('.inv__undo'));
    setValue(field('undo-note'), 'wrong');
    press('Undo', '.inv-dlg');
    await flush();
    expect(card()).toContain('Not confirmed yet');
    expect($$('.inv__msg').map((x) => x.textContent)).toEqual([]);
  });

  it('[08 #47] two equal deliveries, the first answer lost: the second cannot be sent until the first is settled; then both exist', async () => {
    const hub = fakeHub({ receive: [lost, DONE.receive, DONE.receive] });
    await render(hub.api);
    await save('receive');
    press('Receive');
    expect($('.inv-form')).toBeNull();
    press('Try again');
    await flush();
    await save('receive');
    const ids = hub.ids('receive');
    expect([ids.length, new Set(ids).size]).toEqual([3, 2]);
  });

  it('[08 #47; S19] a confirmed large quantity, lost, restarted and tried again is one entry with its confirm', async () => {
    const large = refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'BEEF', qty_stock_units: 2_000, max_seen: 100 });
    const hub = fakeHub({ receive: [large, lost, DONE.receive] });
    await render(hub.api);
    await save('receive');
    expect(storedEntry()).toBeNull(); // "not saved": the question is asked
    press('Yes, save it');
    await flush();
    await restart(hub.api);
    press('Try again');
    await flush();
    const ids = hub.ids('receive');
    expect([ids[0] === ids[1], ids[1] === ids[2]]).toEqual([false, true]);
    expect(hub.sent('receive')[2]).toMatchObject({ lines: [{ confirm_large: true }] });
    // refused as large only on "Try again": the form opens again under the question
    const two = fakeHub({ receive: [lost, large, DONE.receive] });
    await restart(two.api);
    await save('receive');
    press('Try again');
    await flush();
    press('Yes, save it');
    await flush();
    expect(two.sent('receive')[2]).toMatchObject({ lines: [{ confirm_large: true }] });
    expect($('.inv-form')).toBeNull();
  });

  it('[08 #47; S1b-8] another person tries again: stored → "Saved"; not saved → the line names the sender, whose form waits in the sender\'s drafts', async () => {
    const hub = fakeHub({ receive: [lost, DONE.receive, lost, refused(422, 'INVENTORY_ITEM_NOT_TRACKED')] });
    await render(hub.api);
    await save('receive');
    await render(hub.api, IMRAN());
    expect(card()).toContain('· Bilal ·');
    press('Try again');
    await flush();
    expect(settled()).toBe('Saved: Receive · Beef 2 kg');
    await render(hub.api);
    await save('receive');
    await render(hub.api, IMRAN());
    press('Try again');
    await flush();
    expect(settled()).toBe('Receive · Beef 2 kg: it was not saved. This item is not counted daily here. Bilal finds the form again after signing in.');
    expect($('.inv-form')).toBeNull();
    await render(hub.api);
    expect(field('qty.0')!.value).toBe('2');
  });

  it('[08 #47; S1b-8a] 5xx or 403 twice: "Look in the list" under "Try again"; "Checked" ends it; a sign-in problem says so', async () => {
    const day = dayView({ my_entries: [{ event_id: 'E1', type: 'GoodsReceived', summary: 'Imran: Beef 2000 g', reversible: true }, ...dayView().my_entries] });
    const hub = fakeHub({ day: [ok(day)], receive: [lost, refused(403, 'PERMISSION_DENIED'), refused(500, 'INTERNAL')] });
    await render(hub.api);
    await save('receive');
    press('Try again');
    await flush();
    expect($('.inv-un__n')!.textContent).toBe('You are not allowed to do this. Ask someone who is.');
    expect(card()).not.toContain('Look in the list');
    press('Try again');
    await flush();
    expect(card()).toContain('Look in the list');
    expect(card()).toContain('These are the receipts of 9 Dec:');
    expect($$('.inv-un__l li b > bdi[dir="ltr"]').map((x) => x.textContent)).toEqual(['Paye 18.5 kg', 'Beef 2 kg']); // picture 8d (QA P2-15): name, then figure, in Urdu too
    expect($$('.inv-un__l li').map((x) => x.textContent)).toEqual(['Paye 18.5 kg · Bilal', 'Beef 2 kg · Imran']); // QA P2-02: with their people, one's own too
    expect(card()).toContain('If it is in the list, it is saved. If not, enter it again.');
    expect(btn('Try again')).toBeDefined();
    press('Checked');
    await flush();
    expect(storedEntry()).toBeNull();
  });

  it('[08 #47; S1b-8a] the list of an Undo holds every kind: each entry says which it is, and whose (QA P2-02)', async () => {
    const day = dayView({ my_entries: [{ event_id: 'E1', type: 'WasteRecorded', summary: 'Imran: Beef 2000 g', reversible: true }, ...dayView().my_entries] });
    window.localStorage.setItem('pos.inventory.entry.B1', JSON.stringify({ command_id: 'C1', cmd: 'reverse', payload: { event_id: 'E1', note: 'n' }, day: { id: DAY_ID, date: '2026-12-09' }, open: null, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'E1', name: 'Beef 2 kg', qty: '' }], draft: { key: 'k', undo: null }, tries: 2 }));
    await render(fakeHub({ day: [ok(day)] }).api);
    expect($$('.inv-un__l li').map((x) => x.textContent)).toEqual(['PAYE-COOKED 14 pieces · Count · Bilal', 'Paye 18.5 kg · Received · Bilal', 'Beef 2 kg · Waste · Imran']);
  });

  it('[08 #47; S1b-8a] older than 6 days: only the list; not readable → no "Checked"; a day the hub does not know ends it; a person who sees only their own entries is told whom to ask', async () => {
    const hub = fakeHub({ receive: [lost] });
    await render(hub.api);
    await save('receive');
    const later = { clock: { nowMs: () => NOW + 7 * 86_400_000, utcOffsetMs: 0 } };
    await restart(hub.api, BILAL(later));
    expect(btn('Try again')).toBeUndefined();
    expect(btn('Checked')).toBeDefined();
    await restart({ ...hub.api, day: (id) => (id === null ? hub.api.day(null) : Promise.resolve(lost as never)) }, BILAL(later));
    expect(card()).toContain('The list could not be read.');
    expect(btn('Checked')).toBeUndefined();
    await restart(hub.api, IMRAN(later, KEEPER));
    expect(card()).toContain('Ask Bilal to look.');
    expect(btn('Checked')).toBeUndefined();
    await restart({ ...hub.api, ...days(() => nextDay(), {}) }, BILAL());
    expect(storedEntry()).toBeNull();
    expect($('.inv-ft .inv__msg')!.textContent).toBe('This business day was not found');
  });

  it('[08 #47; S1b-8a, S1b-10] the look card of an over day: "If not, " and the advice read as one sentence (QA P2-13)', async () => {
    const at = (cmd: string) => window.localStorage.setItem('pos.inventory.entry.B1', JSON.stringify({ command_id: 'C1', cmd, payload: {}, day: { id: DAY_ID, date: '2026-12-09' }, open: { id: DAY_ID, date: '2026-12-09' }, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, tries: 2, items: [{ id: 'PAYE', name: 'Paye', qty: '2 kg' }], draft: { key: 'k', form: null, counts: {}, before: {} } }));
    const sheet = { event_id: 'S', flag_summary: { over: 0, under: 0, ok: 1, unreliable: 0 }, out_of_date: false };
    const over = { ...fakeHub().api, ...days(() => nextDay({ closable_day: null }), { [DAY_ID]: () => dayView({ day_state: 'closed', sheet }) }) };
    at('receive');
    await render(over);
    await flush();
    expect(card()).toContain('If it is in the list, it is saved. If not, do not enter it. Ask the person who received it.');
    at('waste');
    await restart(over);
    await flush();
    expect(card()).toContain('If not, do not enter it. Ask the person who threw it away.');
    setLanguage('ur');
    await restart(over);
    await flush();
    expect(card()).toContain('اگر نہیں، تو نہ لکھیں۔');
  });

  it('[08 #47; S1b-6] a full store keeps the entry in the page\'s memory', async () => {
    const hub = fakeHub({ receive: [lost, DONE.receive] });
    await render(hub.api);
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith('pos.inventory.entry')) throw new Error('full');
      real.call(this, k, v);
    });
    await save('receive');
    expect(card()).toContain('Not confirmed yet');
    press('Try again');
    await flush();
    expect(new Set(hub.ids('receive')).size).toBe(1);
    expect(card()).toBeNull();
  });

  it('[08 #47; S1b-7] the answer comes after the screen was left: saved → the page open now says it and reads the day; not saved → the card stays, "Try again" says why', async () => {
    for (const [first, person] of [[DONE.receive, BILAL()], [refused(422, 'INVENTORY_ITEM_NOT_TRACKED'), BILAL()], [refused(422, 'INVENTORY_ITEM_NOT_TRACKED'), IMRAN()]] as const) {
      const h = held();
      await render({ ...fakeHub().api, receive: () => h.p });
      await type('receive');
      press('Save');
      const hub = fakeHub({ receive: [refused(422, 'INVENTORY_ITEM_NOT_TRACKED')] });
      await restart(hub.api, person);
      expect(card()).toContain('Not confirmed yet');
      const reads = hub.sent('day').length;
      await h.answer(first);
      if (first.ok) {
        expect([card(), settled()]).toEqual([null, 'Saved: Receive · Beef 2 kg']);
        expect(hub.sent('day').length).toBe(reads + 1);
      } else {
        expect(card()).toContain('Not confirmed yet');
        press('Try again');
        await flush();
        expect(card()).toBeNull();
        expect(m!.text()).toContain('This item is not counted daily here');
      }
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('[08 #47; S1b-6] a late answer of an earlier "Try again" does not open the form a second time', async () => {
    const h = held();
    const hub = fakeHub({ receive: [refused(422, 'INVENTORY_ITEM_NOT_TRACKED'), DONE.receive] });
    let n = 0;
    const api = { ...hub.api, receive: (p: never, id: string) => ((n += 1) === 1 ? Promise.resolve(lost as never) : n === 2 ? h.p : hub.api.receive(p, id)) };
    await render(api);
    await save('receive');
    press('Try again');
    await restart(api);
    press('Try again');
    await flush();
    press('Save', '.inv-form');
    await flush();
    expect($('.inv-form')).toBeNull();
    await h.answer(refused(422, 'INVENTORY_ITEM_NOT_TRACKED'));
    expect($('.inv-form')).toBeNull();
    press('Receive');
    await flush();
    expect(field('qty.0')).toBeNull();
  });

  it('[08 #47; S1b-7, S1b-9; S19] "Yes" of a large quantity waits for the open day as Save does', async () => {
    const h = held();
    let reads = 0;
    const hub = fakeHub({ receive: [refused(422, 'INVENTORY_LARGE_QUANTITY', { stock_item_id: 'BEEF', qty_stock_units: 2_000, max_seen: 100 }), DONE.receive] });
    await render({ ...hub.api, day: () => ((reads += 1) <= 2 ? Promise.resolve(ok(dayView())) : h.p) });
    await type('receive');
    press('Save');
    await flush();
    expect(btn('Yes, save it')!.disabled).toBe(true);
    await h.answer(ok(dayView()));
    press('Yes, save it');
    await flush();
    expect(hub.ids('receive')).toHaveLength(2);
  });

  it('[08 #47; S1a-4, S1b-7] a refused form comes back beside another one kept for the same action: neither is dropped', async () => {
    const hub = fakeHub({ receive: [lost, refused(422, 'INVENTORY_ITEM_NOT_TRACKED')] });
    const api = { ...hub.api, ...days(() => nextDay(), { [DAY_ID]: () => counted(), [NEXT]: () => nextDay() }) };
    await render(api);
    await type('receive');
    setValue(field('qty.0'), '7');
    press('Inventory', '.inv-bar');
    press("Count last night's day (9 Dec)");
    await flush();
    await save('receive');
    press('Back to today');
    await flush();
    press('Try again');
    await flush();
    expect(field('qty.0')!.value).toBe('2');
    press('Cancel');
    press('Receive');
    await flush();
    expect(field('qty.0')!.value).toBe('7');
  });

  it('[08 #47; S1b-8] a close of an earlier day settled from the card, that day not readable: one line says it, the shown day\'s page does not', async () => {
    for (const [answer, text] of [[refused(409, 'INVENTORY_COUNT_MISSING', { stock_item_ids: ['PAYE'] }), 'It was not saved'], [ok({}), 'Saved: Close sheet']] as const) {
      window.localStorage.setItem('pos.inventory.entry.B1', JSON.stringify({ command_id: 'C1', cmd: 'close', payload: { business_day_id: DAY_ID }, day: { id: DAY_ID, date: '2026-12-09' }, open: null, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [], draft: { key: 'k', form: null, counts: {}, before: {} }, tries: 0 }));
      const hub = fakeHub();
      await render({ ...hub.api, day: (id) => Promise.resolve(id === DAY_ID ? (lost as never) : ok(nextDay())) }, BILAL({ api: { command: () => Promise.resolve(answer), query: () => Promise.resolve(lost) } }));
      press('Try again');
      await flush();
      expect(settled()).toContain(text);
      expect($('.inv__closemsg')).toBeNull();
      expect($('.inv__count')).not.toBeNull();
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('[08 #47; S1b-8] sent from last night\'s page, refused for another person: the form waits on the entry\'s own day, where its person comes in', async () => {
    const hub = fakeHub({ receive: [lost, refused(422, 'INVENTORY_ITEM_NOT_TRACKED')] });
    const api = { ...hub.api, ...days(() => nextDay(), { [DAY_ID]: () => counted(), [NEXT]: () => nextDay() }) };
    await render(api);
    press("Count last night's day (9 Dec)");
    await flush();
    await save('receive');
    await restart(api, IMRAN());
    press('Try again');
    await flush();
    await restart(api);
    expect($('.inv-bar h1')!.textContent).toBe('Receive');
    expect(field('qty.0')!.value).toBe('2');
  });

  it('[08 #47; S1b-6; S1b-12] the leftover pair keeps its own ids and is off while an entry waits', async () => {
    const at = `pos.inventory.draft.B1.${DAY_ID}.S-BILAL.close`;
    const waste = { stage: 'cooked', business_day_id: DAY_ID, stock_item_id: 'PAYE-COOKED', unit_name: 'piece', qty_num: 4, qty_den: 1, reason: 'spoiled' };
    const count = { business_day_id: DAY_ID, entries: [{ stock_item_id: 'PAYE-COOKED', qty: { unit_name: 'piece', qty_num: 10, qty_den: 1 }, is_estimated: false }] };
    window.localStorage.setItem(at, JSON.stringify({ leftover: { stock_item_id: 'PAYE-COOKED', qty: '4', reason: 'spoiled', note: '', sent: { waste, count } }, kept: {}, confirmAfter: false }));
    window.localStorage.setItem(`${at}.pending`, JSON.stringify({ [`waste:${JSON.stringify(waste)}`]: 'W-OLD', [`count:${JSON.stringify(count)}`]: 'C-OLD' }));
    window.localStorage.setItem('pos.inventory.entry.B1', JSON.stringify({ command_id: 'E1', cmd: 'reverse', payload: { event_id: 'X', note: 'n' }, day: { id: DAY_ID, date: '2026-12-09' }, open: null, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'X', name: 'Beef 2 kg', qty: '' }], draft: { key: 'k', form: null, counts: {}, before: {} }, tries: 0 }));
    const hub = fakeHub({ day: [ok(dayView({ day_state: 'closed' }))] });
    await render(hub.api);
    const go = () => $('.inv-dlg .btn--primary') as HTMLButtonElement;
    expect(go().disabled).toBe(true);
    press('Try again');
    await flush();
    expect(go().disabled).toBe(false);
    m!.click(go());
    await flush();
    await flush();
    expect([hub.ids('waste'), hub.ids('count')]).toEqual([['W-OLD'], ['C-OLD']]);
  });
});

describe('[08 #48] the day of a move (S1b-9, S1b-10)', () => {
  it('[08 #48; S1b-9] from an earlier day\'s page the form takes the open day, says it and sends it; Save is off until it is known', async () => {
    const h = held();
    const hub = fakeHub();
    let n = 0;
    await render({ ...hub.api, day: () => ((n += 1) === 1 ? Promise.resolve(ok(counted())) : h.p) });
    await type('receive');
    expect(btn('Save', '.inv-form')!.disabled).toBe(true);
    expect($('.inv-bar')!.textContent).not.toContain('For ');
    await h.answer(ok(nextDay()));
    expect($('.inv-bar')!.textContent).toContain('For 10 Dec');
    press('Save');
    await flush();
    expect(hub.sent('receive')).toEqual([{ expected_open_day_id: NEXT, lines: [{ stock_item_id: 'BEEF', unit_name: 'kg', qty_num: 2, qty_den: 1 }] }]);
  });

  it('15 v0.3 O-20: goods nobody ordered, saved from an earlier day\'s page: the open day is said, and the order made afterwards', async () => {
    const h = held();
    const hub = fakeHub({ receive: [ok({ grn_id: 'G1', lines: [], after_order_no: 7 })] });
    let n = 0;
    await render({ ...hub.api, day: () => ((n += 1) === 1 ? Promise.resolve(ok(counted())) : h.p) });
    await type('receive');
    await h.answer(ok(nextDay()));
    press('Save');
    await flush();
    expect($('.inv__msg')!.textContent!.replace(/[\u2066-\u2069]/g, '')).toBe('Saved on the open day. Order 7, made afterwards. Rate not confirmed: Beef. Add it under Deliveries.');
  });

  it('[08 #48; S1b-9] no day open → "Start the day first", Save off, the first day that opens is taken; no answer → the hub line and "Try again"', async () => {
    let open: InventoryDayResponse | null = null;
    const hub = fakeHub();
    const d = days(() => open ?? counted(), { [DAY_ID]: () => counted() });
    await render({ ...hub.api, ...d });
    await type('receive');
    expect($('.inv-ft')!.textContent).toContain('Start the day first');
    expect(btn('Save', '.inv-form')!.disabled).toBe(true);
    open = nextDay();
    await say({ kind: 'event', event: { event_type: 'BusinessDayOpened' } });
    expect($('.inv-bar')!.textContent).toContain('For 10 Dec');
    expect(btn('Save', '.inv-form')!.disabled).toBe(false);

    window.localStorage.clear();
    let answer: 'lost' | 'ok' = 'lost';
    let first = true;
    await restart({ ...hub.api, day: () => (first ? ((first = false), Promise.resolve(ok(nextDay()))) : Promise.resolve(answer === 'lost' ? (lost as never) : ok(nextDay()))) });
    await type('receive');
    expect($('.inv-ft')!.textContent).toContain("Can't reach the hub. Save is off");
    answer = 'ok';
    press('Try again', '.inv-ft');
    await flush();
    expect(btn('Save', '.inv-form')!.disabled).toBe(false);
  });

  it('[08 #48; S1b-9] a day that opens under an open form: not sent, the advice, "Go to today" carries nothing over; the page does not move by itself', async () => {
    for (const how of ['focus', 'event', 'reconnect'] as const) {
      let open = dayView();
      const hub = fakeHub();
      await render({ ...hub.api, ...days(() => open, { [DAY_ID]: () => counted(), [NEXT]: () => nextDay() }) });
      await type('receive');
      open = nextDay();
      if (how === 'focus') {
        act(() => void window.dispatchEvent(new Event('focus')));
        await flush();
      } else await say(how === 'event' ? { kind: 'event', event: { event_type: 'BusinessDayOpened' } } : { kind: 'reconnect' });
      await flush();
      expect($('.inv-nd')!.textContent, how).toBe("A new day has started. This entry was for 9 Dec, so it was not saved.Enter it today only if it was not in last night's count.Go to today");
      expect(btn('Save', '.inv-form')!.disabled).toBe(true);
      expect($('.inv-bar')!.textContent).toContain('For 9 Dec');
      press('Go to today');
      await flush();
      expect($('.inv__day')!.textContent).toBe('Night count · 10 Dec');
      press('Receive');
      await flush();
      expect(field('qty.0')).toBeNull();
      expect(hub.sent('receive')).toEqual([]);
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('[08 #48; S1b-10] refused because another day is open: the notice, its advice changes after the count, it turns nothing off, outlives a restart and ends with "OK"', async () => {
    let open = dayView();
    let last = dayView({ day_state: 'closed' });
    const hub = fakeHub({ receive: [refused(409, 'INVENTORY_DAY_NOT_ALLOWED', { business_day_id: NEXT, reason: 'other_day_open' })] });
    const api = { ...hub.api, ...days(() => open, { [DAY_ID]: () => last, [NEXT]: () => nextDay() }) };
    await render(api);
    press('Receive');
    await flush();
    pick(0, 'PAYE');
    setValue(field('qty.0'), '2');
    setValue(field('pieces.0'), '9');
    open = nextDay(); // closed and opened on another tablet, not heard here
    press('Save');
    await flush();
    await flush();
    expect(storedEntry()).toBeNull();
    expect(no()).toBe('It was not savedReceive · Paye 2 kg · Bilal · 10:10 PMA new day has started. This entry was for 9 Dec.Count last night first.Count 9 DecOK');
    await restart(api);
    expect(no()).toContain('Count last night first.');
    setValue(field('count.BEEF'), '3');
    expect(($('.inv__save') as HTMLButtonElement).disabled).toBe(false);
    press('Count 9 Dec', '[data-refused]');
    await flush();
    expect($('.inv__day')!.textContent).toBe('Night count · 9 Dec · closed');
    // QA P2-10: on a phone the card fills the screen: the item to count comes into view, ready to type
    expect(document.activeElement?.getAttribute('name')).toBe('count.PAYE');
    setValue(field('count.PAYE'), '4');
    last = counted();
    m!.click($('.inv__save'));
    await flush();
    await flush();
    expect(no()).toContain("Enter it today only if it was not in last night's count.");
    press('OK', '[data-refused]');
    expect(no()).toBeNull();
  });

  it('[08 #48; S1b-9, S1b-10] "Try again" after the day changed: stored → its result; else the notice, also with no day open; the total is the entry\'s day\'s', async () => {
    let open: InventoryDayResponse | null = dayView();
    const last = counted();
    last.a_items[1]!.received = 7_000;
    const d = days(() => open ?? last, { [DAY_ID]: () => last, [NEXT]: () => nextDay() });
    const hub = fakeHub({ receive: [lost, DONE.receive, lost, refused(409, 'BUSINESS_DAY_NOT_OPEN')] });
    await render({ ...hub.api, ...d });
    await save('receive');
    open = nextDay();
    await restart({ ...hub.api, ...d });
    expect($('.inv__day')!.textContent).toBe('Night count · 10 Dec');
    expect($('.inv-un__t')!.textContent).toBe('Beef received on 9 Dec, as the hub has it: 7 kg');
    press('Try again');
    await flush();
    expect(settled()).toBe('Saved: Receive · Beef 2 kg');
    open = dayView();
    await restart({ ...hub.api, ...d });
    await save('receive');
    open = null;
    press('Try again');
    await flush();
    await flush();
    expect(no()).toContain('The day is closed. This entry was for 9 Dec.');
    expect(no()).toContain("Enter it when the new day starts, only if it was not in last night's count.");
  });

  it('[08 #48; S1b-10] no day open: "last night" is the last day only; an older one is named (QA P2-04)', async () => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify({ command_id: 'E', cmd: 'receive', day: { id: DAY_ID, date: '2026-12-09' }, closed: true, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'PAYE', name: 'Paye', qty: '2 kg' }] }));
    const advice = () => $('.inv-un__a')!.textContent;
    const after = counted({ business_day_id: NEXT, business_date: '2026-12-10' });
    await render({ ...fakeHub().api, ...days(() => after, { [DAY_ID]: () => counted() }) });
    expect(advice()).toBe('Enter it when the new day starts, only if it was not in the count of 9 Dec.');
    // the last day has its sheet: the hub names no day, so neither does "last night"
    await restart({ ...fakeHub().api, ...days(() => null, { [DAY_ID]: () => counted() }) });
    expect(advice()).toBe('Enter it when the new day starts, only if it was not in the count of 9 Dec.');
    await restart({ ...fakeHub().api, ...days(() => counted(), { [DAY_ID]: () => counted() }) });
    expect(advice()).toBe("Enter it when the new day starts, only if it was not in last night's count.");
  });

  it('[08 #48; S1b-10; Dp-21] a closed day\'s count left open while days go by: "last night" goes to the newer day, this one is named (QA P2-06)', async () => {
    const help = () => $$('.inv__count .inv-hint--b').map((x) => x.textContent);
    const last = dayView({ day_state: 'closed', closable_day: null });
    let open: InventoryDayResponse = nextDay({ closable_day: { business_day_id: DAY_ID, business_date: '2026-12-09' } });
    const d = days(() => open, { [DAY_ID]: () => last });
    await render({ ...fakeHub().api, ...d });
    press("Count last night's day (9 Dec)");
    await flush();
    expect(help()).toEqual(["Enter last night's count"]);
    open = nextDay({ day_state: 'closed', closable_day: null });
    await say({ kind: 'event', event: { event_type: 'BusinessDayClosed' } });
    expect(help()).toEqual(['Enter the count of 9 Dec']);
    open = dayView({ business_day_id: 'DAY-11', business_date: '2026-12-11', closable_day: { business_day_id: NEXT, business_date: '2026-12-10' } });
    await say({ kind: 'event', event: { event_type: 'BusinessDayOpened' } });
    expect($('.inv__day')!.textContent).toBe('Night count · 9 Dec · closed');
    // ⚠️ 08 v1.4.6 E3-15 (QA P3-04): with a new day started the late line stands in place of the help
    expect($('.inv__late')!.textContent).toBe('A new day has started, so this count is taken as an estimate. Next time count before Start day.');
    expect(help()).toEqual([]);
  });

  it('[08 #48; S1b-10] the advice: a waste says the opposite; a sheeted day or a failed read → "Not sure?"; an older day is named', async () => {
    const at = (cmd: string, date = '2026-12-09') => window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify({ command_id: 'E', cmd, day: { id: DAY_ID, date }, closed: false, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'PAYE', name: 'Paye', qty: '2 kg' }] }));
    const api = (v: InventoryDayResponse | null) => ({ ...fakeHub().api, ...days(() => nextDay({ closable_day: null }), { [DAY_ID]: () => v }) });
    const advice = () => $('.inv-un__a')!.textContent;
    at('waste');
    await render(api(counted()));
    expect(advice()).toBe("Enter it today only if the food was still in last night's count.");
    expect($('.inv-un__a b')!.textContent).toBe('was');
    const sheet = { event_id: 'S', flag_summary: { over: 0, under: 0, ok: 1, unreliable: 0 }, out_of_date: false };
    await restart(api(dayView({ day_state: 'closed', sheet })));
    expect(advice()).toBe('Not sure? Do not enter it. Ask the person who threw it away.');
    at('receive', '2026-12-05');
    await restart(api(null));
    expect(advice()).toBe('Not sure? Do not enter it. Ask the person who received it.');
    await restart(api(counted({ business_date: '2026-12-05' })));
    expect(advice()).toBe('Enter it today only if it was not in the count of 5 Dec.');
  });

  it('[08 #48; S1b-9] a draft of v1.4.4 without a day counts as the day in its key', async () => {
    const line = { stock_item_id: 'BEEF', unit: 'kg', qty: '2', pieces: '', price: '' };
    window.localStorage.setItem(`pos.inventory.draft.B1.${DAY_ID}.S-BILAL`, JSON.stringify({ counts: {}, form: { kind: 'receive', supplier: '', lines: [line] }, undo: null, kept: {} }));
    const hub = fakeHub();
    await render({ ...hub.api, day: (id) => Promise.resolve(ok(id === null && asked++ > 0 ? nextDay() : counted())) });
    await flush();
    expect($('.inv-nd')!.textContent).toContain('This entry was for 9 Dec');
  });
  let asked = 0;

  it('[08 #48; S1b-10] counted meanwhile on another tablet: the page reads that day, and the card gives way to the advice, also after "Back to today" (QA P2-12)', async () => {
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify({ command_id: 'E', cmd: 'receive', day: { id: DAY_ID, date: '2026-12-09' }, closed: false, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'PAYE', name: 'Paye', qty: '2 kg' }] }));
    let last = dayView({ day_state: 'closed' });
    await render({ ...fakeHub().api, ...days(() => nextDay(), { [DAY_ID]: () => last }) });
    await flush();
    expect(no()).toContain('Count last night first.');
    last = counted(); // on another tablet
    press('Count 9 Dec', '[data-refused]');
    await flush();
    expect(no()).toContain("Enter it today only if it was not in last night's count.");
    press('Back to today');
    await flush();
    expect(no()).toContain("Enter it today only if it was not in last night's count.");
  });

  it('[08 #48; S1b-10] opening the earlier day shows its count, not the move form left open there', async () => {
    const line = { stock_item_id: 'BEEF', unit: 'kg', qty: '2', pieces: '', price: '' };
    const at = `pos.inventory.draft.B1.${DAY_ID}.S-BILAL`;
    window.localStorage.setItem(at, JSON.stringify({ counts: {}, form: { kind: 'receive', day: { id: DAY_ID, date: '2026-12-09' }, supplier: '', lines: [line] }, undo: null, kept: {} }));
    window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify({ command_id: 'E', cmd: 'receive', day: { id: DAY_ID, date: '2026-12-09' }, closed: false, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'PAYE', name: 'Paye', qty: '2 kg' }] }));
    await render({ ...fakeHub().api, ...days(() => nextDay(), { [DAY_ID]: () => dayView({ day_state: 'closed' }) }) });
    press('Count 9 Dec', '[data-refused]');
    await flush();
    expect($('.inv-form')).toBeNull();
    expect(field('count.PAYE')).not.toBeNull();
    expect(JSON.parse(window.localStorage.getItem(at)!)).toMatchObject({ form: null, kept: { receive: { lines: [line] } } });
  });
});

describe('[08 #49] a lost count is never sent again (S1b-11)', () => {
  const beef = (over: object, view: Partial<InventoryDayResponse> = {}) => {
    const v = dayView(view);
    v.a_items[1]!.count = { qty_stock_units: 2_000, is_estimated: false, counted_by_name: 'Bilal', counted_at: NOW, ...over };
    return v;
  };
  async function loseCount(later: HubResult<unknown>[], s?: Shell) {
    const hub = fakeHub({ day: [ok(dayView()), ok(dayView()), ...(later as never[])], count: [lost] });
    await render(hub.api);
    setValue(field('count.BEEF'), '2');
    m!.click($('.inv__save'));
    await flush();
    await flush();
    expect(card()).toContain('Count · Beef · Bilal');
    expect(card()).toContain('nothing is sent again');
    expect(field('count.BEEF')!.value).toBe('2');
    if (s !== undefined) await render(hub.api, s);
    press('Check');
    await flush();
    return hub;
  }

  it('[08 #49] the hub has it → "Saved", the sent field is empty and nothing was sent twice; also when another person taps', async () => {
    for (const s of [undefined, IMRAN()]) {
      const hub = await loseCount([ok(beef({}))], s);
      expect(settled()).toBe('Saved: Count · Beef');
      expect(hub.ids('count')).toHaveLength(1);
      await render(hub.api);
      expect(field('count.BEEF')!.value).toBe('');
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
  });

  it('[08 #49] not stored, another quantity, another person, another Estimated, the count seen before → count it again; the field is emptied', async () => {
    const before = dayView().a_items[1]!.count!;
    for (const v of [dayView(), beef({ qty_stock_units: 1_900 }), beef({ counted_by_name: 'Imran' }), beef({ is_estimated: true }), beef({ counted_at: before.counted_at })]) {
      await loseCount([ok(v)]);
      expect(settled()).toBe('Not saved as you typed it. Count these again: Beef');
      expect(field('count.BEEF')!.value).toBe('');
      m!.unmount();
      m = null;
      window.localStorage.clear();
    }
    await loseCount([refused(404, 'BUSINESS_DAY_NOT_FOUND')]);
    expect(settled()).toContain('Count these again: Beef');
    expect(storedEntry()).toBeNull();
  });

  it('[08 #49] the day has its sheet meanwhile; no answer keeps the card; 403 twice shows the list; a number changed meanwhile stays', async () => {
    const sheet = { event_id: 'S', flag_summary: { over: 0, under: 0, ok: 1, unreliable: 0 }, out_of_date: false };
    await loseCount([ok(dayView({ day_state: 'closed', sheet }))]);
    expect(settled()).toBe('Beef: the count was not saved, and the day has its sheet.');
    m!.unmount();
    m = null;
    window.localStorage.clear();
    await loseCount([lost, lost, refused(403, 'PERMISSION_DENIED'), ok(dayView()), refused(403, 'PERMISSION_DENIED'), ok(dayView()), ok(beef({}))]);
    expect(card()).toContain('Not confirmed yet');
    press('Check');
    await flush();
    press('Check');
    await flush();
    expect(card()).toContain('These are the counts of 9 Dec:');
    setValue(field('count.BEEF'), '7');
    press('Check');
    await flush();
    expect(settled()).toBe('Saved: Count · Beef');
    expect(field('count.BEEF')!.value).toBe('7');
  });

  it('[08 #49; S1b-8a] "Checked" on a count empties the sent numbers: an old one is never saved again as a new count', async () => {
    await loseCount([refused(403, 'PERMISSION_DENIED'), ok(dayView()), refused(403, 'PERMISSION_DENIED'), ok(dayView())]);
    press('Check');
    await flush();
    press('Checked');
    await flush();
    expect([storedEntry(), field('count.BEEF')!.value]).toEqual([null, '']);
  });

  it('[08 #49; §3.3] 25 counts, the first group lost: the second is not sent, its numbers stay typed', async () => {
    const base = dayView().a_items[1]!;
    const items = Array.from({ length: 25 }, (_, i) => ({ ...base, stock_item_id: `I${i}`, name: `I${i}`, count: null, moves_after_count: false }));
    const view = dayView({ a_items: items, cooked_items: [] });
    const hub = fakeHub({ day: [ok(view)], count: [lost] });
    await render(hub.api);
    for (const it of items) setValue(field(`count.${it.stock_item_id}`), '1');
    m!.click($('.inv__save'));
    await flush();
    await flush();
    expect(hub.ids('count')).toHaveLength(1);
    expect(card()).toContain('Count · I0, I1 + 18 more · Bilal');
    press('Check');
    await flush();
    expect([field('count.I0')!.value, field('count.I19')!.value, field('count.I20')!.value]).toEqual(['', '', '1']);
  });

  it('[08 #49; S1b-6] signed out while the first group is sent: the second group is not sent, under nobody\'s name', async () => {
    const base = dayView().a_items[1]!;
    const items = Array.from({ length: 25 }, (_, i) => ({ ...base, stock_item_id: `I${i}`, name: `I${i}`, count: null, moves_after_count: false }));
    const h = held();
    let sent = 0;
    const api = { ...fakeHub({ day: [ok(dayView({ a_items: items, cooked_items: [] }))] }).api, count: () => ((sent += 1), h.p) };
    await render(api);
    for (const it of items) setValue(field(`count.${it.stock_item_id}`), '1');
    m!.click($('.inv__save'));
    m!.unmount();
    m = null;
    await h.answer(ok({ business_day_id: DAY_ID, entries: [] }));
    expect([sent, storedEntry()]).toEqual([1, null]);
    await render(api);
    expect([field('count.I0')!.value, field('count.I20')!.value]).toEqual(['', '1']);
  });
});

it('[08 #47; S1a-14] the card in Urdu: right words, names and numbers isolated', async () => {
  setLanguage('ur');
  await render(fakeHub({ day: [ok(dayView())] }).api, BILAL({}, { ...MANAGER, 'manage-stock': ALLOW }));
  window.localStorage.setItem('pos.inventory.refused.B1', JSON.stringify({ command_id: 'E', cmd: 'receive', day: { id: DAY_ID, date: '2026-12-08' }, closed: false, staff_id: 'S-BILAL', name: 'Bilal', at: NOW, items: [{ id: 'BEEF', name: 'Beef', qty: '2 kg' }] }));
  await restart(fakeHub({ day: [ok(counted())] }).api);
  expect(no()).toContain('یہ محفوظ نہیں ہوئی');
  expect($$('[data-refused] bdi').map((x) => x.textContent)).toContain('Beef 2 kg');
});
