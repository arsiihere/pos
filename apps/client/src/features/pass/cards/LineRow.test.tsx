import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../test/dom';
import type { PointLine } from '../contracts';
import { LineRow } from './LineRow';
import { refundedRow, rowView, type RowCtx } from './marks';

// ⚠️ 03b v1.0.45 KR3-1, KR3-2 (replaces the KQ24-8 chip row, QA24-8): one Pass dish row — the state icon, "Name ×n", then
// ONE thing at its end (the pill, or one icon + number); no stage / print / round chips. The row draws what `rowView`
// decided and nothing else (the one rule, marks.ts).

const line = (over: Partial<PointLine> = {}): PointLine => ({
  order_item_id: 'L1', order_id: 'O1', station_id: 'TANDOOR', point_id: 'PT', identifier: { kind: 'table', label: 'T3' }, order_type: 'dine_in',
  item_name: 'Garlic Naan', units: 2, line_kind: 'item', for_parent: null, deal_name: null, options: [], kitchen_note: null, order_note: null,
  return_of: null, cook_ms: 1, prep_ms: 0, from_stock: false, placed_by_name: null, stage: 'cooking', handed_over: false, fired_at: 1, ...over,
});
const ctx = (over: Partial<RowCtx> = {}): RowCtx => ({ station: { screenless: false, dark: false }, cardReady: false, canRun: false, tags: [], ownDoneAt: null, nowMs: 0, ...over });

let m: Mounted;
afterEach(() => m?.unmount());

const row = () => m.container.querySelector<HTMLElement>('.pl')!;

describe('[03b v1.0.45 KR3-1] the dish row', () => {
  it('state icon at the start, "Name ×n", no chips (stage, print, round)', () => {
    m = mount();
    const l = line();
    m.render(<LineRow line={l} view={rowView(l, ctx())} />);
    expect(row().dataset['state']).toBe('flame');
    expect(row().querySelector('.pl__si .pi--flame')).not.toBeNull();
    expect(row().querySelector('.pl__si')!.className).toContain('c-amber');
    expect(row().querySelector('.pl__t')!.textContent).toBe('Garlic Naan ×2');
    expect(row().querySelectorAll('.stg, .ptag, .kround')).toHaveLength(0);
    expect(row().classList.contains('pl--muted')).toBe(false);
  });

  it('[02q §3.9] a guest\'s weighed line says what was asked, as long as it waits for its weight', () => {
    m = mount();
    const l = line({ item_name: 'Mutton', units: 1, sale_unit: 'g', quantity: null, weight_pending: true, wanted_g: 1000 });
    m.render(<LineRow line={l} view={rowView(l, ctx())} />);
    expect(row().textContent).toContain('ABOUT 1 kg');
  });

  it('done: muted tick; green when the whole card is ready; one unit shows no quantity', () => {
    m = mount();
    const l = line({ stage: 'done', units: 1 });
    m.render(<LineRow line={l} view={rowView(l, ctx({ cardReady: true }))} />);
    expect(row().dataset['state']).toBe('tick');
    expect(row().classList.contains('pl--muted')).toBe(true);
    expect(row().querySelector('.pl__si')!.className).toContain('c-ok');
    expect(row().querySelector('.q')).toBeNull();
  });

  it("the pill at the end is the caller's (ScreenlessActions) for start / done / undo", () => {
    m = mount();
    const l = line();
    m.render(<LineRow line={l} view={rowView(l, ctx({ canRun: true }))} action={<button type="button">Done</button>} />);
    expect(row().dataset['end']).toBe('done');
    expect(row().querySelector('.pl__end button')!.textContent).toBe('Done');
  });
});

describe('[03b v1.0.45 KR3-15] the dish name', () => {
  it('"Chicken Karahi — Half" reads "Chicken Karahi · Half" (dishName)', () => {
    m = mount();
    const l = line({ item_name: 'Chicken Karahi — Half', units: 1 });
    m.render(<LineRow line={l} view={rowView(l, ctx())} />);
    expect(row().querySelector('.pl__nm')!.textContent).toBe('Chicken Karahi · Half');
  });
});

describe('[03b v1.0.45 KR3-2] icons instead of words', () => {
  it('not printed: the orange printer-with-slash, its words in its title (no text on the row)', () => {
    m = mount();
    const l = line({ stage: 'added' });
    m.render(<LineRow line={l} view={rowView(l, ctx({ tags: [{ key: 'not_printed', label: 'Not printed · Kitchen printer' }] }))} />);
    const mk = row().querySelector<HTMLElement>('[data-mark="not_printed"]')!;
    expect(mk.className).toContain('c-warn');
    expect(mk.title).toBe('Not printed · Kitchen printer');
    expect(row().textContent).not.toContain('Not printed');
  });

  it('printed: no mark, no words', () => {
    m = mount();
    const l = line({ stage: 'added' });
    m.render(<LineRow line={l} view={rowView(l, ctx({ tags: [{ key: 'printed', label: 'Printed' }] }))} />);
    expect(row().querySelector('[data-mark]')).toBeNull();
    expect(row().textContent).toBe('waitingGarlic Naan ×2'); // the stage word is for screen readers only (.sr)
  });

  it('next round: ⏲ (the Pass has no due time — the icon alone)', () => {
    m = mount();
    const l = line({ stage: 'added', fired_at: null });
    m.render(<LineRow line={l} view={rowView(l, ctx())} />);
    expect(row().querySelector('[data-mark="next_round"] .pi--clock')).not.toBeNull();
  });

  it('refunded: the red ⊘ and the name struck through', () => {
    m = mount();
    m.render(<LineRow line={line()} view={refundedRow()} />);
    expect(row().dataset['state']).toBe('refunded');
    expect(row().classList.contains('pl--struck')).toBe(true);
    expect(row().querySelector('.pl__si')!.className).toContain('c-danger');
  });

  it('a split line\'s done part reads "n of m done" after the quantity (KQ1-1, no chip)', () => {
    m = mount();
    const l = line();
    m.render(<LineRow line={l} view={rowView(l, ctx())} of={{ done: 1, all: 2 }} />);
    expect(row().querySelector('[data-of]')!.textContent).toBe('1 of 2 done');
  });
});
