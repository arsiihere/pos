import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import { setLanguage } from '../../../../i18n';
import { en, fill } from '../../../../i18n/en';
import { NeedsRow } from './FloorNeeds';
import type { MapTile } from '../contracts';
import { approvalsOf, needsYou, type MapAlertRow } from './filters';
import { faceText, FloorTile, tileFace, withYouRowText } from './FloorTile';

// ⚠️ 02a v1.1.14 §8 DN-G3 (lane U1b; frames Floor*, FloorRush*, FloorKiosk): one state word + one number per tile, by
// priority Late → Food ready → Paid · food coming → Bill asked → Food (clock time) → No order; Naan waiting = an amber
// flag; Needs you with the new rows; "Floor now" (DN-G18) with approvals as information only.

const ME = { staff_id: 'ST-ALI', name: 'Ali' };
const BILAL = { staff_id: 'ST-BILAL', name: 'Bilal' };
const NOW = 1_764_000_000_000; // a fixed hub time
const MIN = 60_000;
// 9:12 PM at UTC+5 (Asia/Karachi): 16:12 UTC on the day of NOW
const AT_912 = Date.UTC(2025, 10, 24, 16, 12);

function tile(over: Partial<MapTile> = {}): MapTile {
  return {
    table_id: 'G1',
    name: 'G1',
    seats: 4,
    archived: false,
    state: 'ORDERED',
    seating_id: 'S1',
    party_size: 4,
    primary_table_id: 'G1',
    joined_table_names: ['G1'],
    holder: ME,
    assignee: null,
    lock: null,
    opened_at: NOW - 20 * MIN,
    bill_requested_at: null,
    live_order_count: 1,
    reopened: false,
    check_printed_at: null,
    unserved_count: 0,
    food_pending: false,
    next_promise_ms: null,
    ready_lines: 0,
    late_min: null,
    held_orders: 0,
    ...over,
  };
}

const face = (over: Partial<MapTile>) => {
  const f = tileFace(tile(over), NOW, 5 * 3_600_000);
  return { kind: f.kind, word: f.word, n: f.number === null ? null : [f.number.label, f.number.value].filter((x) => x !== null).join(' '), naan: f.naan, held: f.held };
};

