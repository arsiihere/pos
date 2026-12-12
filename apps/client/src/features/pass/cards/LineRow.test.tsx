import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../../i18n';
import { mount, type Mounted } from '../../../../test/dom';
import { registerLineTag } from '../../kds/slots';
import type { PointLine } from '../contracts';
import { LineRow } from './LineRow';

// ⚠️ 03b v1.0.42 KQ24-8 (QA24-8): "Prin" / "next", then "Not p" / "this" — the chips shrank into each other and "Not
// printed · Kitchen printer" could not be read. The warning print tag comes first, whole (its text also in its title),
// then the stage chip, then the round / priority / "n of m done"; each chip keeps its whole text (the row cuts at its end).

const line = (over: Partial<PointLine> = {}): PointLine => ({
  order_item_id: 'L1', order_id: 'O1', station_id: 'TANDOOR', point_id: 'PT', identifier: { kind: 'table', label: 'T3' }, order_type: 'dine_in',
  item_name: 'Garlic Naan', units: 2, line_kind: 'item', for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null,
  return_of: null, cook_ms: 1, prep_ms: 0, from_stock: false, placed_by_name: null, stage: 'cooking', handed_over: false, ...over,
});

let m: Mounted;
let off: (() => void) | null = null;
afterEach(() => {
  m?.unmount();
  off?.();
  off = null;
});

describe('[03b v1.0.42 KQ24-8] a Pass line\'s chips never overlap', () => {
  it('"Not printed · Kitchen printer" is the first chip, whole, with its text in its title; the stage chip next; then round / of', () => {
    off = registerLineTag((l) => (l.order_item_id === 'L1' ? { key: 'not_printed', label: 'Not printed · Kitchen printer' } : null));
    m = mount();
    m.render(<LineRow line={line()} actions={<span />} round="Round 2" of={{ done: 1, all: 2 }} />);
    const chips = [...m.container.querySelectorAll<HTMLElement>('.pl > .row > *')];
    expect(chips.map((c) => c.className.split(' ')[0])).toEqual(['ptag', 'stg', 'kround', 'kround']);
    expect(chips[0]!.className).toContain('ptag--warn');
    expect(chips[0]!.textContent).toBe('Not printed · Kitchen printer');
    // every chip says its whole text in its title (a chip the row cuts at its end is still readable)
    for (const c of chips) expect(c.title).toBe(c.textContent);
  });

  it('a plain print tag ("Printed") goes after the stage chip; the warning one before it', () => {
    off = registerLineTag(() => ({ key: 'printed', label: 'Printed' }));
    m = mount();
    m.render(<LineRow line={line()} actions={<span />} />);
    const chips = [...m.container.querySelectorAll<HTMLElement>('.pl > .row > *')];
    expect(chips.map((c) => c.textContent)).toEqual([t('pass.stage.cooking'), 'Printed']);
  });
});
