import { afterEach, describe, expect, it } from 'vitest';
import { mount, type Mounted } from '../../../../../test/dom';
import type { SeatingLine, SeatingOrder } from '../contracts';
import { Round, type RoundProps } from './Round';

// 02b v1.0.15 §8 (01d v1.3 L-4b, review m6): Round's optional `forceOpen` — a folded (all served) round renders
// open for a deep link, and the person can still fold it again.

const NOW = Date.UTC(2026, 10, 13, 15, 15);

function sline(order_item_id: string, over: Partial<SeatingLine> = {}): SeatingLine {
  return {
    order_item_id,
    order_id: 'O2',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: `I-${order_item_id}`,
    deal_id: null,
    name: order_item_id,
    sale_unit: 'piece',
    quantity: 1,
    units: 1,
    live_units: 1,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 50_000,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 50_000,
    billed_minor: 50_000,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: NOW - 5 * 60_000,
    served_at: NOW - 60_000,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'served',
    fired: true,
    ...over,
  };
}

const served: SeatingOrder = {
  order_id: 'O2',
  placed_by: { staff_id: 'ST-ALI', name: 'Ali' },
  placed_at: NOW - 10 * 60_000,
  follow_up: false,
  cancelled: false,
  billed: false,
  has_phone: false,
  promise_ms: null,
  lines: [sline('L1'), sline('L2')],
};

let m: Mounted;
afterEach(() => m.unmount());

function show(over: Partial<RoundProps> = {}) {
  const props: RoundProps = { order: served, n: 1, utcOffsetMs: 0, selected: null, onSelect: () => {}, controls: () => null, below: () => null, ...over };
  m.render(<Round {...props} />);
  return props;
}

const lines = () => [...m.container.querySelectorAll<HTMLElement>('div.ol[data-line]')].map((l) => l.dataset.line);
const head = () => m.container.querySelector<HTMLElement>('.rnd__h')!;

describe('[02b §8] Round forceOpen', () => {
  it('[02b §8] without forceOpen a fully served round is folded, as before', () => {
    m = mount();
    show();
    expect(lines()).toEqual([]);
    expect(head().getAttribute('aria-expanded')).toBe('false');
  });

  it('[02b §8] forceOpen opens a folded round; the person can fold it again', () => {
    m = mount();
    show({ forceOpen: true });
    expect(lines()).toEqual(['L1', 'L2']);
    expect(head().getAttribute('aria-expanded')).toBe('true');
    m.click(head());
    expect(lines()).toEqual([]);
    // a re-render with the same prop does not force it open again
    show({ forceOpen: true });
    expect(lines()).toEqual([]);
    m.click(head());
    expect(lines()).toEqual(['L1', 'L2']);
  });

  it('[02b §8] forceOpen set after mount (the deep link reads after the rounds load) unfolds the round', () => {
    m = mount();
    show();
    expect(lines()).toEqual([]);
    show({ forceOpen: true });
    expect(lines()).toEqual(['L1', 'L2']);
  });

  it('[02b §8] forceOpen on a round that is not all served changes nothing', () => {
    m = mount();
    show({ order: { ...served, lines: [sline('L1', { served_at: null, stage: 'cooking' })] }, forceOpen: true });
    expect(lines()).toEqual(['L1']);
    expect(head().hasAttribute('aria-expanded')).toBe(false);
  });
});

