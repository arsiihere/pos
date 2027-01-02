import { isDealOrderable, isItemOrderable, isOrderableByTime, type IsAvailable } from '@pos/domain';
import { availableStock, canServeFromStock, dayDraws, openDayStartMs, type EngineState } from '@pos/engine';
import { configForType, serviceChargeSetting, tableQrOf, type BranchConfig } from '@pos/events';
import type Database from 'better-sqlite3';
import { computeRulesAt, hubBilling } from '../billing/defaults.js';
import { itemAvailability } from '../projections/item-availability.js';

// 02q §6.1 (5), §6.2: the menu as a guest's phone gets it, and what cannot be ordered now. An allow-list: nothing of a
// station, a stock item, a recipe or a cost.

export interface GuestMenu {
  settings: {
    template: 'bands' | 'plain';
    confirm_popup: boolean;
    show_status: boolean;
    show_bill: boolean;
    default_serve: 'sync' | 'immediate';
    shortcuts: Array<{ shortcut_id: string; kind: 'call' | 'order'; name_en: string; name_ur: string; icon: string; item_id?: string; quantity?: number }>;
    note_chips: Array<{ chip_id: string; en: string; ur: string }>;
    /** PR-6: what the screen after the meal offers */
    repeat_category_ids: string[];
    after_meal_item_id: string | null;
  };
  /** B-3: what can be asked for; the owner's names */
  payment_modes: Array<{ mode_id: string; name: string }>;
  /** PR-1: what the notice "Prices in …" says */
  prices: { currency: string; exponent: number; tax_extra: boolean; service_charge_bp: number };
  categories: Array<{ category_id: string; name: string }>;
  groups: Array<{ group_id: string; category_id: string; name: string; description: string | null; item_ids: string[] }>;
  items: Array<{
    item_id: string;
    category_id: string;
    name: string;
    size: string | null;
    description: string | null;
    price_minor: number;
    unit: 'piece' | 'g' | 'ml';
    weighed: boolean;
    option_groups: string[];
    serves: { min: number; max: number } | null;
    /** G-1: offered after it is added; the quantity is for one of it */
    with: Array<{ item_id: string; quantity: number }>;
    order: number;
    /** §5.4: `/g/v1/media/<photo>` */
    photo: string | null;
  }>;
  option_groups: Array<{ group_id: string; name: string; min: number; max: number; options: Array<{ option_id: string; name: string; price_minor: number; max: number; is_default: boolean; linked: boolean }> }>;
  deals: Array<{ deal_id: string; category_id: string; name: string; description: string | null; price_minor: number; order: number; photo: string | null; parts: Array<{ deal_part_id: string; quantity: number; choices: Array<{ item_id: string; extra_price_minor: number }> }> }>;
  /** P-4: the dishes and deals with a video, the longest-cooking first; `small` = may play by itself */
  videos: Array<{ target_id: string; sha256: string; small: boolean }>;
}

const bySort = <T extends { sort_order: number }>(xs: readonly T[]): T[] => [...xs].sort((a, b) => a.sort_order - b.sort_order);

export function guestMenu(branch: BranchConfig, business_date: string, files: { photo(id: string): string | null; video(id: string): { sha256: string; small: boolean } | null } = { photo: () => null, video: () => null }): GuestMenu {
  const config = configForType(branch, 'dine_in'); // 20 P-13: a guest at a table sees the dine-in prices
  const photo = files.photo;
  const cook = new Map(config.items.map((i) => [i.item_id, i.cook_time_ms]));
  const longest = (d: BranchConfig['deals'][number]) => Math.max(0, ...d.parts.flatMap((p) => p.choices.map((c) => cook.get(c.item_id) ?? 0)));
  const qr = tableQrOf(config);
  const billing = hubBilling(config);
  const rules = computeRulesAt(billing, { business_date, tax_enabled: config.tax_enabled });
  const charge = serviceChargeSetting(billing.settings);
  const items = bySort(config.items);
  const deals = bySort(config.deals);
  const used = new Set([...items, ...deals].map((x) => x.category_id));
  return {
    settings: {
      template: qr.template,
      confirm_popup: qr.confirm_popup,
      show_status: qr.show_status,
      show_bill: qr.show_bill,
      default_serve: qr.default_serve,
      shortcuts: qr.shortcuts.map((s) => ({ shortcut_id: s.shortcut_id, kind: s.kind, name_en: s.name_en, name_ur: s.name_ur, icon: s.icon, ...(s.kind === 'order' ? { item_id: s.item_id, quantity: s.quantity } : {}) })),
      note_chips: qr.note_chips.map((c) => ({ chip_id: c.chip_id, en: c.en, ur: c.ur })),
      repeat_category_ids: qr.repeat_category_ids,
      after_meal_item_id: qr.after_meal_item_id,
    },
    payment_modes: bySort(billing.settings.payment_modes.filter((m) => m.is_active)).map((m) => ({ mode_id: m.mode_id, name: m.name })),
    prices: {
      currency: config.currency_code,
      exponent: billing.jurisdiction.currency_exponent,
      tax_extra: config.tax_enabled && !(rules?.prices_include_tax ?? true),
      service_charge_bp: charge.on ? charge.rate_bp : 0,
    },
    categories: bySort(config.categories).filter((c) => used.has(c.category_id)).map((c) => ({ category_id: c.category_id, name: c.name })),
    groups: bySort(config.variant_groups).map((g) => ({
      group_id: g.variant_group_id,
      category_id: g.category_id,
      name: g.name,
      description: g.description,
      item_ids: items.filter((i) => i.variant_group_id === g.variant_group_id).map((i) => i.item_id),
    })).filter((g) => g.item_ids.length > 0),
    items: items.map((i) => ({
      item_id: i.item_id,
      category_id: i.category_id,
      name: i.name,
      size: i.variant_name,
      description: i.description,
      price_minor: i.price_minor,
      unit: i.sale_unit,
      weighed: i.requires_weighing,
      option_groups: i.modifier_group_ids,
      order: i.sort_order,
      serves: i.serves ?? null,
      with: (i.companions ?? []).filter((c) => items.some((x) => x.item_id === c.item_id)).map((c) => ({ item_id: c.item_id, quantity: c.quantity })),
      photo: photo(i.item_id),
    })),
    option_groups: config.modifier_groups.map((g) => ({
      group_id: g.modifier_group_id,
      name: g.name,
      min: g.min_choices,
      max: g.max_choices,
      options: bySort(g.options).map((o) => ({ option_id: o.option_id, name: o.name, price_minor: o.price_minor, max: o.max_quantity, is_default: o.is_default, linked: o.linked_item_id !== null })),
    })),
    deals: deals.map((d) => ({
      deal_id: d.deal_id,
      category_id: d.category_id,
      name: d.name,
      description: d.description,
      price_minor: d.price_minor,
      order: d.sort_order,
      photo: photo(d.deal_id),
      parts: bySort(d.parts).map((p) => ({ deal_part_id: p.deal_part_id, quantity: p.quantity, choices: bySort(p.choices).map((c) => ({ item_id: c.item_id, extra_price_minor: c.extra_price_minor })) })),
    })),
    videos: [...items.map((i) => ({ target_id: i.item_id, ms: i.cook_time_ms })), ...deals.map((d) => ({ target_id: d.deal_id, ms: longest(d) }))]
      .flatMap(({ target_id, ms }) => {
        const film = files.video(target_id);
        return film === null ? [] : [{ target_id, ...film, ms }];
      })
      .sort((a, b) => b.ms - a.ms)
      .map(({ target_id, sha256, small }) => ({ target_id, sha256, small })),
  };
}

