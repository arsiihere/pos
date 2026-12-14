import { describe, expect, it } from 'vitest';
import type { SeatingLine } from '../contracts';
import { atStageOne, REMOVE_BLOCK_KEY, removeBlock, isReady, isServed, lineBadges, lineStage, optionsText, readyCount, servable, stageText } from './stage';

// 02b v1.0.11 §8 Table view (frame Stages, Q4): every line stage is an icon + a word + a colour.

const OFFSET = 5 * 3_600_000; // the hub's zone (PKT)
const AT_828_PM = Date.UTC(2026, 10, 13, 15, 28); // 8:28 PM in the hub's zone

function sline(over: Partial<SeatingLine> = {}): SeatingLine {
  return {
    order_item_id: 'L1',
    order_id: 'O1',
    parent_order_item_id: null,
    line_kind: 'item',
    item_id: 'I1',
    deal_id: null,
    name: 'Seekh Kebab',
    sale_unit: 'piece',
    quantity: 4,
    units: 4,
    live_units: 4,
    comped_units: 0,
    removed_units: 0,
    voided_units: 0,
    returned_units: 0,
    refundable_minor: 140_000,
    comp_minor: 0,
    comp_voided_minor: 0,
    removed_minor: 0,
    refund_minor: 0,
    line_total_minor: 140_000,
    billed_minor: 140_000,
    return_of: null,
    served_from_zone_id: null,
    zone_served: false,
    added_at: AT_828_PM - 20 * 60_000,
    served_at: null,
    served_source: null,
    is_food: true,
    kitchen_note: null,
    stage: 'added',
    fired: false,
    ...over,
  };
}

const word = (line: SeatingLine) => {
  const s = lineStage(line);
  return s === null ? null : { text: stageText(s, OFFSET), tone: s.tone, icon: s.icon };
};