// ⚠️ 02b v1.0.38 S6b (lead 2026-12-01, QA4 R4-4): a held round on the tablet — "Held" and Send; a billed one never
describe('[02b v1.0.38 S6b] a held round', () => {
  const heldRound: SeatingOrder = { ...served, order_id: 'ROUND_2', held: true, lines: [sline('PAYE', { order_id: 'ROUND_2', stage: 'added', fired: false, served_at: null })] };
  it('QA: Round 2 (Paye) held on T14 reads "Held" with "Send to kitchen"; Send names the round', () => {
    m = mount();
    const sent: string[] = [];
    show({ order: heldRound, n: 2, onSendHeld: (id) => void sent.push(id) });
    expect(m.container.querySelector('[data-held-round="ROUND_2"]')!.textContent).toBe('Held');
    // ⚠️ 02a v1.1.15 DN-22 (QA D1-31): its line reads "Held" too, never "Later"
    expect(m.text().match(/Held/g)).toHaveLength(2); // the round's chip and Paye's stage
    expect(m.text()).not.toContain('Later');
    m.click(m.container.querySelector<HTMLElement>('[data-send-held="ROUND_2"]'));
    expect(sent).toEqual(['ROUND_2']);
  });
  // ⚠️ 02b v1.0.45 DN-B38 (QA2 D2-7 / D2-8): the hub says which held round is naan after karahi; no time guess
  it('[02b v1.0.45 DN-B38] held_after = karahi → "Held · after karahi" / "Send naan" / the line "held — after karahi"', () => {
    m = mount();
    show({ order: { ...heldRound, held_after: 'karahi' }, n: 2, onSendHeld: () => undefined });
    expect(m.container.querySelector('[data-held-round="ROUND_2"]')!.textContent).toBe('Held · after karahi');
    expect(m.container.querySelector('[data-send-held="ROUND_2"]')!.textContent).toBe('Send naan');
    expect(m.text()).toContain('held — after karahi');
  });
  it('[02b v1.0.45 DN-B38] a plain held round (held_after null) reads "Held" / "Send now", never after karahi', () => {
    m = mount();
    show({ order: { ...heldRound, held_after: null }, n: 2, onSendHeld: () => undefined });
    expect(m.container.querySelector('[data-held-round="ROUND_2"]')!.textContent).toBe('Held');
    expect(m.container.querySelector('[data-send-held="ROUND_2"]')!.textContent).toBe('Send now');
    expect(m.text()).not.toContain('after karahi');
  });
  // ⚠️ 02b v1.0.49 DN-B56 (QA15-4 MAJOR): the counter removed the held round at pay — "Removed at the counter", no Held / Send now
  it('[02b v1.0.49 DN-B56] QA15-4: a held round removed at the counter (held_removed, no live units) reads "Removed at the counter", never Held, no Send now', () => {
    m = mount();
    const gone = { ...heldRound, held_removed: 2, lines: heldRound.lines.map((l) => ({ ...l, live_units: 0 })) };
    show({ order: gone, n: 2, onSendHeld: () => undefined });
    expect(m.container.querySelector('[data-round-removed="ROUND_2"]')!.textContent).toBe('Removed at the counter');
    expect(m.container.querySelector('[data-held-round]')).toBeNull();
    expect(m.container.querySelector('[data-send-held]')).toBeNull();
  });
  it('a paid (billed) round is never shown held', () => {
    m = mount();
    show({ order: { ...heldRound, billed: true }, onSendHeld: () => undefined });
    expect(m.container.querySelector('[data-held-round]')).toBeNull();
    expect(m.container.querySelector('[data-send-held]')).toBeNull();
  });
  // ⚠️ 02b v1.0.46 DN-B49 (QA12-6): Paid fired the held round (held = true ∧ billed) — its chip reads "Sent", no Send
  it('[02b v1.0.46 DN-B49] a held round fired by Paid reads "Sent" (naan after karahi too), never "Held", no Send', () => {
    m = mount();
    // as the hub reads it: held = false on a billed round, held_paid says Paid fired it
    show({ order: { ...heldRound, held: false, billed: true, held_paid: 'after_karahi' }, onSendHeld: () => undefined });
    expect(m.container.querySelector('[data-held-sent="ROUND_2"]')!.textContent).toBe('Sent');
    expect(m.text()).not.toContain('Held');
    expect(m.container.querySelector('[data-send-held]')).toBeNull();
  });
  it('[02b v1.0.46 DN-B49] a held round sent by hand (held_paid null) shows no "Sent" chip', () => {
    m = mount();
    show({ order: { ...heldRound, held: false, billed: true, held_paid: null }, onSendHeld: () => undefined });
    expect(m.container.querySelector('[data-held-sent]')).toBeNull();
  });
  // ⚠️ 02a v1.1.15 §6.17 (next_promise_ms skips held orders; an unfired held line is never late): a held round is not in the
  // kitchen, so it shows no "Food at" and never "Food is late", even when the hub's promise_ms is in the past (U3 build shot)
  it('a held round shows no kitchen time: neither "Food at" nor "Food is late"', () => {
    m = mount();
    show({ order: { ...heldRound, promise_ms: NOW - 20 * 60_000 }, nowMs: NOW });
    expect(m.container.querySelector('[data-food-late]')).toBeNull();
    expect(m.text()).not.toMatch(/Food at|Food is late/);
    m.unmount();
    m = mount();
    show({ order: { ...heldRound, promise_ms: NOW + 20 * 60_000 }, nowMs: NOW });
    expect(m.text()).not.toMatch(/Food at/);
  });
});

// ⚠️ 05 v1.0.55 QA5-23 (R5-23; docs/reviews/05-desk-qa5.md): the tablet said "Food at 7:23 PM" at 7:40 PM
describe('[05 v1.0.55 QA5-23 R5-23] no past times on the tablet', () => {
  const cooking: SeatingOrder = { ...served, promise_ms: NOW + 8 * 60_000, lines: [sline('L1', { served_at: null, stage: 'cooking' })] };
  it('a ready time still ahead reads "Food at …"', () => {
    m = mount();
    show({ order: cooking, nowMs: NOW });
    expect(m.container.querySelector('.eta')!.textContent).toMatch(/^Food at /);
  });
  it('QA: the ready time already past → "Food is late", never the past time', () => {
    m = mount();
    show({ order: cooking, nowMs: NOW + 17 * 60_000 });
    expect(m.container.querySelector('.eta')!.textContent).toBe('Food is late');
    expect(m.container.querySelector('[data-food-late]')).not.toBeNull();
  });
});