describe('[02a v1.1.14 DN-G3] tileFace: one state word + one number', () => {
  it('Food: the next promise as a clock time ("Cooking · Food 9:12 PM")', () => {
    expect(face({ next_promise_ms: AT_912 })).toEqual({ kind: 'promise', word: 'dn.st.ordered', n: 'Food 9:12 PM', naan: false, held: false });
    expect(face({ state: 'FOOD_ON_TABLE', next_promise_ms: AT_912 }).word).toBe('dn.st.eating');
  });

  it('Late beats everything: "Late · Late 6 min"', () => {
    expect(face({ late_min: 6, ready_lines: 3, next_promise_ms: AT_912 })).toEqual({ kind: 'late', word: 'dn.st.late', n: 'Late 6 min', naan: false, held: false });
    // a paid table still owed food that is late is late
    expect(face({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2, late_min: 4 }).kind).toBe('late');
  });

  // ⚠️ 02a v1.1.20 DN-57 (QA14-13 MAJOR): "Food ready" only for the kitchen's food at the Pass; the counter's
  // Ready-at-once lines (drinks) alone read "Drinks ready"
  // ⚠️ 02a v1.1.21 DN-64 (QA15-11): the counter's items (a Raita, a Kheer) are no drinks — the words never say "Drinks"
  it('[02a v1.1.21 DN-64] QA15-11: the counter\'s ready reads "Counter ready" / "Ready at the counter", never "Drinks"', () => {
    expect([en['dn.st.drinks_ready'], en['dn.prom.drinks_k']]).toEqual(['Counter ready', 'Ready at the counter']);
  });
  // ⚠️ 02a v1.1.22 DN-69 (QA16-2 / QA16-4 MAJOR, owner ruling 9 Dec): counter items alone never make a tile Ready — no
  // green, no "Ready · n", never under Food ready; "Counter ready" with the table's own number, after Bill asked / Paid
  it('[02a v1.1.22 DN-69] QA16-2: counter items ready alone → "Counter ready · Food 9:12 PM", never kind ready / "Ready · n"; QA16-4: Bill asked wins', () => {
    expect(face({ state: 'ORDERED', counter_ready_units: 2, next_promise_ms: AT_912 })).toEqual({ kind: 'promise', word: 'dn.st.drinks_ready', n: 'Food 9:12 PM', naan: false, held: false });
    expect(face({ state: 'FOOD_ON_TABLE', counter_ready_units: 1 })).toEqual({ kind: 'open', word: 'dn.st.drinks_ready', n: '20 min', naan: false, held: false });
    expect(face({ state: 'BILL_REQUESTED', bill_requested_at: NOW - 3 * MIN, counter_ready_units: 2 })).toMatchObject({ kind: 'bill', word: 'dn.st.bill' });
    expect(face({ state: 'ORDERED', bill_requested_at: NOW - 3 * MIN, counter_ready_units: 2 })).toMatchObject({ kind: 'bill', word: 'dn.st.bill' });
  });
  it('[02a v1.1.20 DN-57, QA14-13] kitchen food ready wins → "Food ready" with its own number', () => {
    expect(face({ state: 'ORDERED', ready_lines: 1, ready_units: 1, counter_ready_units: 2 })).toEqual({ kind: 'ready', word: 'dn.st.ready', n: 'Ready · 1', naan: false, held: false });
    expect(face({ state: 'ORDERED', counter_ready_units: 0, next_promise_ms: AT_912 }).word).toBe('dn.st.ordered');
  });

  it('Food ready: "Food ready · Ready · 3" (n = ready lines at the pass)', () => {
    expect(face({ state: 'FOOD_ON_TABLE', ready_lines: 3, next_promise_ms: AT_912 })).toEqual({ kind: 'ready', word: 'dn.st.ready', n: 'Ready · 3', naan: false, held: false });
  });

  it('[02a v1.1.18 DN-47] Paid · N coming (paidState: food_pending, n = unserved_count); paid with nothing owed = "Paid", no number', () => {
    expect(face({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 3 })).toEqual({ kind: 'food', word: 'dn.st.paid_n', n: null, naan: false, held: false });
    expect(tileFace(tile({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 3 }), NOW).vars).toEqual({ n: '3' });
    expect(face({ state: 'NEEDS_CLEANING' })).toEqual({ kind: 'none', word: 'dn.st.clean', n: null, naan: false, held: false }); // ⚠️ 02a v1.1.33 DN-100: "To clean"
  });

  it('Bill asked: "Bill 6 min"; it beats the food time', () => {
    expect(face({ state: 'BILL_REQUESTED', bill_requested_at: NOW - 6 * MIN, next_promise_ms: AT_912 })).toEqual({ kind: 'bill', word: 'dn.st.bill', n: 'Bill 6 min', naan: false, held: false });
  });

  it('Seated: "No order 4 min"; a free table: "4 seats"; a held round: the Naan waiting flag', () => {
    expect(face({ state: 'SEATED', opened_at: NOW - 4 * MIN, live_order_count: 0 })).toEqual({ kind: 'no_order', word: 'dn.st.seated', n: 'No order 4 min', naan: false, held: false });
    expect(face({ state: 'FREE', seating_id: null, holder: null, party_size: null, opened_at: null })).toEqual({ kind: 'free', word: 'dn.st.free', n: '4 seats', naan: false, held: false });
    expect(face({ state: 'FOOD_ON_TABLE', held_orders: 1 }).held).toBe(true);
    // ⚠️ 02a v1.1.17 DN-32: the naan flag only for a naan-after-karahi round
    expect(face({ state: 'FOOD_ON_TABLE', held_orders: 1, naan_held_orders: 1 }).naan).toBe(true);
    expect(face({ state: 'FREE', held_orders: 1 }).naan).toBe(false);
  });

  it('[02a v1.1.17 DN-31] (QA2 D2-17) a paid / to-clean table never reads "Bill asked", even with a stale ask', () => {
    expect(face({ state: 'NEEDS_CLEANING', bill_requested_at: NOW - 4 * MIN })).toEqual({ kind: 'none', word: 'dn.st.clean', n: null, naan: false, held: false });
    expect(face({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2, bill_requested_at: NOW - 4 * MIN }).kind).toBe('food');
  });

  it('[02a v1.1.17 DN-32] (QA2 D2-7 / D2-8) all served but a held round → "Eating · Held"; "Naan waiting" only for a naan-after-karahi round', () => {
    expect(face({ state: 'ORDERED', held_orders: 1, held_only: true, naan_held_orders: 0 })).toMatchObject({ word: 'dn.st.eating', naan: false, held: true });
    expect(face({ state: 'ORDERED', held_orders: 1, held_only: false, naan_held_orders: 1 })).toMatchObject({ word: 'dn.st.ordered', naan: true, held: true });
    expect(face({ state: 'FREE', held_orders: 1 })).toMatchObject({ naan: false, held: false });
  });

  it('[02a v1.1.17 DN-36] the Ready number counts dishes (ready_units), like the ready toast', () => {
    expect(face({ state: 'FOOD_ON_TABLE', ready_lines: 2, ready_units: 5 }).n).toBe('Ready · 5');
    expect(face({ state: 'FOOD_ON_TABLE', ready_lines: 2 }).n).toBe('Ready · 2');
  });

  it('an older tile without the DN-3 fields falls back to minutes open', () => {
    const old = tile();
    delete old.late_min;
    delete old.ready_lines;
    delete old.next_promise_ms;
    delete old.held_orders;
    expect(tileFace(old, NOW).number?.value).toBe('20 min');
  });
});