describe('[02b §8 Table view] line stages', () => {
  it('[02b §8 Table view] stages in words, icon + word (Stages)', () => {
    expect(word(sline({ stage: 'added', fired: false }))).toEqual({ text: 'Later', tone: 'mute', icon: 'clock' });
    // ⚠️ 02a v1.1.15 DN-22 (QA D1-31): a held round's unfired line reads "Held" ("held — after karahi"); a fired one is sent
    expect(lineStage(sline({ stage: 'added', fired: false }), 'held')).toEqual({ key: 'stage.held', tone: 'warn', icon: 'clock' });
    expect(stageText(lineStage(sline({ stage: 'added', fired: false }), 'after')!, 0)).toBe('held — after karahi');
    expect(lineStage(sline({ stage: 'added', fired: true }), 'held')?.key).toBe('stage.sent');
    expect(word(sline({ stage: 'added', fired: true }))).toEqual({ text: 'Sent to kitchen', tone: 'info', icon: 'send' });
    expect(word(sline({ stage: 'cooking', fired: true }))).toEqual({ text: 'Cooking', tone: 'warn', icon: 'pulse' });
    expect(word(sline({ stage: 'done', fired: true }))).toEqual({ text: 'Ready', tone: 'ok', icon: 'checkc' });
    expect(word(sline({ stage: 'served', fired: true, served_at: AT_828_PM }))).toEqual({ text: 'Served · 8:28 PM', tone: 'mute', icon: 'check' });
    // ⚠️ 02b v1.0.42 DN-4 (02a v1.1.15 DN-22 #115): a line a person served names them; estimated / no name → the time
    expect(word({ ...sline({ stage: 'served', fired: true, served_at: AT_828_PM }), served_by_name: 'Owais' })).toEqual({ text: 'Served · Owais', tone: 'mute', icon: 'check' });
    expect(word({ ...sline({ stage: 'served', fired: true, served_at: AT_828_PM }), served_by_name: null })).toEqual({ text: 'Served · 8:28 PM', tone: 'mute', icon: 'check' });
    expect(word(sline({ stage: 'returned', fired: true, served_at: AT_828_PM, returned_units: 4 }))).toEqual({ text: 'Sent back', tone: 'danger', icon: 'undo' });
    // served more than 30 min ago: the order left the engine (E-7)
    expect(word(sline({ stage: 'out_of_engine', served_at: AT_828_PM }))).toEqual({ text: 'Served · closed', tone: 'mute', icon: 'lock' });
    // an abandoned order's unserved line (O16): still servable
    expect(word(sline({ stage: 'out_of_engine', served_at: null }))).toEqual({ text: 'Not tracked', tone: 'mute', icon: 'info' });
    expect(word(sline({ stage: null, zone_served: true, served_at: AT_828_PM, served_source: 'zone' }))).toEqual({
      text: 'From the counter · Served',
      tone: 'ok',
      icon: 'tray',
    });
    // no station: never in the engine
    expect(word(sline({ stage: null }))).toEqual({ text: 'No kitchen — serve when ready', tone: 'mute', icon: 'info' });
    expect(word(sline({ quantity: null, sale_unit: 'g', units: 1, live_units: 1, line_total_minor: null, billed_minor: 0, refundable_minor: 0 }))).toEqual({
      text: 'Weight pending',
      tone: 'warn',
      icon: 'warn',
    });
    // a deal header's stage lives in its parts; a no-station option child follows its parent; a removed line has its badge
    expect(word(sline({ line_kind: 'deal', stage: null }))).toBeNull();
    expect(word(sline({ line_kind: 'option_child', parent_order_item_id: 'L0', stage: null }))).toBeNull();
    expect(word(sline({ live_units: 0, removed_units: 4, stage: 'removed' }))).toBeNull();

    expect(lineBadges(sline({ comped_units: 1 }))).toEqual([{ text: 'Comped ×1', tone: 'brand', icon: 'checkc' }]);
    expect(lineBadges(sline({ live_units: 0, removed_units: 4 }))).toEqual([{ text: 'Removed', tone: 'mute', icon: 'x' }]);
    expect(lineBadges(sline({ return_of: 'L0' }))).toEqual([{ text: 'Replacement', tone: 'info', icon: 'repeat' }]);
  });

  it('[02b §3.5, §3.7] servable, ready and stage-1 lines', () => {
    expect(servable(sline({ stage: 'added', fired: false }))).toBe(false);
    expect(servable(sline({ stage: 'added', fired: true }))).toBe(true);
    expect(servable(sline({ stage: 'done', fired: true }))).toBe(true);
    expect(servable(sline({ stage: 'served', fired: true, served_at: AT_828_PM }))).toBe(false);
    expect(servable(sline({ stage: 'out_of_engine' }))).toBe(true);
    expect(servable(sline({ stage: null }))).toBe(true);
    expect(servable(sline({ line_kind: 'deal', stage: null }))).toBe(false);
    expect(servable(sline({ live_units: 0, removed_units: 4, stage: 'removed', fired: true }))).toBe(false);
    expect(isReady(sline({ stage: 'done' }))).toBe(true);
    expect(isServed(sline({ served_at: AT_828_PM }))).toBe(true);

    const deal = sline({ order_item_id: 'D', line_kind: 'deal', stage: null });
    const part = (stage: SeatingLine['stage']) => sline({ order_item_id: `P-${String(stage)}`, line_kind: 'deal_part', parent_order_item_id: 'D', stage });
    expect(atStageOne(sline({ stage: 'added', fired: true }), [])).toBe(true);
    expect(atStageOne(sline({ stage: 'cooking' }), [])).toBe(false);
    expect(atStageOne(deal, [deal, part('added'), part('added')])).toBe(true);
    expect(atStageOne(deal, [deal, part('added'), part('cooking')])).toBe(false);

    // ready n / m (02b §6.16 AD-39 R3): deal headers left out, a line is ready when served or done
    expect(readyCount([deal, part('done'), part('added'), sline({ order_item_id: 'X', served_at: AT_828_PM, stage: 'served' })])).toEqual({ n: 2, m: 3 });
  });

  it('[02b v1.0.64 DN-B89] a line on a printed check bill is past stage 1 with its words, before a kitchen ticket; a deal by any part', () => {
    const shown = sline({ order_item_id: 'S', stage: 'added', fired: false, check_printed: true });
    expect([atStageOne(shown, [shown]), removeBlock(shown, [shown])]).toEqual([false, 'check_printed']);
    const both = sline({ order_item_id: 'B', stage: 'added', ticket_printed: true, check_printed: true });
    expect(removeBlock(both, [both])).toBe('check_printed');
    const deal = sline({ order_item_id: 'D', line_kind: 'deal', stage: null, check_printed: true });
    const part = sline({ order_item_id: 'P', line_kind: 'deal_part', parent_order_item_id: 'D', stage: 'added', check_printed: true });
    expect(removeBlock(deal, [deal, part])).toBe('check_printed');
    expect(REMOVE_BLOCK_KEY.check_printed).toBe('remove.check_void');
  });

  it('[02b v1.0.61 DN-B82, QA24-6] a printed line is past stage 1 (the hub\'s readOrder ticket_printed), with its words; started → cooking; free → null', () => {
    const printed = sline({ order_item_id: 'K', stage: 'added', fired: true, ticket_printed: true });
    expect(atStageOne(printed, [printed])).toBe(false);
    expect(removeBlock(printed, [printed])).toBe('printed');
    const free = sline({ order_item_id: 'T', stage: 'added', fired: true, ticket_printed: false });
    expect([atStageOne(free, [free]), removeBlock(free, [free])]).toEqual([true, null]);
    const older = sline({ order_item_id: 'O', stage: 'added', fired: true }); // an older hub: no flag → the stage rule
    expect(removeBlock(older, [older])).toBeNull();
    const cooking = sline({ order_item_id: 'C', stage: 'cooking', fired: true });
    expect(removeBlock(cooking, [cooking])).toBe('cooking');
    const item = sline({ order_item_id: 'I', stage: 'added' });
    const child = sline({ order_item_id: 'R', line_kind: 'option_child', parent_order_item_id: 'I', stage: 'added', ticket_printed: true });
    expect(removeBlock(item, [item, child])).toBe('printed');
  });

  it('[02b §3.5] Remove follows the hub rule: an unserved no-station line and a deal with a no-station part are stage 1', () => {
    // a drink with no station: never in the engine (stage null)
    expect(atStageOne(sline({ stage: null, served_at: null }), [])).toBe(true);
    expect(atStageOne(sline({ stage: null, served_at: AT_828_PM }), [])).toBe(false);
    // an order out of the engine (abandoned / exited) → out_of_engine
    expect(atStageOne(sline({ stage: 'out_of_engine' }), [])).toBe(false);
    const deal = sline({ order_item_id: 'D', line_kind: 'deal', stage: null });
    const drink = sline({ order_item_id: 'P1', line_kind: 'deal_part', parent_order_item_id: 'D', stage: null });
    const handi = sline({ order_item_id: 'P2', line_kind: 'deal_part', parent_order_item_id: 'D', stage: 'added' });
    expect(atStageOne(deal, [deal, drink, handi])).toBe(true);
    expect(atStageOne(deal, [deal, { ...drink, served_at: AT_828_PM }, handi])).toBe(false);
    // an item whose option child (own station) is cooking: the cascade would be refused
    const karahi = sline({ order_item_id: 'K', stage: 'added' });
    const extra = sline({ order_item_id: 'X', line_kind: 'option_child', parent_order_item_id: 'K', stage: 'cooking' });
    expect(atStageOne(karahi, [karahi, extra])).toBe(false);
  });

  it('[02b §6.15] optionsText joins the plain options, ×n above 1', () => {
    expect(optionsText(sline({ options: [{ name: 'No onion', quantity: 1 }, { name: 'Less spicy', quantity: 1 }] }))).toBe('+ No onion · Less spicy');
    expect(optionsText(sline({ options: [{ name: 'Extra raita', quantity: 2 }] }))).toBe('+ Extra raita ×2');
    expect(optionsText(sline({ options: [] }))).toBeNull();
    expect(optionsText(sline())).toBeNull();
  });
});

