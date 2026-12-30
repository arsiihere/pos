import type { InventoryDayResponse, InventoryReplacement, PriceReceiptRequest, ReceiptWire, ReceiveGoodsRequest, RecordWasteRequest } from '@pos/events';
import { t, type MessageKey } from '../../i18n';
import { parseRupees } from '../owner/money';
import { amountOf, billView, goodOf, isOut, moreBad, rupees, type BillItem, type Goods } from './bill';
import type { Line, MoveForm, OpenForm, PriceForm, ReceiveForm, Settle, UndoForm } from './draft';
import { unwritten } from './order-goods';
import type { PickItem } from './parts';
import { fillLine, itemText, lastPrice, parseQty, qtyText, readQty } from './qty';

// 08 v1.4 Part D S3, S4, S11, §6.1 – §6.5 with §8.3 – §8.7: the forms of the Inventory screen as payloads. ⚠️ 08 v1.4.8
// moved here from InventoryScreen.tsx: Deliveries sends them too. What a person confirmed is a set of words: an item's
// id = its large quantity (S19), `price:<id>` = its rate (E5-4), `bill` = the bill's difference (E5-3), `removed` =
// amounts taken away (E5-8), `same` = another bill of the same amount (14 P-15), `sent_back` = other goods (14 P-16).

/** `at`: the box the line is about (its `name`), or the reason (S1a-8) */
export type Built<T> = { ok: true; payload: T } | { ok: false; error: string; at: string };

export type FormItem = PickItem & BillItem & { track_piece_count: boolean };

/** the day's items for a form: those counted daily first, then every other ingredient and packet (E3-16) */
export function rawItems(view: InventoryDayResponse): FormItem[] {
  const of = (x: InventoryDayResponse['a_items'][number] | InventoryDayResponse['other_items'][number]) => ({ stock_item_id: x.stock_item_id, name: x.name, code: x.code, stock_unit: x.stock_unit, units: x.units, track_piece_count: x.track_piece_count, last_delivery: x.last_delivery });
  return [...view.a_items.map(of), ...view.other_items.map((x): FormItem => ({ ...of(x), other: { price: x.last_delivery === null ? null : lastPrice(x.last_delivery.display_per) } }))];
}
export const cookedItems = (view: InventoryDayResponse): FormItem[] =>
  view.cooked_items.map((c) => ({ stock_item_id: c.stock_item_id, name: c.name, code: null, stock_unit: c.stock_unit, units: [{ unit_name: c.stock_unit, num: '1', den: '1' }], track_piece_count: false, last_delivery: null }));

/** E5-17, E5-18: a receipt's items in the units they came in, over the day's; a "last time" is never this receipt itself */
export function withReceipt(items: readonly FormItem[], r: ReceiptWire): FormItem[] {
  const out = items.map((x) => ({ ...x }));
  for (const l of r.lines) {
    let at = out.find((x) => x.stock_item_id === l.stock_item_id);
    if (at === undefined) out.push((at = { stock_item_id: l.stock_item_id, name: l.name, code: null, stock_unit: l.stock_unit, units: [{ unit_name: l.stock_unit, num: '1', den: '1' }], track_piece_count: l.piece_count !== null, last_delivery: null }));
    at.last_delivery = l.last_delivery;
    if (!at.units.some((u) => u.unit_name === l.unit_name)) at.units = [...at.units, { unit_name: l.unit_name, num: String(l.conv_num), den: String(l.conv_den) }];
  }
  return out;
}

export const EMPTY_LINE: Line = { stock_item_id: '', unit: '', qty: '', pieces: '', price: '' };
/** §3.3: 1 … 20 entries per command */
export const CHUNK = 20;


export function newMove(kind: MoveForm['kind']): MoveForm {
  if (kind === 'receive') return { kind, day: null, supplier: '', lines: [EMPTY_LINE] };
  if (kind === 'transfer') return { kind, day: null, from: '', lines: [EMPTY_LINE] };
  return { kind, day: null, stage: 'raw', line: EMPTY_LINE, reason: null, note: '' };
}