describe('[02a v1.1.14 DN-G3] FloorTile renders the face', () => {
  let m: Mounted;
  afterEach(() => {
    m.unmount();
    setLanguage('en');
  });
  const render = (over: Partial<MapTile>) => {
    m = mount();
    m.render(<FloorTile tile={tile(over)} staffId={ME.staff_id} nowMs={NOW} utcOffsetMs={5 * 3_600_000} onTap={() => {}} />);
    return m.container.querySelector<HTMLElement>('.dn-t')!;
  };

  it('ready: green tile, "Food ready", "Ready · 3"', () => {
    const el = render({ state: 'FOOD_ON_TABLE', ready_lines: 3 });
    expect(el.className).toContain('dn-t--ready');
    expect(el.querySelector('.dn-t__st')?.textContent).toBe('Food ready');
    expect(el.querySelector('.dn-t__n')?.textContent).toBe('Ready · 3');
  });

  it('late: red ring, "Late", "Late6 min"; promise: "Food9:12 PM"', () => {
    expect(render({ late_min: 6 }).className).toContain('dn-t--late');
    expect(m.container.querySelector('.dn-t__n')?.textContent).toBe('Late6 min');
    m.unmount();
    expect(render({ next_promise_ms: AT_912 }).querySelector('.dn-t__n')?.textContent).toBe('Food9:12 PM');
  });

  it('[02a v1.1.18 DN-47] Paid · 3 coming: dashed tile, one word line; "Paid" when all served; naan waiting chip in words', () => {
    const el = render({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 3 });
    expect(el.className).toContain('dn-t--food');
    expect(el.querySelector('.dn-t__st')?.textContent).toBe('Paid · 3 coming');
    expect(el.querySelector('.dn-t__n')).toBeNull();
    m.unmount();
    expect(render({ state: 'NEEDS_CLEANING' }).querySelector('.dn-t__st')?.textContent).toBe('To clean'); // ⚠️ 02a v1.1.33 DN-100
    m.unmount();
    const naan = render({ state: 'FOOD_ON_TABLE', held_orders: 1, naan_held_orders: 1, joined_table_names: ['F1', 'F2'] });
    expect(naan.querySelector('.dn-t__flag')?.textContent).toBe('Naan waiting');
    expect(naan.className).toContain('dn-t--wide');
    expect(naan.getAttribute('aria-label')).toContain('Naan waiting');
  });

  // ⚠️ 02a v1.1.21 DN-67 (QA15 NIT): a paid table whose face is Late / Food ready / Counter ready still says "Paid"
  it('[02a v1.1.21 DN-67] QA15 NIT: a paid tile led by Late / Ready carries a "Paid" chip; a refunded or unpaid tile none', () => {
    const late = render({ state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2, late_min: 4 });
    expect(late.querySelector('.dn-t__st')?.textContent).toBe('Late');
    expect(late.querySelector('[data-paid-mark]')?.textContent).toBe('Paid');
    expect(late.getAttribute('aria-label')).toContain('Paid');
    m.unmount();
    // ⚠️ 02a v1.1.22 DN-69: counter items never lead a face — a paid tile with them reads "Paid" itself
    expect(render({ state: 'NEEDS_CLEANING', counter_ready_units: 1 }).querySelector('.dn-t__st')?.textContent).toBe('To clean'); // ⚠️ 02a v1.1.33 DN-100
    m.unmount();
    expect(render({ state: 'NEEDS_CLEANING', ready_lines: 1, ready_units: 1, refunded: true }).querySelector('[data-paid-mark]')).toBeNull();
    m.unmount();
    expect(render({ state: 'ORDERED', late_min: 4 }).querySelector('[data-paid-mark]')).toBeNull();
    m.unmount();
    // the plain paid face keeps its one word, no second chip
    expect(render({ state: 'NEEDS_CLEANING' }).querySelector('[data-paid-mark]')).toBeNull();
  });

  it('Urdu: words in Urdu, numbers stay LTR and isolated', () => {
    setLanguage('ur');
    const el = render({ state: 'FOOD_ON_TABLE', ready_lines: 3 });
    expect(el.querySelector('.dn-t__st')?.textContent).toBe('کھانا تیار');
    expect(el.querySelector('.dn-t__n .num')?.getAttribute('dir')).toBe('ltr');
    expect(el.querySelector('.dn-t__n')?.textContent).toBe('تیار · 3');
  });

  it('a clock time is one LTR run, never split at its colon (Urdu read "PM 13:9")', () => {
    setLanguage('ur');
    const nums = [...render({ next_promise_ms: AT_912 }).querySelectorAll('.dn-t__n .num')].map((n) => n.textContent);
    expect(nums).toHaveLength(1);
    expect(nums[0]).toMatch(/^9:12/);
  });
});