// ⚠️ 05 v1.0.58 QA6-29 (R6-29; docs/reviews/05-desk-qa6.md): "Food is late" showed on rounds that were Ready or paid
describe('[05 v1.0.58 QA6-29 R6-29] no ready time on a Ready or paid round', () => {
  const late = NOW + 17 * 60_000;
  it('every line ready (done) → no "Food is late"', () => {
    m = mount();
    show({ order: { ...served, promise_ms: NOW, lines: [sline('L1', { served_at: null, stage: 'done' })] }, nowMs: late });
    expect(m.container.querySelector('.eta')).toBeNull();
  });
  it('a paid (billed) round → no "Food is late"', () => {
    m = mount();
    show({ order: { ...served, billed: true, promise_ms: NOW, lines: [sline('L1', { served_at: null, stage: 'cooking' })] }, nowMs: late });
    expect(m.container.querySelector('.eta')).toBeNull();
  });
  it('one line still cooking → "Food is late" stays', () => {
    m = mount();
    show({ order: { ...served, promise_ms: NOW, lines: [sline('L1', { served_at: null, stage: 'done' }), sline('L2', { served_at: null, stage: 'cooking' })] }, nowMs: late });
    expect(m.container.querySelector('[data-food-late]')).not.toBeNull();
  });
});

// ⚠️ 03a v1.2.18 LN-1 / LN-6, 02b v1.0.45 DN-B41 (QA2 D2-1): the round line says late by @pos/domain waiterLate only
describe('[03a v1.2.18 LN-6] the round line: "Food is late" = waiterLate(in_flight, P, now)', () => {
  const cooking: SeatingOrder = { ...served, promise_ms: NOW, lines: [sline('L1', { served_at: null, stage: 'cooking' })] };
  it('[03a v1.2.18 LN-6] at P exactly → "Food at", 1 ms after with food in flight → "Food is late"', () => {
    m = mount();
    show({ order: { ...cooking, in_flight: true }, nowMs: NOW });
    expect(m.container.querySelector('.eta')!.textContent).toMatch(/^Food at /);
    m.unmount();
    m = mount();
    show({ order: { ...cooking, in_flight: true }, nowMs: NOW + 1 });
    expect(m.container.querySelector('[data-food-late]')).not.toBeNull();
  });
  it('[02b v1.0.45 DN-B41] the hub says not in flight (planned, not fired) → past P shows no line, never "Food is late"', () => {
    m = mount();
    show({ order: { ...cooking, in_flight: false }, nowMs: NOW + 17 * 60_000 });
    expect(m.container.querySelector('[data-food-late]')).toBeNull();
    expect(m.container.querySelector('.eta')).toBeNull();
  });
  it('[02b v1.0.45 DN-B41] an older hub (no in_flight): an unfired line past P is not late', () => {
    m = mount();
    show({ order: { ...served, promise_ms: NOW, lines: [sline('L1', { served_at: null, stage: 'added', fired: false })] }, nowMs: NOW + 17 * 60_000 });
    expect(m.container.querySelector('[data-food-late]')).toBeNull();
  });
});

// ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-26): a note is an isolated run with the quotes outside it — “<bdi>…</bdi>”, and the
// wrapper carries no dir=auto (an Urdu tail never flips the quotes)
describe('[02b v1.0.45 DN-B48] notes keep their quotes in place', () => {
  it('[02b v1.0.45 DN-B48] the round note and a line note: “<bdi>note</bdi>”, no dir on the wrapper', () => {
    m = mount();
    show({ order: { ...served, order_note: 'kam namak 🌶️ نمک کم', lines: [sline('L1', { served_at: null, stage: 'cooking', kitchen_note: 'kam namak 🌶️ نمک کم' })] } });
    const round = head().querySelector<HTMLElement>('[data-round-note]')!;
    expect(round.hasAttribute('dir')).toBe(false);
    expect(round.querySelector('bdi')?.textContent).toBe('kam namak 🌶️ نمک کم');
    expect(round.textContent).toBe('“kam namak 🌶️ نمک کم”');
    const ln = [...m.container.querySelectorAll<HTMLElement>('.ol bdi')].map((b) => b.parentElement!);
    expect(ln).toHaveLength(1);
    expect(ln[0]!.hasAttribute('dir')).toBe(false);
    expect(ln[0]!.textContent).toBe('“kam namak 🌶️ نمک کم”');
  });
});