export type Why = 'off' | 'out_of_hours' | 'sold_out';

/** §6.2 `availability`: every dish and deal that cannot be ordered now. 1 statement (the staff's On / Off). */
export function unavailableNow(db: Database.Database, state: EngineState, config: BranchConfig, now: number, utc_offset_ms: number): Map<string, Why> {
  const items = Object.fromEntries(config.items.map((i) => [i.item_id, i]));
  const groups = Object.fromEntries(config.modifier_groups.map((g) => [g.modifier_group_id, g]));
  const categories = new Map(config.categories.map((c) => [c.category_id, c]));
  const stock = new Map(config.stock_items.map((s) => [s.stock_item_id, s]));
  const units = Object.fromEntries(config.stock_items.map((s) => [s.stock_item_id, s.stock_unit]));
  const on = itemAvailability(db, config.items.map((i) => i.item_id));
  const dayStart = openDayStartMs(state);
  const inHours = (x: { availability_windows: BranchConfig['items'][number]['availability_windows']; category_id: string }) => isOrderableByTime(x, categories.get(x.category_id) ?? null, now, utc_offset_ms);
  // the rule of 03a `reserveStock`: only a "sold out" dish is refused without stock, a "cook fresh" one is cooked
  const inStock = (item: BranchConfig['items'][number], quantity: number): boolean =>
    item.out_of_stock_behaviour !== 'sold_out' ||
    dayDraws(state, item, units).stock_draws.every((d) => {
      const s = stock.get(d.stock_item_id);
      return canServeFromStock(s === undefined ? 0 : availableStock(state, d.stock_item_id, dayStart, s), quantity, d.quantity_per_sale_unit);
    });
  const one = (item: BranchConfig['items'][number], quantity: number): Why | null => {
    const station = state.stations[item.station_id];
    const elsewhere = (config.stations.find((s) => s.station_id === item.station_id)?.alternates ?? []).length > 0;
    if (on.get(item.item_id) === false || (station?.paused === true && !elsewhere)) return 'off';
    if (!inHours(item)) return 'out_of_hours';
    return inStock(item, quantity) ? null : 'sold_out';
  };
  const available: IsAvailable = (id, quantity) => items[id] !== undefined && one(items[id], quantity) === null;
  const out = new Map<string, Why>();
  for (const item of config.items) {
    // a weighed dish has no weight yet: it is asked for one unit
    const why = one(item, 1) ?? (isItemOrderable(item, groups, items, 'line', 1, available) ? null : 'sold_out');
    if (why !== null) out.set(item.item_id, why);
  }
  for (const deal of config.deals) {
    if (!inHours(deal)) out.set(deal.deal_id, 'out_of_hours');
    else if (!isDealOrderable(deal, 1, groups, items, available, true)) {
      // the reason of the part that cannot be had, as the quote says it, when all its choices share one (QA P5-12)
      const part = deal.parts.map((p) => new Set(p.choices.map((c) => out.get(c.item_id)))).find((w) => !w.has(undefined));
      out.set(deal.deal_id, part?.size === 1 ? [...part][0]! : 'sold_out');
    }
  }
  return out;
}