describe('[02a v1.1.14 DN-G3, DN-4, DN-G18] Needs you rows from the tile numbers', () => {
  const base = (tiles: MapTile[], o: Partial<Parameters<typeof needsYou>[0]> = {}) =>
    needsYou({ tiles, staffId: ME.staff_id, role: 'taker', nowMs: NOW, calls: [], ...o });

  it('taker: Food ready → late → naan waiting → Bill asked → Paid · food coming; one row per seating', () => {
    const tiles = [
      tile({ table_id: 'G4', name: 'G4', joined_table_names: ['G4'], seating_id: 'S4', state: 'BILL_REQUESTED', bill_requested_at: NOW - 6 * MIN }),
      tile({ table_id: 'G9', name: 'G9', joined_table_names: ['G9'], seating_id: 'S9', state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2 }),
      tile({ table_id: 'F1', name: 'F1', joined_table_names: ['F1', 'F2'], seating_id: 'S12', state: 'FOOD_ON_TABLE', held_orders: 1, naan_held_orders: 1, next_promise_ms: NOW + 2 * MIN }),
      tile({ table_id: 'F2', name: 'F2', joined_table_names: ['F1', 'F2'], seating_id: 'S12', state: 'FOOD_ON_TABLE', held_orders: 1, naan_held_orders: 1, next_promise_ms: NOW + 2 * MIN }),
      tile({ table_id: 'F3', name: 'F3', joined_table_names: ['F3'], seating_id: 'S3', late_min: 6, next_promise_ms: NOW - 6 * MIN }),
      tile({ table_id: 'G2', name: 'G2', joined_table_names: ['G2'], seating_id: 'S2', state: 'FOOD_ON_TABLE', ready_lines: 3 }),
      // not mine: never listed for the taker
      tile({ table_id: 'G7', name: 'G7', joined_table_names: ['G7'], seating_id: 'S7', holder: BILAL, ready_lines: 2 }),
      // naan far from due: not yet
      tile({ table_id: 'G8', name: 'G8', joined_table_names: ['G8'], seating_id: 'S8', held_orders: 1, naan_held_orders: 1, next_promise_ms: NOW + 20 * MIN }),
    ];
    const items = base(tiles);
    expect(items.map((i) => `${i.name}:${i.kind}`)).toEqual(['G2:ready', 'F3:late', 'F1 + F2:naan', 'G4:bill', 'G9:clean']);
    expect(items[0]!.count).toBe(3);
    // the paid seating's one row (QA7-23) reads Paid · food coming while food is pending
    expect(items[4]).toMatchObject({ food: true, count: 2 });
    const served = base([{ ...tiles[1]!, food_pending: false, unserved_count: 0 }]);
    expect(served.map((i) => [i.kind, i.food])).toEqual([['clean', undefined]]);
  });

  it('[02a v1.1.18 DN-47] the paid row renders "Paid · 2 coming", then "To clean"', () => {
    const paid = tile({ table_id: 'G9', name: 'G9', joined_table_names: ['G9'], seating_id: 'S9', state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2 });
    const m = mount();
    const [row] = base([paid]);
    m.render(<NeedsRow item={row!} asOf={null} onOpen={() => {}} />);
    expect(m.container.querySelector('[data-kind="clean"]')?.textContent).toContain(fill(en['dn.st.paid_n'], { n: '2' })); // ⚠️ 02a v1.1.18 DN-47
    m.unmount();
    const m2 = mount();
    m2.render(<NeedsRow item={base([{ ...paid, food_pending: false, unserved_count: 0 }])[0]!} asOf={null} onOpen={() => {}} />);
    expect(m2.container.querySelector('[data-kind="clean"]')?.textContent).toContain(en['dn.st.clean']);
    m2.unmount();
  });

  // ⚠️ 02a v1.1.30 DN-93 (QA22-5): after a hand-over the tile reads "With you · serve now"; Needs you said "Paid · 3 coming"
  it('[02a v1.1.30 DN-93] QA22-5: the paid row after a hand-over reads the tile\'s face, in English and in Urdu', () => {
    const t7 = tile({ table_id: 'T7', name: 'T7', joined_table_names: ['T7'], seating_id: 'S7', state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 3, handed_units: 3 });
    const face = tileFace(t7, NOW);
    const words = (f: typeof face) => `${fill(en[f.word], f.vars ?? {})} · ${f.number?.value ?? ''}`;
    expect(words(face)).toBe('With you · serve now');
    const m = mount();
    m.render(<NeedsRow item={base([t7])[0]!} asOf={null} onOpen={() => {}} />);
    expect(m.container.querySelector('[data-kind="with_you"] b')?.textContent).toBe('With you · serve now'); // ⚠️ 02a v1.1.32 DN-97: its own kind
    m.unmount();
    const row = base([t7])[0]!; // built in English: the row's words follow the language it is shown in
    setLanguage('ur');
    const m2 = mount();
    m2.render(<NeedsRow item={row} asOf={null} onOpen={() => {}} />);
    try {
      expect(m2.container.querySelector('[data-kind="with_you"] b')?.textContent).toBe('آپ کے پاس · ابھی پیش کریں');
    } finally {
      m2.unmount();
      setLanguage('en');
    }
  });

  // ⚠️ 02a v1.1.32 DN-97 (QA24-4 MINOR): T1 (23:37) read "With you · serve now" on its tile and Needs you said "All your
  // tables are fine"; T3 (23:57) "With you · 2 rounds cooking" was missing from the list. Needs you IS the tile's face.
  it('[02a v1.1.32 DN-97, QA24-4] every seating\'s Needs-you food row is its tile\'s face — kind and words — for an open bill and a paid one, for every role that looks at it', () => {
    const seat = (id: string, o: Partial<MapTile>) => tile({ table_id: id, name: id, joined_table_names: [id], seating_id: `S-${id}`, ...o });
    const tiles = [
      seat('T1', { state: 'FOOD_ON_TABLE', handed_units: 2, cooking_rounds: 0 }), // 23:37: With you · serve now
      seat('T3', { state: 'ORDERED', handed_units: 7, cooking_rounds: 2, next_promise_ms: NOW + 5 * MIN }), // 23:57
      seat('T2', { state: 'ORDERED', ready_units: 1, ready_lines: 1, next_promise_ms: NOW + 5 * MIN }), // Food ready
      seat('T4', { state: 'ORDERED', late_min: 4, late_promise_ms: NOW - 4 * MIN, next_promise_ms: NOW - 4 * MIN }), // Late
      seat('T5', { state: 'ORDERED', next_promise_ms: NOW + 9 * MIN }), // cooking: no row
      seat('T6', { state: 'BILL_REQUESTED', bill_requested_at: NOW - 2 * MIN, handed_units: 1, cooking_rounds: 1 }), // asked + With you
      seat('T7', { state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 3, handed_units: 3 }), // paid, With you
      seat('T8', { state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 1, ready_units: 1 }), // paid, Food ready
    ];
    const FOOD = ['late', 'ready', 'with_you'] as const;
    for (const role of ['taker', 'manager'] as const) {
      const rows = base(tiles, { role, everyone: true });
      for (const x of tiles) {
        const face = tileFace(x, NOW);
        const food = rows.filter((r) => r.table_id === x.table_id && (FOOD as readonly string[]).includes(r.kind));
        if ((FOOD as readonly string[]).includes(face.kind)) {
          expect(food.map((r) => r.kind), `${role} ${x.table_id}`).toEqual([face.kind]);
          // shown = the tile: the row's words are the face's words
          const m = mount();
          m.render(<NeedsRow item={food[0]!} asOf={null} onOpen={() => {}} />);
          const shown = m.container.querySelector(`[data-kind="${face.kind}"] b`)?.textContent ?? '';
          m.unmount();
          if (face.kind === 'with_you') expect(shown, x.table_id).toBe(`${faceText(face)} · ${face.number?.value ?? ''}`);
          if (face.kind === 'ready') expect(shown, x.table_id).toContain(String(x.ready_units));
          if (face.kind === 'late') expect(food[0]!.minutes).toBe(4);
        } else {
          expect(food, `${role} ${x.table_id}`).toEqual([]);
        }
      }
    }
    // the cashier and the waiter see the paid seatings' rows: the same face
    for (const role of ['cashier', 'waiter'] as const) {
      const rows = base(tiles, { role, staffId: null });
      expect(rows.filter((r) => r.table_id === 'T7' || r.table_id === 'T8').map((r) => `${r.table_id}:${r.kind}`), role).toEqual(['T8:ready', 'T7:with_you']);
    }
    // T1 / T3 by the taker's own list: never "All your tables are fine"
    const mine = base(tiles);
    expect(mine.filter((r) => r.kind === 'with_you').map((r) => [r.table_id, r.with_you])).toEqual([
      ['T1', 0],
      ['T3', 2],
      ['T6', 1],
      ['T7', 0],
    ]);
    expect(withYouRowText(2)).toBe('With you · 2 rounds cooking');
  });

  it('manager "Floor now": every seating\'s ready / late / bill / Paid · food coming, then approvals as information (by the asker)', () => {
    const tiles = [
      tile({ table_id: 'G2', name: 'G2', joined_table_names: ['G2'], seating_id: 'S2', holder: BILAL, ready_lines: 3 }),
      tile({ table_id: 'F3', name: 'F3', joined_table_names: ['F3'], seating_id: 'S3', holder: BILAL, late_min: 6 }),
      tile({ table_id: 'R5', name: 'R5', joined_table_names: ['R5'], seating_id: 'S5', holder: BILAL, state: 'BILL_REQUESTED', bill_requested_at: NOW - 11 * MIN }),
      tile({ table_id: 'G1', name: 'G1', joined_table_names: ['G1'], seating_id: 'S1', holder: BILAL }),
    ];
    const row = (alert_id: string, kind: string, table_code: string, state: 'open' | 'closed' = 'open'): MapAlertRow => ({
      alert_id,
      kind,
      state,
      raised_at: NOW - 2 * MIN,
      lock: { kind_label_key: 'k', table_code, point_code: null, requester_name: 'Owais' },
    });
    const approvals = approvalsOf([row('V1', 'void_approval', 'G1'), row('C1', 'comp', 'G1'), row('X', 'call_waiter', 'G1'), row('V2', 'void_approval', 'G1', 'closed')], tiles);
    expect(approvals.map((a) => a.kind)).toEqual(['void', 'comp']);
    const items = base(tiles, { role: 'manager', staffId: 'ST-IMRAN', approvals });
    expect(items.map((i) => `${i.name}:${i.kind}`)).toEqual(['G2:ready', 'F3:late', 'R5:bill', 'G1:approval', 'G1:approval']);
    expect(items[0]!.who).toBe('Bilal');
    expect(items[3]!.approval).toBe('void');
    // the cashier kiosk rule stays: bills and clean only
    expect(base(tiles, { role: 'cashier', staffId: 'ST-CASH' }).map((i) => i.kind)).toEqual(['bill']);
  });
});