/** S1a-4: nothing typed or picked on this row (text typed in its search is not nothing) */
export const isBlank = (l: Line): boolean => l.stock_item_id === '' && l.qty.trim() === '' && l.pieces.trim() === '' && l.price.trim() === '' && (l.rate ?? '').trim() === '' && (l.search ?? '').trim() === '';

/** ⚠️ 15 v0.3 O-18a: an order was picked, and nothing is said of any of its goods */
const untouchedOrder = (f: MoveForm): boolean => f.kind === 'receive' && (f.orders ?? []).length > 0 && f.lines.every((l) => isBlank(l) || (l.qty.trim() === '' && l.absent !== true && l.bad === undefined && l.pieces.trim() === ''));
export const isEmptyMove = (f: MoveForm): boolean => untouchedOrder(f) || (f.kind === 'waste' ? isBlank(f.line) && f.reason === null && f.note === '' : f.lines.every(isBlank) && (f.kind !== 'receive' || (f.total ?? '').trim() === '') && (f.kind === 'receive' ? f.supplier : f.from) === '');

/** what the box named `at` holds now, with its row's item (a row moved by a removed one is not the same box) */
export function valueAt(f: OpenForm | null, at: string): string | null {
  if (f === null) return null;
  if (f.kind === 'undo') return at === 'undo-note' ? f.note : valueAt(f.correct, at);
  if (f.kind === 'price') return at === 'price-note' ? f.note : valueAt(f.goods, at);
  if (f.kind === 'bill') return valueAt(f.goods, at);
  if (at === 'amounts') return f.kind === 'receive' ? JSON.stringify([f.total ?? '', ...f.lines.map((l) => [l.price, l.rate ?? ''])]) : null; // QA P5-01: any of them
  if (at === 'supplier') return f.kind === 'receive' ? `${f.supplier_id ?? ''} ${f.supplier}` : null;
  if (at === 'paid-note') return f.kind === 'receive' ? `${f.settle ?? ''} ${f.paid_note ?? ''}` : null;
  if (at === 'total') return f.kind === 'receive' ? (f.total ?? '') : null;
  if (at === 'reason') return f.kind === 'waste' ? f.reason : null;
  if (at === 'note') return f.kind === 'waste' ? `${f.reason} ${f.note}` : null;
  // QA 26b: a line that names items ("has:A,B") stands while they do
  if (at.startsWith('has:')) return at.slice(4).split(',').filter((id) => f.kind !== 'waste' && f.lines.some((l) => l.stock_item_id === id)).join(',');
  const [box, i] = at.split('.');
  const l = f.kind === 'waste' ? f.line : f.lines[Number(i)];
  if (l === undefined) return null;
  // QA P5-14: a quantity is read with its unit, an amount and a rate with both; "Did not come" answers it too (QA P8B-17)
  const qty = `${l.qty} ${l.unit}`;
  return `${l.stock_item_id} ${box === 'search' ? (l.search ?? '') : box === 'price' || box === 'rate' ? `${l.price} ${l.rate ?? ''} ${qty}` : box === 'pieces' ? l.pieces : l.absent === true ? 'absent' : `${qty} ${l.bad?.qty ?? ''}`}`;
}