describe('[05 v1.0.61 QA8-9 R8-9] a fired line whose kitchen ticket did not print', () => {
  it('"Not printed · Kitchen printer" in place of "Sent to kitchen"; printed (null / absent) stays "Sent to kitchen"', () => {
    const stuck = lineStage(sline({ stage: 'added', fired: true, not_printed_on: 'Kitchen printer' }))!;
    expect(stuck).toMatchObject({ key: 'stage.not_printed', tone: 'warn' });
    expect(stageText(stuck, OFFSET)).toBe('Not printed · Kitchen printer');
    expect(lineStage(sline({ stage: 'added', fired: true, not_printed_on: null }))?.key).toBe('stage.sent');
    expect(lineStage(sline({ stage: 'added', fired: true }))?.key).toBe('stage.sent');
    expect(lineStage(sline({ stage: 'added', fired: false, not_printed_on: 'Kitchen printer' }))?.key).toBe('stage.later');
  });
});

// ⚠️ 02a v1.1.33 DN-103 (QA25T-16): after the day close, T1 / T3 / T6's handed-over lines read "Not tracked" (the engine let
// the order go: `out_of_engine`). A line's chip reads its hand-over before its engine stage — the box and the chip agree.
describe('[02a v1.1.33 DN-103, QA25T-16] lineChip: the hand-over before the engine stage', () => {
  it('an out_of_engine line in handed_item_ids reads "With you"; at the Pass "Ready at the Pass"; the counter\'s "Counter ready"; else its stage', async () => {
    const { lineChip } = await import('./stage');
    const { serveWhere } = await import('../../tables/sheet/u3-model');
    const line = sline({ stage: 'out_of_engine', fired: true });
    const tile = { handed_item_ids: ['L1'], counter_item_ids: [] };
    expect(lineChip(line, serveWhere(line, tile))?.key).toBe('stage.with_you');
    expect(stageText(lineChip(line, serveWhere(line, tile))!, OFFSET)).toBe('With you');
    const done = sline({ stage: 'done', fired: true });
    expect(lineChip(done, serveWhere(done, { handed_item_ids: [], counter_item_ids: [] }))?.key).toBe('stage.at_pass');
    expect(lineChip(done, serveWhere(done, { handed_item_ids: [], counter_item_ids: ['L1'] }))?.key).toBe('stage.counter_ready');
    // neither handed nor served: the engine's word, as before
    expect(lineChip(line, serveWhere(line, { handed_item_ids: [], counter_item_ids: [] }))?.key).toBe('stage.not_tracked');
    // served wins over everything (never "With you" once served)
    const served = sline({ stage: 'out_of_engine', served_at: AT_828_PM, fired: true });
    expect(lineChip(served, serveWhere(served, tile))?.key).toBe('stage.served_closed');
    // no tile known (an older hub / no map): the stage alone
    expect(lineChip(done, null)).toEqual(lineStage(done));
  });
});