describe('[02a v1.1.16 §8, #91] a queued command dropped as TABLE_SEATING_CHANGED: "n not sent" on the tile', () => {
  let m: Mounted;
  afterEach(() => m.unmount());
  const render = (notSent?: number) => {
    m = mount();
    m.render(<FloorTile tile={tile({ state: 'FREE', seating_id: null, holder: null, party_size: null, opened_at: null })} staffId={ME.staff_id} nowMs={NOW} onTap={() => {}} {...(notSent === undefined ? {} : { notSent })} />);
    return m.container.querySelector<HTMLElement>('.dn-t')!;
  };

  it('"1 not sent" mark and in the accessible name; none when 0', () => {
    const el = render(1);
    const mark = el.querySelector('.dn-t__mark--ns');
    expect(mark?.textContent).toBe(fill(en['dn.t.not_sent'], { n: '1' }));
    expect(mark?.textContent).toBe('1 not sent');
    expect(el.getAttribute('aria-label')).toContain('1 not sent');
    m.unmount();
    expect(render(0).querySelector('.dn-t__mark--ns')).toBeNull();
    m.unmount();
    expect(render().querySelector('.dn-t__mark--ns')).toBeNull();
  });
});

describe("[02q §8.2] guests' orders on the floor", () => {
  let m: Mounted;
  afterEach(() => m.unmount());
  const guest = { last_round_at: NOW - 60_000, last_round_items: 7, items: 9, name: 'Hamza' };
  it('the tile says it for ten minutes: items and time, never the name', () => {
    const text = (at: number) => {
      m = mount();
      m.render(<FloorTile tile={tile({ guest: { ...guest, last_round_at: at } })} staffId={ME.staff_id} nowMs={NOW} onTap={() => {}} />);
      return m.text();
    };
    expect(text(NOW - 60_000)).toMatch(/QR order · 7 items · \d+:\d\d/);
    expect(m.text()).not.toContain('Hamza');
    m.unmount();
    expect(text(NOW - 10 * 60_000)).not.toContain('QR order');
  });

  it('Needs you: not sent, nobody\'s table, a new order; one row per table for the last two; never the cashier or a closed alert', async () => {
    m = mount();
    const { guestItemsOf, needsYou } = await import('./filters');
    const at = (n: string, o: Partial<MapTile> = {}) => tile({ table_id: n, name: n, joined_table_names: [n], seating_id: `S${n}`, state: 'ORDERED', holder: { staff_id: BILAL.staff_id, name: 'Bilal' }, late_promise_ms: null, ...o });
    const tiles = [at('A'), at('B', { holder: { staff_id: 'unclaimed', name: null } }), at('C')];
    const row = (id: string, kind: string, code: string, state: 'open' | 'closed' = 'open') => ({ alert_id: id, kind, state, raised_at: NOW - 120_000, lock: { kind_label_key: 'x', table_code: code }, card: { kind_label_key: 'x', table_code: code, details: { quantity: 7 } } }) as never;
    const guests = guestItemsOf([row('1', 'guest_order', 'A'), row('2', 'guest_order', 'B'), row('3', 'guest_call', 'C'), row('4', 'guest_order', 'C', 'closed'), row('5', 'call_waiter', 'A')], tiles);
    const rows = (role: 'taker' | 'cashier') => needsYou({ tiles, staffId: ME.staff_id, role, nowMs: NOW, calls: [], guests }).filter((r) => ['qr', 'qr_not_sent', 'nobody'].includes(r.kind)).map((r) => [r.kind, r.table_id]);
    expect(rows('taker')).toEqual([['qr_not_sent', 'C'], ['nobody', 'B'], ['qr', 'A']]);
    expect(rows('cashier')).toEqual([]);
    // QA P3-9: late or ready already says whose table it is; one row per table
    const late = [at('B', { holder: { staff_id: 'unclaimed', name: null }, late_promise_ms: NOW - 20 * 60_000 })];
    expect(needsYou({ tiles: late, staffId: ME.staff_id, role: 'manager', nowMs: NOW, calls: [], guests: [] }).map((r) => r.kind)).toEqual(['late']);
  });

  it('[02q §6.5, R2-7; QA P3-8] the card of a new order: its items and the allergy, on the banner and in the inbox', async () => {
    m = mount();
    const { detailLine } = await import('../../../alerts/ui');
    const card = { kind_label_key: 'alert.guest_order.card', table_code: 'C', details: { quantity: 4, reason: 'No nuts (allergy)' } } as never;
    m.render(<>{[true, false].map((banner) => <p key={String(banner)}>{detailLine(card, banner)}</p>)}</>);
    expect(m.text()).toBe('4 items · “No nuts (allergy)”'.repeat(2));
  });

  it('[02q §3.4; QA P3-6] what did not go: the dishes, in Needs you and on the alert card', async () => {
    m = mount();
    const { guestItemsOf, needsYou } = await import('./filters');
    const { NeedsRow } = await import('./FloorNeeds');
    const { detailLine } = await import('../../../alerts/ui');
    const card = { kind_label_key: 'alert.guest_call.card', table_code: 'C', details: { lines: [{ name: 'Karahi', quantity: 1, state: 'not_sent' }, { name: 'Naan', quantity: 6, state: 'not_sent' }] } };
    const tiles = [tile({ table_id: 'C', name: 'C', joined_table_names: ['C'], seating_id: null, state: 'FREE' })];
    const guests = guestItemsOf([{ alert_id: '3', kind: 'guest_call', state: 'open', raised_at: NOW, lock: { kind_label_key: 'x', table_code: 'C' }, card } as never], tiles);
    const [item] = needsYou({ tiles, staffId: ME.staff_id, role: 'taker', nowMs: NOW, calls: [], guests });
    m.render(<><NeedsRow item={item!} asOf={null} onOpen={() => {}} /><p>{detailLine(card as never, false)}</p></>);
    expect(m.text()).toContain('Please go to the table · Karahi ×1 · Naan ×6');
    expect(m.text().match(/Karahi ×1 · Naan ×6/g)).toHaveLength(2);
  });

  it('phones choosing at a free table, and never on a taken one (C-6)', () => {
    m = mount();
    const shown = (state: string, choosing: number) => {
      m.render(<FloorTile tile={tile({ state } as never)} staffId={ME.staff_id} nowMs={NOW} choosing={choosing} onTap={() => {}} />);
      return m.text();
    };
    expect(shown('FREE', 2)).toContain('2 phones choosing');
    expect(shown('FREE', 1)).toContain('1 phone choosing');
    expect(shown('FREE', 0)).not.toContain('choosing');
    expect(shown('ORDERED', 2)).not.toContain('choosing');
  });

  it('a guest calls: the word, one row per call, Done beside it; the bill has its row already; offline no Done', async () => {
    const { guestItemsOf, needsYou } = await import('./filters');
    const at = (n: string) => tile({ table_id: n, name: n, joined_table_names: [n], seating_id: `S${n}`, state: 'ORDERED', holder: { staff_id: ME.staff_id, name: 'Ali' }, late_promise_ms: null });
    const tiles = [at('A'), at('B')];
    const row = (id: string, key: string, code: string, reason?: string) => ({ alert_id: id, kind: 'guest_call', state: 'open', raised_at: NOW - 180_000, lock: { kind_label_key: `alert.guest_call.${key}`, table_code: code }, card: { kind_label_key: 'alert.guest_call.card', table_code: code, details: reason === undefined ? {} : { reason } } }) as never;
    const guests = guestItemsOf([row('1', 'lock_shortcut', 'A', 'Water'), row('2', 'lock_shortcut', 'A', 'Clean the table'), row('3', 'lock_bill', 'A', 'Card'), row('4', 'lock_dirty', 'B'), row('5', 'lock', 'B')], tiles);
    const rows = needsYou({ tiles, staffId: ME.staff_id, role: 'taker', nowMs: NOW, calls: [], guests }).filter((r) => r.alert_id !== undefined);
    expect(rows.map((r) => [r.kind, r.table_id, r.word])).toEqual([['qr_not_sent', 'B', undefined], ['guest', 'A', 'Water'], ['guest', 'A', 'Clean the table'], ['guest_dirty', 'B', undefined]]);
    m = mount();
    const done: string[] = [];
    m.render(<NeedsRow item={rows[1]!} asOf={null} onOpen={() => {}} onDone={(id) => done.push(id)} />);
    expect(m.text()).toMatch(/A.*Water.*Guest called · 3 min ago.*Done/);
    m.click(m.container.querySelector('[data-done]'));
    expect(done).toEqual(['1']);
    m.render(<NeedsRow item={rows[1]!} asOf="8:14" onOpen={() => {}} onDone={(id) => done.push(id)} />);
    expect(m.container.querySelector<HTMLButtonElement>('[data-done]')!.disabled).toBe(true);
    m.render(<NeedsRow item={rows[1]!} asOf={null} onOpen={() => {}} />);
    expect(m.container.querySelector('[data-done]')).toBeNull();
  });

  it('QA P4-25: the row of the bill says how the guests want to pay; asked by the staff, it still says to ask', async () => {
    const { guestItemsOf, needsYou } = await import('./filters');
    const at = (n: string) => tile({ table_id: n, name: n, joined_table_names: [n], seating_id: `S${n}`, state: 'BILL_REQUESTED', bill_requested_at: NOW - 240_000, holder: { staff_id: ME.staff_id, name: 'Ali' }, late_promise_ms: null });
    const tiles = [at('A'), at('B')];
    const guests = guestItemsOf([{ alert_id: '3', kind: 'guest_call', state: 'open', raised_at: NOW - 180_000, lock: { kind_label_key: 'alert.guest_call.lock_bill', table_code: 'A' }, card: { kind_label_key: 'alert.guest_call.card', table_code: 'A', details: { reason: 'Card' } } } as never], tiles);
    const rows = needsYou({ tiles, staffId: ME.staff_id, role: 'taker', nowMs: NOW, calls: [], guests }).filter((r) => r.kind === 'bill');
    m = mount();
    const text = (id: string) => (m!.render(<NeedsRow item={rows.find((r) => r.table_id === id)!} asOf={null} onOpen={() => {}} />), m!.text());
    expect(text('A')).toContain('Wants to pay: Card');
    expect(text('B')).toContain('Ask cash or card');
  });
});