// ⚠️ 02a v1.1.31 DN-95 (QA23-9 NIT): on T7, "Round 1 · Served · 2 items" counted the refunded Paye as served
describe('[02a v1.1.31 DN-95, QA23-9] a refunded dish never counts as served', () => {
  const t7: SeatingOrder = { ...served, lines: [sline('PAYE', { name: 'Paye', refunded: true, served_source: 'estimated' }), sline('PURI', { name: 'Halwa Puri' })] };
  it('T7: Paye refunded, Halwa Puri served → "Served · 1 item · 1 refunded" (was "2 items")', () => {
    m = mount();
    show({ order: t7 });
    expect(m.container.querySelector('[data-round-count="O2"]')!.textContent).toBe('1 dish · 1 refunded'); // ⚠️ 02a v1.1.33 DN-104: dishes (units)
    expect(head().textContent).toContain('Served');
  });
  it('every dish refunded → "Refunded · 2 items", never "Served"', () => {
    m = mount();
    show({ order: { ...served, lines: [sline('A', { refunded: true }), sline('B', { refunded: true })] } });
    expect(m.container.querySelector('[data-round-refunded="O2"]')!.textContent).toBe('Refunded');
    expect(head().textContent).not.toContain('Served');
    expect(m.container.querySelector('[data-round-count="O2"]')!.textContent).toBe('2 dishes'); // ⚠️ 02a v1.1.33 DN-104
  });
  it('the open round\'s served badge (mode served) of a refunded line reads "Refunded"', () => {
    m = mount();
    show({ order: t7, forceOpen: true });
    expect(m.text()).toContain('Refunded');
  });
});

// ⚠️ 03b v1.0.55 KR4-2, KR4-9, KR4-11
describe('[03b v1.0.55] the round names the late dish, an allergy and a dish made again', () => {
  const MIN = 60_000;
  const cooking = (over: Partial<SeatingOrder> = {}, line: Partial<SeatingLine> = {}): SeatingOrder => ({ ...served, promise_ms: NOW + 10 * MIN, late_queue_ms: null, late_dishes: [], lines: [sline('L1', { stage: 'cooking', served_at: null, ...line })], ...over });
  const eta = () => m.container.querySelector('.eta');

  it('[KR4-2] "Karahi 8 min late" before the promise is over; no line once the promise is past and no dish is late; else "Food at"', () => {
    m = mount();
    show({ nowMs: NOW, order: cooking({ late_dishes: [{ order_item_id: 'L1', name: 'Karahi', due_ms: NOW - 8 * MIN, orange_ms: NOW - 3 * MIN }] }) });
    expect(eta()?.textContent).toBe('Karahi 8 min late');
    show({ nowMs: NOW, order: cooking() });
    expect(eta()?.textContent).toMatch(/^Food at /);
    show({ nowMs: NOW, order: cooking({ promise_ms: NOW - MIN, in_flight: true }) });
    expect(eta()).toBeNull();
    show({ nowMs: NOW, order: cooking({ promise_ms: NOW - MIN, late_queue_ms: NOW - 2 * MIN }) });
    expect(eta()?.textContent).toBe('2 min late');
    const old = cooking({ promise_ms: NOW - MIN, in_flight: true });
    delete old.late_dishes;
    show({ nowMs: NOW, order: old });
    expect(eta()?.textContent).toBe('Food is late');
  });

  it('[KR4-9] an allergy in the order note and the kitchen note is the large one; any other note stays in quotes', () => {
    m = mount();
    show({ order: cooking({ order_note: 'Nut allergy!' }, { kitchen_note: 'no egg, allergic' }) });
    expect([...m.container.querySelectorAll('.allergy')].map((a) => a.querySelector('bdi')?.textContent)).toEqual(['Nut allergy!', 'no egg, allergic']);
    expect(m.container.querySelector('[data-note], [data-round-note]')).toBeNull();
    show({ order: cooking({ order_note: 'birthday' }, { kitchen_note: 'less oil' }) });
    expect(m.container.querySelector('.allergy')).toBeNull();
    expect(m.container.querySelector('[data-note]')?.textContent).toBe('“less oil”');
  });

  it('[KR4-11] a dish made again: its new ready time and how long the guest waits; once done only the wait', () => {
    m = mount();
    const made_again = { since_ms: NOW - 9 * MIN, ready_ms: NOW + 11 * MIN };
    show({ nowMs: NOW, order: cooking({}, { made_again }) });
    expect(m.container.querySelector('[data-made-again]')?.textContent).toBe('Made again · ready 3:26 PM · guest waits 9 min');
    show({ nowMs: NOW, order: cooking({}, { made_again, stage: 'done' }) });
    expect(m.container.querySelector('[data-made-again]')?.textContent).toBe('Made again · guest waits 9 min');
    show({ nowMs: NOW, order: cooking() });
    expect(m.container.querySelector('[data-made-again]')).toBeNull();
  });
});