/** S3 lines from the form, as typed; `receive` = with pieces and amounts */
export function buildLines(lines: readonly Line[], items: readonly FormItem[], receive: boolean, confirm: ReadonlySet<string>): Built<ReceiveGoodsRequest['lines']> {
  const out: ReceiveGoodsRequest['lines'] = [];
  const none = lines.every(isBlank);
  for (const [i, l] of lines.entries()) {
    if ((!none && isBlank(l)) || isOut(l)) continue; // ⚠️ 15 v0.3 O-26: nothing of it goes into the stock
    const of = items.find((x) => x.stock_item_id === l.stock_item_id);
    const name = of?.name ?? '';
    // S1a-8: a bad number marks its own box and names the item
    const bad = (box: 'qty' | 'price' | 'rate' | 'pieces', key: MessageKey) => ({ ok: false, error: fillLine(t(key), { name }), at: `${box}.${i}` }) as const;
    if (l.stock_item_id === '' && (l.search ?? '').trim() !== '') return { ok: false, error: t('inventory.f.unpicked'), at: `search.${i}` };
    if (l.stock_item_id === '' || l.unit === '') return { ok: false, error: t('inventory.err.validation'), at: `search.${i}` };
    const read = readQty(l.qty, of, l.unit);
    if (!read.ok) return bad('qty', read.why);
    if (l.bad !== undefined) {
      // ⚠️ 15 v0.3 O-26: the bad is a number of the same unit, and never more than what came
      const b = readQty(l.bad.qty, of, l.unit);
      if (!b.ok) return bad('qty', b.why);
      if (moreBad(l)) return bad('qty', 'po.bad.more_than');
    }
    const line: ReceiveGoodsRequest['lines'][number] = { stock_item_id: l.stock_item_id, unit_name: l.unit, ...(l.bad === undefined ? read.q : goodOf(l)!) };
    if (receive && of !== undefined) {
      if (of.track_piece_count) {
        // S4: `piece_count` 1 … 100 000 required on a piece-tracked line
        if (l.pieces.trim() === '') return bad('pieces', 'inventory.err.pieces_required');
        const pieces = parseQty(l.pieces);
        if (pieces === null || pieces.qty_den !== 1 || pieces.qty_num < 1 || pieces.qty_num > 100_000) return bad('pieces', 'inventory.count.bad_number');
        line.piece_count = pieces.qty_num;
      }
      const a = amountOf(l, of);
      if (a.k === 'bad') return bad(a.at, a.why);
      if (a.k === 'typed') line.price_total_minor = String(a.minor);
      if (a.k === 'typed' && confirm.has(`price:${l.stock_item_id}`)) line.confirm_large_price = true;
    }
    if (confirm.has(l.stock_item_id)) line.confirm_large = true;
    out.push(line);
  }
  return { ok: true, payload: out };
}

type GoodsBody = Pick<ReceiveGoodsRequest, 'lines' | 'bill_total_minor' | 'rounded' | 'confirm_bill_difference' | 'refused'>;

/** ⚠️ 15 v0.3 O-26: the bad goods as they are sent; without a good line of the item they are never in this bill */
function refusedOf(f: ReceiveForm): NonNullable<ReceiveGoodsRequest['refused']> {
  const typed = f.lines.flatMap((l) => {
    const q = l.bad === undefined || l.absent === true ? null : parseQty(l.bad.qty);
    return q === null || q.qty_num === 0 ? [] : [{ stock_item_id: l.stock_item_id, unit_name: l.unit, ...q, charged: l.bad!.charged && !isOut(l) }];
  });
  return [...typed, ...(f.refused_only ?? []).filter((x) => !typed.some((y) => y.stock_item_id === x.stock_item_id))];
}

const badTotal = (why: MessageKey) => ({ ok: false, error: fillLine(t(why), { name: t('inventory.bill.total') }), at: 'total' }) as const;

/** E5-14: a delivery as it is sent: the grey amounts only when the bill confirms them */
export function buildGoods(f: ReceiveForm, items: readonly FormItem[], confirm: ReadonlySet<string>): Built<GoodsBody> {
  const lines = buildLines(f.lines, items, true, confirm);
  if (!lines.ok) return lines;
  if (lines.payload.length === 0) return { ok: false, error: t('po.recv.nothing'), at: 'total' };
  const refused = refusedOf(f);
  const bill = billView(f, items);
  if (bill.totalBad !== null) return badTotal(bill.totalBad);
  if (bill.state.k === 'match') {
    const rows = f.lines.filter((l) => !isBlank(l) && !isOut(l));
    lines.payload.forEach((p, i) => {
      const a = amountOf(rows[i]!, items.find((x) => x.stock_item_id === p.stock_item_id)!);
      if (a.k !== 'grey') return;
      p.price_total_minor = String(a.minor);
      if (confirm.has(`price:${p.stock_item_id}`)) p.confirm_large_price = true;
    });
  }
  return {
    ok: true,
    payload: {
      lines: lines.payload,
      ...(bill.total !== null && { bill_total_minor: String(bill.total) }),
      ...(bill.state.k === 'match' && bill.state.rounded !== null && { rounded: true as const }),
      ...(confirm.has('bill') && { confirm_bill_difference: true }),
      ...(refused.length > 0 && { refused }),
    },
  };
}