describe('[05 v1.0.68 QA11 NIT] no "ordering" on a paid table', () => {
  it("[02q §8.2] a table that a guest's order opened and nobody has taken says Nobody's table", async () => {
    const { tileWho } = await import('./FloorTile');
    expect(tileWho(tile({ holder: { staff_id: 'unclaimed', name: null } }), ME.staff_id)).toEqual({ text: "Nobody's table", me: false, lock: false });
  });

  it('a lock left from before the payment names nobody once the table is paid (NEEDS_CLEANING)', async () => {
    const { tileWho } = await import('./FloorTile');
    const lock = { staff_id: BILAL.staff_id, name: 'Bilal', mine: false } as unknown as MapTile['lock'];
    expect(tileWho(tile({ lock }), ME.staff_id)?.text).toBe('Bilal ordering');
    expect(tileWho(tile({ lock, state: 'NEEDS_CLEANING' }), ME.staff_id)?.text).not.toMatch(/ordering/);
  });
});

describe('[02a v1.1.25 DN-78 · QA17-7] "<name> ordering" on a FREE table before the first send', () => {
  it('another waiter with the order screen open on a free table names them; never mine, never on a seated tile', async () => {
    const { tileWho } = await import('./FloorTile');
    const ordering = { staff_id: BILAL.staff_id, name: 'Bilal', mine: false } as MapTile['ordering'];
    const free = { state: 'FREE', seating_id: null, holder: null, lock: null } as const;
    expect(tileWho(tile({ ...free, ordering }), ME.staff_id)?.text).toBe('Bilal ordering');
    expect(tileWho(tile({ ...free, ordering }), ME.staff_id)?.lock).toBe(true);
    expect(tileWho(tile({ ...free, ordering: { ...ordering!, mine: true } }), ME.staff_id)).toBeNull();
    expect(tileWho(tile({ ...free, ordering: { ...ordering!, staff_id: ME.staff_id } }), ME.staff_id)).toBeNull();
    expect(tileWho(tile({ ...free, ordering: null }), ME.staff_id)).toBeNull();
  });
});