// ⚠️ 02a v1.1.33 DN-104 (QA25T-21): T6's green box said "14 dishes", its round "Served · 11 items" (units vs lines)
describe('[02a v1.1.33 DN-104, QA25T-21] one unit: dishes = units', () => {
  it('an 11-line round of 14 units counts 14 dishes — the box\'s serveGroups count of the same lines', async () => {
    const { dishCount, roundServedCounts } = await import('./stage');
    const { serveGroups } = await import('../../tables/sheet/u3-model');
    const lines = Array.from({ length: 11 }, (_, i) => sline({ order_item_id: `L${i}`, name: `D${i}`, units: i < 3 ? 2 : 1, live_units: i < 3 ? 2 : 1, stage: 'done', fired: true }));
    expect(dishCount(lines)).toBe(14);
    const box = serveGroups([{ order_id: 'O1', lines, held: false, billed: false } as never], { handed_item_ids: lines.map((l) => l.order_item_id), counter_item_ids: [] });
    expect(box.with_you.dishes).toBe(dishCount(lines));
    const served = lines.map((l) => ({ ...l, stage: 'served' as const, served_at: AT_828_PM }));
    expect(roundServedCounts(served)).toEqual({ served: 14, refunded: 0 });
    // a deal counts its parts, never its header; an option child never on its own
    expect(dishCount([sline({ line_kind: 'deal', live_units: 1 }), sline({ line_kind: 'deal_part', live_units: 1 }), sline({ line_kind: 'deal_part', live_units: 2 }), sline({ line_kind: 'option_child', live_units: 1 })])).toBe(3);
  });
});
