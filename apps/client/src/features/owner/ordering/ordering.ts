import { parseQuantity, supplierShown } from '@pos/domain';
import { ORDERING_KEEP_DAYS_MAX, ORDERING_LEAD_DAYS_PRESET, ORDERING_QTY_MAX, ORDERING_SAFETY_BP_MAX, ORDERING_SAFETY_BP_PRESET, type LastRateWire, type PutStockOrderingRequest, type StockOrderingWire } from '@pos/events';
import type { StockUnit } from '../../../api/cloud-admin';
import { t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { day } from '../../suppliers/format';
import { iso, perText } from '../delivery-prices/prices';
import { quantityInput } from '../stock-items/stock';
import { quantityText } from '../../../i18n/units';

// 15 v0.3 O-1, O-3 (S-7, picture 55): the pure texts and checks of an item's limits, safety and suppliers at one branch.

export interface SupplierDraft {
  supplier_id: string;
  name: string;
  active: boolean;
  /** as typed, in kg / L / pieces; '' = no pack */
  pack: string;
  days: number;
  last_rate: LastRateWire;
}
export interface OrderingDraft {
  min: string;
  max: string;
  safety: string;
  /** ⚠️ 15 v0.4 O-45: whole days; '' = not set */
  keep: string;
  suppliers: SupplierDraft[];
}

const PRESET = String(ORDERING_SAFETY_BP_PRESET / 100);
const nameOf = (name: string) => supplierShown(name) ?? '';

/** What the page starts with. Numbers typed in another unit than the item has now are not shown again (O-3). */
export function draftOf(o: StockOrderingWire): OrderingDraft {
  const qty = (n: number | null) => (n === null || o.unit_changed ? '' : quantityInput(n, o.stock_unit));
  return {
    min: qty(o.min_qty),
    max: qty(o.max_qty),
    safety: o.safety_bp === null ? PRESET : String(o.safety_bp / 100),
    keep: o.keep_days === null ? '' : String(o.keep_days),
    suppliers: o.suppliers.map((s) => ({ supplier_id: s.supplier_id, name: nameOf(s.name), active: s.active, pack: qty(s.pack_qty), days: s.lead_days, last_rate: s.last_rate })),
  };
}

export const addedSupplier = (s: StockOrderingWire['not_listed'][number]): SupplierDraft => ({ supplier_id: s.supplier_id, name: nameOf(s.name), active: true, pack: '', days: ORDERING_LEAD_DAYS_PRESET, last_rate: s.last_rate });

/** null = nothing typed, NaN = not an amount from `min` up */
export function qtyOf(text: string, unit: StockUnit, min: number): number | null {
  if (text.trim() === '') return null;
  const parsed = parseQuantity(text, unit);
  return parsed.ok && parsed.value >= min && parsed.value <= ORDERING_QTY_MAX ? parsed.value : NaN;
}
/** whole hundredths of a percent, 0 – 50 %; empty = the preset */
function safetyOf(text: string): number | null {
  const v = text.trim();
  if (v === '' || v === PRESET) return null;
  const bp = /^\d{1,2}(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN;
  return bp <= ORDERING_SAFETY_BP_MAX ? bp : NaN;
}

/** 15 v0.4 O-45: 1 to 90; empty = none */
function keepOf(text: string): number | null {
  const v = text.trim();
  if (v === '') return null;
  const n = /^\d{1,2}$/.test(v) ? Number(v) : NaN;
  return n >= 1 && n <= ORDERING_KEEP_DAYS_MAX ? n : NaN;
}

export type OrderingErrors = Partial<Record<'min' | 'max' | 'safety' | 'keep', string>>;
export function checked(draft: OrderingDraft, unit: StockUnit): { errors: OrderingErrors } | { body: Omit<PutStockOrderingRequest, 'expected_version'> } {
  const [min_qty, max_qty, safety_bp, keep_days] = [qtyOf(draft.min, unit, 0), qtyOf(draft.max, unit, 1), safetyOf(draft.safety), keepOf(draft.keep)];
  const errors: OrderingErrors = {};
  if (Number.isNaN(min_qty)) errors.min = t('po.item.qty_wrong');
  if (Number.isNaN(max_qty)) errors.max = t('po.item.qty_wrong');
  if (min_qty === null && max_qty !== null) errors.min ??= t('po.item.min_too');
  if (max_qty === null && min_qty !== null) errors.max ??= t('po.item.both');
  if (min_qty !== null && max_qty !== null && max_qty <= min_qty) errors.max ??= t('po.item.max_wrong');
  if (Number.isNaN(safety_bp)) errors.safety = t('po.item.safety_wrong');
  if (Number.isNaN(keep_days)) errors.keep = t('po.item.keep_wrong');
  if (Object.keys(errors).length > 0) return { errors };
  return { body: { stock_unit: unit, min_qty, max_qty, safety_bp, keep_days, suppliers: draft.suppliers.map((s) => ({ supplier_id: s.supplier_id, pack_qty: qtyOf(s.pack, unit, 1), lead_days: s.days })) } };
}

const qtyText = (n: number, unit: StockUnit) => iso(unit === 'piece' ? `${quantityText(n, unit)} ${t('quantity.pcs')}` : `${quantityInput(n, unit)} ${t(unit === 'g' ? 'quantity.kg' : 'quantity.l')}`);

/** "When it falls to 5 kg, we order up to 20 kg."; null while the two limits do not make a sentence */
export function limitsText(draft: OrderingDraft, unit: StockUnit): string | null {
  const [min, max] = [qtyOf(draft.min, unit, 0), qtyOf(draft.max, unit, 1)];
  return min === null || max === null || !(max > min) ? null : fill(t('po.item.limits_say'), { min: qtyText(min, unit), max: qtyText(max, unit) });
}

export const daysText = (n: number): string => (n === 0 ? t('po.item.days_0') : n === 1 ? t('po.item.days_1') : fill(t('po.item.days_n'), { n: String(n) }));
/** "Pack 5 kg, comes after 1 day" */
export function packText(s: SupplierDraft, unit: StockUnit): string {
  const pack = qtyOf(s.pack, unit, 1);
  return fill(t('po.item.pack_days'), { pack: pack === null ? t('po.item.no_pack') : fill(t('po.item.pack'), { qty: qtyText(pack, unit) }), days: daysText(s.days) });
}
/** "last rate Rs 1,840/kg, 24 Dec"; none known is said, never 0 */
export const rateText = (rate: LastRateWire): string => (rate === null ? t('po.item.no_rate') : fill(t('po.item.last_rate'), { rate: perText(rate.display_per), date: day(rate.business_date) }));

export function moved(list: readonly SupplierDraft[], at: number, by: 1 | -1): SupplierDraft[] {
  const next = [...list];
  const [one] = next.splice(at, 1);
  next.splice(at + by, 0, one!);
  return next;
}
