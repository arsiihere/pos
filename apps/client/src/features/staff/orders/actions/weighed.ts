import type { BranchConfig } from '@pos/events';
import type { SeatingLine } from '../contracts';
import type { WeightMode } from '../sheets/WeightChoice';

// ⚠️ 02b v1.0.66 QA28-7 (QA27 #45): a weighed item follows the owner's "Weighed when served" switch (01c
// `requires_weighing`, V18) the same way on the waiter tablet and the counter. One place for each value:
// - `weightStartMode`: the order sheet (the waiter's sheet and the counter's takeaway sheet) starts a NEW line of a
//   "weighed when served" item on "Weigh later" (the weight comes when it is served); an item without the switch is
//   weighed now (no "later"); an edited line keeps what it has (pending → later, weighed → now).
// - `weighedWhenServed`: whether a line's item has the switch (a pending weight is one; else the branch config).
// - `lineWeighable`: whether the line's weight can be set or corrected (02b §3.6 SetLineWeight) — the waiter's line
//   actions and the counter's token drawer both offer "Weigh" from it (the counter had no way to weigh: QA27 #45).

export function weightStartMode(requiresWeighing: boolean, initial: { quantity: number | null } | null): WeightMode {
  if (initial !== null) return initial.quantity === null && requiresWeighing ? 'later' : 'now';
  return requiresWeighing ? 'later' : 'now';
}

export function weighedWhenServed(line: Pick<SeatingLine, 'quantity' | 'item_id'>, config: Pick<BranchConfig, 'items'> | null | undefined): boolean {
  return line.quantity === null || (config?.items.find((i) => i.item_id === line.item_id)?.requires_weighing ?? false);
}

export function lineWeighable(
  line: Pick<SeatingLine, 'line_kind' | 'sale_unit' | 'return_of' | 'live_units' | 'comped_units' | 'removed_units' | 'voided_units' | 'quantity' | 'item_id'>,
  order: { billed: boolean },
  config: Pick<BranchConfig, 'items'> | null | undefined,
): boolean {
  return (
    line.line_kind === 'item' &&
    line.sale_unit !== 'piece' &&
    weighedWhenServed(line, config) &&
    line.return_of === null &&
    line.live_units > 0 &&
    line.comped_units + line.removed_units + line.voided_units === 0 &&
    !order.billed
  );
}
