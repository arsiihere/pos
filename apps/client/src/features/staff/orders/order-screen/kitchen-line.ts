import type { BranchConfig } from '@pos/events';

/** ⚠️ 05 v1.0.74 QA16-24 (MINOR): a sent token has a kitchen line — an item NOT of a counter ("Ready at once") station; a
 *  token of counter items only (Kheer, Chai) has no kitchen ticket to follow, so no "Not printed · Kitchen printer" toast.
 *  An item not in the config (or a line with no item: a deal) counts as kitchen (the hub's answer decides then). */
export function hasKitchenLine(config: BranchConfig | null, lines: ReadonlyArray<{ item_id?: string | undefined }>): boolean {
  if (config === null) return true;
  return lines.some((l) => {
    const item = config.items.find((i) => i.item_id === l.item_id);
    return item === undefined || !config.stations.some((s) => s.station_id === item.station_id && (s as { is_counter?: boolean }).is_counter === true);
  });
}