/** 14 P-19, KR-24: with an amount all four, with one to follow the two that need none */
export function settleChoices(f: ReceiveForm, items: readonly FormItem[]): readonly Settle[] {
  const bill = billView(f, items);
  const rows = f.lines.filter((l) => l.stock_item_id !== '' && !isOut(l));
  const typed = rows.length > 0 && rows.every((l) => {
    const item = items.find((x) => x.stock_item_id === l.stock_item_id);
    return item !== undefined && amountOf(l, item).k === 'typed';
  });
  return bill.totalBad === null && (bill.total !== null || typed) ? ['later', 'counter', 'owner', 'petty_cash'] : ['later', 'petty_cash'];
}
/** 14 P-19: what was chosen, else the preset */
export function settleOf(f: ReceiveForm, may: readonly Settle[]): Settle {
  const v = f.settle ?? (f.daily === true ? 'counter' : 'later');
  return may.includes(v) ? v : 'later';
}

const noSupplier = () => ({ ok: false, error: t('kh.err.supplier'), at: 'supplier' }) as const;
type SupplierPart = Pick<ReceiveGoodsRequest, 'supplier_id' | 'settle' | 'note' | 'confirm_same' | 'purchase'>;
/** ⚠️ 15 v0.3 O-18, O-23: absent = nobody said, so the hub asks when an order is open */
const purchaseOf = (f: ReceiveForm): Pick<ReceiveGoodsRequest, 'purchase'> =>
  (f.orders ?? []).length > 0 ? { purchase: { orders: f.orders!.map(({ order_id, seen_seq }) => ({ order_id, seen_seq })), ...(f.rest !== undefined && { rest: f.rest }) } } : f.separate === true ? { purchase: { separate: true } } : {};
const sure = (confirm: ReadonlySet<string>) => confirm.has('same') && { confirm_same: true as const };

/** ⚠️ 14 v0.3 P-19: a new delivery with its supplier. A name that is typed and not picked is not dropped unseen. */
export function buildReceive(f: ReceiveForm, items: readonly FormItem[], confirm: ReadonlySet<string>): Built<GoodsBody & SupplierPart> {
  if (f.supplier_id === undefined && f.supplier.trim() !== '') return noSupplier();
  // ⚠️ 15 v0.3 O-18a: of the picked orders every item is written, or it did not come
  const at = unwritten(f);
  if (at >= 0) return { ok: false, error: fillLine(t('po.recv.empty'), { name: items.find((x) => x.stock_item_id === f.lines[at]!.stock_item_id)?.name ?? '' }), at: `qty.${at}` };
  const active = f.lines.flatMap((l, i) => (isBlank(l) || l.absent === true ? [] : [i]));
  if (active.length > CHUNK) return { ok: false, error: t('inventory.f.max_lines'), at: `qty.${active.at(-1)}` };
  const g = buildGoods(f, items, confirm);
  if (!g.ok || f.supplier_id === undefined) return g;
  const settle = settleOf(f, settleChoices(f, items));
  const note = (f.paid_note ?? '').trim();
  if (settle === 'owner' && note === '') return { ok: false, error: t('kh.err.note'), at: 'paid-note' };
  return { ok: true, payload: { ...g.payload, supplier_id: f.supplier_id, settle, ...(settle === 'owner' && { note }), ...sure(confirm), ...purchaseOf(f) } };
}

/** ⚠️ 14 v0.3 P-10: a correction names a supplier only when it is another one; `settle` when there was none */
function supplierOfReplacement(f: ReceiveForm, r: ReceiptWire): Built<{ supplier_name_freetext?: string; supplier_id?: string; settle?: 'later' | 'petty_cash' }> {
  const had = r.bill?.supplier_id ?? null;
  if (f.supplier_id === undefined) {
    if (had !== null || (f.supplier.trim() !== '' && f.supplier !== r.supplier)) return noSupplier();
    return { ok: true, payload: f.supplier.trim() === '' ? {} : { supplier_name_freetext: f.supplier } };
  }
  if (f.supplier_id === had) return { ok: true, payload: {} };
  return { ok: true, payload: { supplier_id: f.supplier_id, ...(had === null && { settle: f.settle === 'petty_cash' ? 'petty_cash' : 'later' }) } };
}
/** the one amount of a delivery as it is sent; null = to follow */
const wholeOf = (p: GoodsBody): bigint | null => {
  if (p.bill_total_minor !== undefined) return BigInt(p.bill_total_minor);
  return p.lines.some((l) => l.price_total_minor === undefined) ? null : p.lines.reduce((s, l) => s + BigInt(l.price_total_minor!), 0n);
};