describe('[02a v1.1.23 DN-74] a restored unsent order the sign-in did not open: "1 order not sent" on its tile', () => {
  let m: Mounted;
  afterEach(() => m.unmount());
  const render = (unsent?: boolean) => {
    m = mount();
    m.render(<FloorTile tile={tile({ state: 'FREE', seating_id: null, holder: null, party_size: null, opened_at: null })} staffId={ME.staff_id} nowMs={NOW} onTap={() => {}} {...(unsent === undefined ? {} : { unsent })} />);
    return m.container.querySelector<HTMLElement>('.dn-t')!;
  };

  it('the mark and the accessible name say "1 order not sent"; none without one', () => {
    const el = render(true);
    const mark = el.querySelector('[data-unsent-tile]');
    expect(mark?.textContent).toBe(en['dn.send.unsent_back']);
    expect(mark?.textContent).toBe('1 order not sent');
    expect(el.getAttribute('aria-label')).toContain('1 order not sent');
    m.unmount();
    expect(render(false).querySelector('[data-unsent-tile]')).toBeNull();
    m.unmount();
    expect(render().querySelector('[data-unsent-tile]')).toBeNull();
  });
});

describe('[02b QA19-33] a refused queued round waiting for the waiter: "1 order not sent" on its tile', () => {
  let m: Mounted;
  afterEach(() => m.unmount());
  const render = (props: { unsent?: boolean; ordersNotSent?: number }) => {
    m = mount();
    m.render(<FloorTile tile={tile({ state: 'NEEDS_CLEANING' })} staffId={ME.staff_id} nowMs={NOW} onTap={() => {}} {...props} />);
    return m.container.querySelector<HTMLElement>('.dn-t')!;
  };
  it('one refused round: "1 order not sent"; two (or one with a restored unsent order): "2 orders not sent", one mark', () => {
    expect(render({ ordersNotSent: 1 }).querySelector('[data-unsent-tile]')?.textContent).toBe('1 order not sent');
    m.unmount();
    const el = render({ ordersNotSent: 1, unsent: true });
    expect([...el.querySelectorAll('[data-unsent-tile]')].map((x) => x.textContent)).toEqual(['2 orders not sent']);
    m.unmount();
    expect(render({ ordersNotSent: 0 }).querySelector('[data-unsent-tile]')).toBeNull();
  });
});
