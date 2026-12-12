import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import type { MapTile } from '../contracts';
import { NeedsRow } from './FloorNeeds';
import { faceText, FloorTile, tileFace } from './FloorTile';
import { needsYou } from './filters';
import { Tile } from './Tile';

// ⚠️ 02a v1.1.33 DN-100 (QA25T-7): every tile, in every layout, is `tileFace` + `faceText` — the narrow-portrait /
// phone tile showed "Ordered · 7 min" while landscape read "Cooking · Food 6:34"; a paid table read "Paid" on the tile
// while Needs you and the legend read "To clean". One face, one label: "To clean".

const ME = { staff_id: 'ST-ALI', name: 'Ali' };
const NOW = 1_764_000_000_000;
const MIN = 60_000;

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

/** a tile of every face kind */
const KINDS: Record<string, Partial<MapTile>> = {
  free: { state: 'FREE', seating_id: null, holder: null, opened_at: null, party_size: null, live_order_count: 0 },
  late: { next_promise_ms: NOW - 6 * MIN, late_promise_ms: NOW - 6 * MIN, late_min: 6 },
  ready: { ready_units: 2, ready_lines: 2 },
  with_you: { handed_units: 1 },
  food: { state: 'NEEDS_CLEANING', food_pending: true, unserved_count: 2 },
  bill: { state: 'BILL_REQUESTED', bill_requested_at: NOW - 3 * MIN },
  promise: { next_promise_ms: NOW + 12 * MIN },
  no_order: { state: 'SEATED', live_order_count: 0 },
  open: { state: 'FOOD_ON_TABLE' },
  paid: { state: 'NEEDS_CLEANING' },
  refunded: { state: 'NEEDS_CLEANING', refunded: true },
};

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

const norm = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

describe('[02a v1.1.33 DN-100, QA25T-7] one face in every layout; a paid table reads "To clean"', () => {
  for (const [kind, over] of Object.entries(KINDS)) {
    it(`${kind}: the phone tile's word and number = the floor tile's = tileFace`, () => {
      const x = tile(over);
      const f = tileFace(x, NOW);
      const number = f.number === null ? '' : [f.number.label, f.number.value].filter((v) => v !== null).join(' ');
      const floorNumber = f.number === null ? '' : `${f.number.label ?? ''}${f.number.value}`;
      m = mount();
      m.render(
        <>
          <Tile tile={x} staffId={ME.staff_id} nowMs={NOW} onTap={() => undefined} />
          <FloorTile tile={x} staffId={ME.staff_id} nowMs={NOW} onTap={() => undefined} />
        </>,
      );
      const phoneWord = norm(m.container.querySelector('.tt__s .tt__w')?.textContent);
      const floorWord = norm(m.container.querySelector('.dn-t__st')?.textContent);
      expect(phoneWord).toBe(faceText(f));
      expect(floorWord).toBe(faceText(f));
      expect(norm(m.container.querySelector('.tt__s .t')?.textContent).replace(/^· /, '')).toBe(norm(number));
      expect(norm(m.container.querySelector('.dn-t__n')?.textContent)).toBe(norm(floorNumber));
      // the accessible names carry the same word
      expect(m.container.querySelector('button.tt')!.getAttribute('aria-label')).toContain(faceText(f));
    });
  }

  it('a paid table with nothing coming reads "To clean" on the tile, in Needs you and its legend chip; "Paid · 2 coming" and "Refunded" stay', () => {
    expect(faceText(tileFace(tile(KINDS['paid']), NOW))).toBe('To clean');
    expect(faceText(tileFace(tile(KINDS['food']), NOW))).toBe('Paid · 2 coming');
    expect(faceText(tileFace(tile(KINDS['refunded']), NOW))).toBe('Refunded');
    for (const k of ['paid', 'food'] as const) {
      const x = tile(KINDS[k]);
      const row = needsYou({ tiles: [x], staffId: ME.staff_id, role: 'taker', nowMs: NOW, calls: [] }).find((r) => r.kind === 'clean')!;
      m = mount();
      m.render(<NeedsRow item={row} asOf={null} onOpen={() => undefined} />);
      expect(m.container.textContent).toContain(faceText(tileFace(x, NOW)));
      m.unmount();
      m = null;
    }
  });
});