export type WasteFields = Omit<RecordWasteRequest, 'business_day_id'>;
export function buildWaste(f: Extract<MoveForm, { kind: 'waste' }>, items: readonly FormItem[], confirm: ReadonlySet<string>): Built<WasteFields> {
  const built = buildLines([f.line], items, false, confirm);
  if (!built.ok) return built;
  if (f.reason === null) return { ok: false, error: t('inventory.f.reason_missing'), at: 'reason' };
  // S1a-15 D-3: "Other" says nothing without its note
  if (f.reason === 'other' && f.note.trim() === '') return { ok: false, error: t('inventory.undo.note_missing'), at: 'note' };
  const l = built.payload[0]!;
  const p: WasteFields = { stage: f.stage, stock_item_id: l.stock_item_id, unit_name: l.unit_name, qty_num: l.qty_num, qty_den: l.qty_den ?? 1, reason: f.reason };
  if (f.note !== '') p.note = f.note;
  if (l.confirm_large === true) p.confirm_large = true;
  return { ok: true, payload: p };
}

/** amounts that a change takes away, in words: "Rs 14,000 for Chicken" (E5-17, E5-18) */
const goneLine = (minor: string, name: string): string => fillLine(t('inventory.gone.line'), { money: `Rs ${rupees(BigInt(minor))}`, name });
const goneTotal = (minor: string): string => fillLine(t('inventory.gone.total'), { money: `Rs ${rupees(BigInt(minor))}` });

/** 14 P-16: the change lowers the delivery; what was already taken off for goods sent back, else 0 */
function lowered(r: ReceiptWire, now: Parameters<typeof wholeOf>[0]): number {
  const whole = wholeOf(now);
  return r.amount_minor !== null && whole !== null && whole < BigInt(r.amount_minor) ? (r.bill?.sent_back_minor ?? 0) : 0;
}

/** S19 replacement: the reversed command's payload without command fields (a waste takes the reversed event's day). */
export function buildReplacement(f: UndoForm, items: readonly FormItem[], confirm: ReadonlySet<string>): Built<{ replacement: InventoryReplacement; gone: string[]; /** 14 P-16 */ sent_back: number }> {
  const c = f.correct!;
  const is = (replacement: unknown, gone: string[] = [], sent_back = 0): ReturnType<typeof buildReplacement> => ({ ok: true, payload: { replacement: replacement as InventoryReplacement, gone, sent_back } });
  if (c.kind === 'waste') {
    const w = buildWaste(c, items, confirm);
    return w.ok ? is(w.payload) : w;
  }
  if (c.kind === 'transfer') {
    const lines = buildLines(c.lines, items, false, confirm);
    return lines.ok ? is({ from_label: c.from, lines: lines.payload }) : lines;
  }
  const r = f.receipt!;
  const by = supplierOfReplacement(c, r);
  if (!by.ok) return by;
  const g = buildGoods(c, items, confirm);
  if (!g.ok) return g;
  const rows = c.lines.filter((l) => !isBlank(l) && !isOut(l));
  const lines = g.payload.lines.map((l, i) => ({ ...l, from_line_no: rows[i]?.from ?? null }));
  const gone = r.lines.flatMap((old) => (old.price_total_minor === null || lines.some((l) => l.from_line_no === old.line_no && l.price_total_minor !== undefined) ? [] : [goneLine(old.price_total_minor, old.name)]));
  if (r.bill_total_minor !== null && g.payload.bill_total_minor === undefined) gone.push(goneTotal(r.bill_total_minor));
  // ⚠️ 15 v0.3 O-29: another order, or none; the bad goods as they are now
  const had = (r.purchase?.orders ?? []).map((o) => o.order_id).sort().join();
  const other = c.orders !== undefined && c.orders.map((o) => o.order_id).sort().join() !== had;
  const purchase = !other ? {} : c.orders!.length === 0 ? { purchase: { separate: true as const } } : { purchase: { orders: c.orders!.map(({ order_id, seen_seq }) => ({ order_id, seen_seq })) } };
  const refused = r.refused.length > 0 ? { refused: g.payload.refused ?? [] } : {};
  return is({ ...by.payload, ...g.payload, ...refused, ...purchase, ...sure(confirm), lines, seen_price_event_id: r.price_event_id, ...(gone.length > 0 && { confirm_price_removed: true }) }, gone, lowered(r, g.payload));
}

