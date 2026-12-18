import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import type { Draft } from '../../orders/contracts';
import { heldByTable } from '../../orders/order-screen/held-list';
import type { MapTile } from '../contracts';
import { FloorTile } from './FloorTile';
import { Tile } from './Tile';

// ⚠️ 02a v1.1.33 DN-102 (QA25T-10): T3's held draft ("Keep it for T3") left its tile reading "Free" with no mark. Both
// tile layouts show "{n} held" from `heldByTable` (the Held list's function).
const NOW = 1_764_000_000_000;
const T3: MapTile = {
  table_id: 'T3', name: 'T3', seats: 4, archived: false, state: 'FREE', seating_id: null, party_size: null, primary_table_id: null, joined_table_names: [],
  holder: null, assignee: null, lock: null, opened_at: null, bill_requested_at: null, live_order_count: 0,
};
const held = (id: string, table_id: string): Draft => ({ draft_id: id, device_id: 'D', staff_id: 'S', order_type: 'dine_in', table_id, free_table: true, cart: { lines: [] }, updated_at: NOW, held: true });

let m: Mounted | null = null;
afterEach(() => {
  m?.unmount();
  m = null;
});

describe('[02a v1.1.33 DN-102, QA25T-10] a held round is on the floor tile, in both layouts', () => {
  it('T3 with one held draft: the phone tile and the floor tile read "1 held"; two read "2 held"; none, no mark', () => {
    for (const [list, want] of [[[held('A', 'T3')], '1 held'], [[held('A', 'T3'), held('B', 'T3'), held('C', 'T9')], '2 held'], [[], null]] as const) {
      const n = heldByTable(list).get('T3') ?? 0;
      m = mount();
      m.render(
        <>
          <Tile tile={T3} staffId="S" nowMs={NOW} held={n} onTap={() => undefined} />
          <FloorTile tile={T3} staffId="S" nowMs={NOW} held={n} onTap={() => undefined} />
        </>,
      );
      const marks = [...m.container.querySelectorAll('[data-held-tile]')].map((x) => x.textContent);
      expect(marks).toEqual(want === null ? [] : [want, want]);
      if (want !== null) {
        expect(m.container.querySelector('button.tt')!.getAttribute('aria-label')).toContain(want);
        expect(m.container.querySelector('button.dn-t')!.getAttribute('aria-label')).toContain(want);
      }
      m.unmount();
      m = null;
    }
  });
});