/** E5-17: what changed on a receipt's amounts; `note` = a stored one changed, so why is asked */
export function buildPrice(f: PriceForm, confirm: ReadonlySet<string>): Built<{ price: PriceReceiptRequest; gone: string[]; /** 14 P-16 */ sent_back: number }> {
  const r = f.receipt;
  const g = buildGoods(f.goods, withReceipt([], r), confirm);
  if (!g.ok) return g;
  const gone: string[] = [];
  let changed = false;
  const lines: PriceReceiptRequest['lines'] = [];
  r.lines.forEach((old, i) => {
    const l = g.payload.lines[i]!;
    const now = l.price_total_minor ?? null;
    if (now === old.price_total_minor) return;
    if (old.price_total_minor !== null) changed = true;
    if (now === null) gone.push(goneLine(old.price_total_minor!, old.name));
    lines.push({ line_no: old.line_no, price_total_minor: now, ...(l.confirm_large_price === true && { confirm_large_price: true }) });
  });
  const total = g.payload.bill_total_minor ?? null;
  if (total === null && r.bill_total_minor !== null) gone.push(goneTotal(r.bill_total_minor));
  if (r.bill_total_minor !== null && total !== r.bill_total_minor) changed = true;
  const rounded = g.payload.rounded === true;
  const bill = total !== r.bill_total_minor || (lines.length === 0 && rounded !== r.rounded);
  if (lines.length === 0 && !bill) return { ok: false, error: t('inventory.price.nothing'), at: 'amounts' };
  if (changed && f.note.trim() === '') return { ok: false, error: t('inventory.undo.note_missing'), at: 'price-note' };
  return {
    ok: true,
    payload: {
      gone,
      sent_back: lowered(r, g.payload),
      price: {
        event_id: r.event_id,
        seen_price_event_id: r.price_event_id,
        lines,
        ...(bill && { bill_total_minor: total }),
        ...(rounded && { rounded: true }),
        ...(confirm.has('bill') && { confirm_bill_difference: true }),
        ...(changed && { note: f.note }),
        ...sure(confirm),
      },
    },
  };
}

/** E5-17: is a stored amount or the stored bill total no longer what the boxes say? */
export function priceNeedsNote(f: PriceForm): boolean {
  const r = f.receipt;
  const items = withReceipt([], r);
  const g: Goods = f.goods;
  const same = (text: string | undefined, minor: string) => {
    const x = parseRupees(text ?? '');
    return x.ok && String(x.value) === minor;
  };
  const line = (l: ReceiptWire['lines'][number], i: number) => {
    const row = g.lines[i];
    const a = row === undefined ? null : amountOf(row, items.find((x) => x.stock_item_id === l.stock_item_id)!);
    return a !== null && a.k === 'typed' && String(a.minor) === l.price_total_minor;
  };
  return r.lines.some((l, i) => l.price_total_minor !== null && !line(l, i)) || (r.bill_total_minor !== null && !same(g.total, r.bill_total_minor));
}

/** the names of what was sent without an amount */
export const unpricedNames = (lines: readonly { stock_item_id: string; price_total_minor?: string | null | undefined }[], items: readonly FormItem[]): string[] =>
  lines.filter((l) => l.price_total_minor == null).map((l) => items.find((x) => x.stock_item_id === l.stock_item_id)?.name ?? l.stock_item_id);

/** a receipt's items as an entry's text: "Beef 90 kg, Flour 10 kg" */
export const receiptText = (r: ReceiptWire): string => r.lines.map((l) => itemText(l.name, qtyText(l.qty_stock_units, l.stock_unit))).join(', ');
