import { checkOptionChoices, type IsAvailable, type Violation } from '@pos/domain';
import type { BranchConfig, ConfigItem, ConfigModifierGroup } from '@pos/events';
import { useRef, useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { CloseX, Dialog, Ico } from '../../../alerts/ui';
import { itemAvailability, optionAvailability, type AvailabilityInputs, type OptionAvailability } from '../live/availability';
import type { ServeMode } from '../contracts';
import { MONEY_DIR, money } from '../money';
import { cartLineMoney, type CartLine, type CartOption, type UnitOf } from '../order-screen/cart';
import { KITCHEN_NOTE_MAX, NoteSheet, SavedKitchenNote, kitchenNoteButton } from './NoteSheet';
import { OptionStepper, stepOption, stepsOption } from './OptionStepper';
import { defaultOptions, groupsOf } from './preselect';
import { WeightChoice, gramsOf, typed, type WeightMode } from './WeightChoice';
import { weightStartMode } from '../actions/weighed';
import { TkAddon, TkNote, TkQty, TkSecHead, TkSheetFoot, TkSheetHead, minutesOf, readyLine, TkSheet, useEnterPrimary } from './TkSheetParts';
import { TkIco } from '../takeaway/icons';
import { unitWord as unitName } from '../../../../i18n/units';

// 02-D04 options sheet (handoff Options, OptionsUnmet, OptionsWeight, OptionsWeighLater; 02b §8 Ordering screen, §3.6;
// 01c §3.4.8): variant as a segmented control with prices; groups with a rule pill (green when met, orange when
// missing); option chips with "+Rs 40" and "×2"; a linked option that cannot be ordered now is off with its reason;
// defaults ticked; then quantity (or weight) + live price, Kitchen note · Add to order. Add is off while
// `checkOptionChoices` (@pos/domain, the hub's own check) finds a violation, and says what is missing.

export interface OptionsSheetProps {
  config: BranchConfig;
  inputs: AvailabilityInputs | null;
  /** ⚠️ 02b v1.0.56 DN-B76 (QA21-25): false before Start day — the head shows no ready time (nothing can be sent) */
  dayOpen?: boolean;
  /** 01c V20: the day-frozen sale unit (the stock mirror's), as the hub bills and checks the line */
  unitOf: UnitOf;
  /** one item, or the variants of a group (in sort order) */
  item_ids: string[];
  /** Edit: the line as it is; else a new line */
  initial: CartLine | null;
  /** 02b-TK A2 item 3 (frame TileStates): the variant tapped on the tile, chosen when the sheet opens */
  start_item_id?: string;
  /** ⚠️ 05 v1.0.72 QA14-1: the typed quantity ("4n") — a new piece line starts at it (never a weight) */
  start_qty?: number;
  /** Q-7: a preselection (by name) instead of the defaults */
  preset?: CartOption[] | null;
  from_zone?: boolean;
  /** the stepper's cap for an item (O15), from the screen */
  capOf(item_id: string): number | null;
  sheet: boolean;
  newKey(): string;
  onAdd(line: CartLine): void;
  /** 02b-TK C1-4: editing a cart line offers Remove (on the left); absent = no Remove */
  onRemove?(): void;
  onClose(): void;
  /** ⚠️ 02b-TK L-CLIENT-6b item 3: the takeaway screen's sheet (frames ItemSheet, ItemSheetEdit, ItemSheetKg) */
  look?: 'tk';
}

const REASON_KEY = { off: 'menu.not_available', unavailable: 'menu.not_available', not_now: 'opt.reason.not_now', not_counted: 'menu.not_counted', sold_out: 'opt.reason.sold_out' } as const;

/**
 * ⚠️ 02b v1.0.52 DN-B63 (QA17-35): ONE rule for a group on every device, from the menu data: at least one → "Choose n";
 * else up to the picks the group really allows (its cap, or its options' own caps when lower); "Any amount" only when
 * that reaches 20 (no real cap). Naan "Add butter" (0 to 1) is "Up to 1" on the desk and the tablet alike.
 */
export function groupPicks(g: ConfigModifierGroup): { kind: 'choose' | 'up_to' | 'any'; n: number } {
  if (g.min_choices > 0) return { kind: 'choose', n: g.min_choices };
  const n = Math.min(g.max_choices, g.options.reduce((s, o) => s + o.max_quantity, 0));
  return n >= 20 ? { kind: 'any', n } : { kind: 'up_to', n };
}

function ruleText(g: ConfigModifierGroup): string {
  const r = groupPicks(g);
  return r.kind === 'choose' ? fill(t('opt.choose'), { n: String(r.n) }) : r.kind === 'any' ? t('is.any') : fill(t('opt.up_to'), { n: String(r.n) });
}

/** The words on a disabled Add: the first group below its minimum, else a generic "not available". */
function missingText(violations: Violation[], groups: ConfigModifierGroup[]): string {
  const below = violations.find((v) => v.reason === 'below_min');
  const g = below === undefined ? undefined : groups.find((x) => x.modifier_group_id === below.modifier_group_id);
  if (g !== undefined) return fill(t('opt.choose_missing'), { n: String(g.min_choices), group: g.name });
  // a ticked linked option the kitchen cannot make for this many (child quantity, 01c §3.4.2)
  const linked = violations.find((v) => v.reason === 'linked_not_orderable');
  const option = linked === undefined ? undefined : groups.flatMap((x) => x.options).find((o) => o.option_id === linked.option_id);
  if (option !== undefined) return `${option.name} · ${t('opt.reason.sold_out')}`;
  return t('opt.fix');
}

export function availableFn(inputs: AvailabilityInputs | null): IsAvailable {
  return (item_id, quantity) => {
    if (inputs === null) return true;
    const a = itemAvailability(item_id, inputs);
    return a.orderable && (a.cap === null || a.cap >= quantity);
  };
}

export function OptionsSheet(p: OptionsSheetProps) {
  // the screen closes the sheet when a menu change removed its item (it never renders us without one)
  const added = useRef(false);
  const items = p.item_ids.flatMap((id) => p.config.items.filter((i) => i.item_id === id));
  const startItem =
    items.find((i) => i.item_id === p.initial?.item_id) ??
    items.find((i) => i.item_id === p.start_item_id) ??
    items.find((i) => p.inputs === null || itemAvailability(i.item_id, p.inputs).orderable) ??
    items[0]!;
  const [itemId, setItemId] = useState(startItem.item_id);
  const item: ConfigItem = items.find((i) => i.item_id === itemId) ?? startItem;
  const [options, setOptions] = useState<CartOption[]>(() => p.initial?.options ?? p.preset ?? defaultOptions(p.config, startItem, p.newKey));
  // the item is on the menu here, so the mirror always has a unit for it (the config's until seeded)
  const unit = p.unitOf(item.item_id) ?? item.sale_unit;
  const weighed = unit !== 'piece';
  const [units, setUnits] = useState(p.initial !== null && !weighed && p.initial.quantity !== null ? p.initial.quantity : p.initial === null && !weighed ? (p.start_qty ?? 1) : 1);
  // ⚠️ 02b v1.0.66 QA28-7 (QA27 #45): a "Weighed when served" item starts on Weigh later, on both layouts (weighed.ts)
  const [mode, setMode] = useState<WeightMode>(() => weightStartMode(startItem.requires_weighing, p.initial));
  const [text, setText] = useState(p.initial !== null && weighed && p.initial.quantity !== null ? String(p.initial.quantity / 1000) : '');
  const [note, setNote] = useState<string | undefined>(p.initial?.kitchen_note);
  const [noteOpen, setNoteOpen] = useState(false);
  // 02b v1.0.21 §8 (STAB-5, owner option C): the line's serve override; undefined = as the menu (or the order switch) says
  const [serve, setServe] = useState<ServeMode | undefined>(p.initial?.serve_mode);

  const groups = groupsOf(p.config, item);
  const quantity: number | null = weighed ? (mode === 'later' && item.requires_weighing ? null : gramsOf(text)) : units;
  const weightOk = !weighed || (mode === 'later' && item.requires_weighing) || quantity !== null;
  const isAvailable = availableFn(p.inputs);
  const groupsById = Object.fromEntries(p.config.modifier_groups.map((g) => [g.modifier_group_id, g]));
  const itemsById = Object.fromEntries(p.config.items.map((i) => [i.item_id, i]));
  const groupOf = (option_id: string) => groups.find((g) => g.options.some((o) => o.option_id === option_id));
  const chosen = options.flatMap((o) => {
    const g = groupOf(o.option_id);
    return g === undefined ? [] : [{ modifier_group_id: g.modifier_group_id, option_id: o.option_id, quantity: o.quantity }];
  });
  const violations = weighed && quantity === null && !item.requires_weighing ? [] : checkOptionChoices(groups, chosen, 'line', { quantity: weighed ? quantity : units, sale_unit: unit }, groupsById, itemsById, isAvailable);
  const cap = p.capOf(item.item_id);
  const line: CartLine = {
    key: p.initial?.key ?? '',
    item_id: item.item_id,
    quantity,
    options: options.filter((o) => groupOf(o.option_id) !== undefined),
    ...(note === undefined ? {} : { kitchen_note: note }),
    ...(serve === undefined ? {} : { serve_mode: serve }),
    ...(p.from_zone === true || p.initial?.from_zone === true ? { from_zone: true } : {}),
    // an edited E-7 line stays a comp-it line (its "Comp it?" after Send); `pick_options` is done once the sheet adds
    ...(p.initial?.comp_it === true ? { comp_it: true } : {}),
  };
  const m = cartLineMoney(p.config, line, p.unitOf);
  // a pending weight: its linked add-ons are billed now (as the cart line shows), the rest after weighing
  const priceText =
    m.kind === 'ok' ? money(m.minor) : m.kind === 'pending' ? (m.minor > 0 ? fill(t('weight.after_weighing_plus'), { amount: money(m.minor) }) : t('weight.after_weighing')) : '—';
  const canAdd = violations.length === 0 && weightOk && (cap === null || (quantity ?? 0) <= cap);

  const optionState = (option: ConfigModifierGroup['options'][number]): OptionAvailability => (p.inputs === null ? { on: true } : optionAvailability(option, p.inputs));
  const tap = (g: ConfigModifierGroup, option_id: string) => {
    const option = g.options.find((o) => o.option_id === option_id)!;
    setOptions((cur) => {
      const had = cur.find((o) => o.option_id === option_id);
      const rest = cur.filter((o) => o.option_id !== option_id);
      // a single-choice group is a radio: picking one drops the group's other picks
      if (g.max_choices === 1 && had === undefined) {
        const others = new Set(g.options.map((o) => o.option_id));
        return [...rest.filter((o) => !others.has(o.option_id)), { option_id, quantity: 1, ...(option.linked_item_id === null ? {} : { order_item_id: p.newKey() }) }];
      }
      if (had === undefined) return [...rest, { option_id, quantity: 1, ...(option.linked_item_id === null ? {} : { order_item_id: p.newKey() }) }];
      // ×2 … while the option and its group have room; else the tap takes it off (a choose-one group toggles)
      const groupTotal = cur.filter((o) => g.options.some((x) => x.option_id === o.option_id)).reduce((n, o) => n + o.quantity, 0);
      return had.quantity < option.max_quantity && groupTotal < g.max_choices ? cur.map((o) => (o.option_id === option_id ? { ...o, quantity: o.quantity + 1 } : o)) : rest;
    });
  };
  const step = (g: ConfigModifierGroup, option: ConfigModifierGroup['options'][number], delta: 1 | -1) =>
    setOptions((cur) => stepOption(cur, g, option, delta, () => (option.linked_item_id === null ? {} : { order_item_id: p.newKey() })));
  const editing = p.initial !== null;
  const switchItem = (id: string) => {
    const next = items.find((i) => i.item_id === id)!;
    setItemId(id);
    // options of groups the new variant does not have are dropped; its defaults fill groups left empty
    const keep = options.filter((o) => groupsOf(p.config, next).some((g) => g.options.some((x) => x.option_id === o.option_id)));
    const defaults = defaultOptions(p.config, next, p.newKey).filter((d) => {
      const g = groupsOf(p.config, next).find((x) => x.options.some((o) => o.option_id === d.option_id))!;
      return !keep.some((k) => g.options.some((o) => o.option_id === k.option_id));
    });
    setOptions([...keep, ...defaults]);
    // ⚠️ 02b v1.0.66 QA28-7: a new line follows the picked variant's switch
    if (p.initial === null) setMode(weightStartMode(next.requires_weighing, null));
  };

  const add = () => {
    // one tap, one line: a second tap before the sheet closes adds nothing
    if (added.current || !canAdd) return;
    added.current = true;
    p.onAdd({ ...line, key: p.initial?.key ?? p.newKey() });
  };
  // ⚠️ 02b v1.0.52 DN-B62 (QA17-6 MINOR): the tablet's dialog takes Enter as the desk's sheet (05 v1.0.74 QA16-3)
  useEnterPrimary(add, p.look !== 'tk' && !noteOpen);
  if (p.look === 'tk') {
    const vgTitle = item.variant_group_id === null ? item.name : (p.config.variant_groups.find((v) => v.variant_group_id === item.variant_group_id)?.name ?? item.name);
    const label = canAdd || violations.length === 0 ? t(editing ? 'is.save' : 'opt.add') : missingText(violations, groups);
    const showPrice = canAdd && m.kind === 'ok' ? money(m.minor) : canAdd && m.kind === 'pending' ? priceText : null;
    const unitWord = unitName(unit === 'g' ? 'kg' : 'l');
    return (
      <TkSheet onEnter={add} sheet={p.sheet} onClose={p.onClose}>
        <TkSheetHead id="opt-t" name={vgTitle} sub={p.dayOpen === false ? null : readyLine(p.config, p.inputs, item.item_id)} onClose={p.onClose} />
        <div className="tk-sheet__b">
          {items.length > 1 && (
            <section>
              <TkSecHead title={t('is.size')} rule={fill(t('is.pick'), { n: '1' })} tone="need" />
              <div className="tk-vars" role="radiogroup" aria-label={t('is.size')}>
                {items.map((v) => {
                  const off = p.inputs !== null && !itemAvailability(v.item_id, p.inputs).orderable;
                  const vUnit = p.unitOf(v.item_id) ?? v.sale_unit;
                  const mins = minutesOf(p.inputs, v.item_id, v.cook_time_ms);
                  const price = vUnit === 'piece' ? money(v.price_minor) : `${money(v.price_minor)} / ${unitName(vUnit === 'g' ? 'kg' : 'l')}`;
                  return (
                    <button key={v.item_id} type="button" role="radio" className="tk-var" aria-checked={v.item_id === item.item_id} aria-pressed={v.item_id === item.item_id} disabled={off} onClick={() => switchItem(v.item_id)}>
                      <b><bdi>{v.variant_name ?? v.name}</bdi></b>
                      <small>
                        <span dir={MONEY_DIR}>{price}</span>
                        {mins !== null && <> · {mins}</>}
                      </small>
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          {weighed && (
            <section className="tk-kg">
              <div className="tk-kg__l">
                <TkSecHead title={t('is.weight')} rule={fill(t('is.steps'), { n: '50' })} />
                <div className={mode === 'now' ? 'tk-kg__box is-on' : 'tk-kg__box'} role="status" aria-label={t('weight.entered')}>
                  <small>{t('is.weight')}</small>
                  <b className="num" dir="ltr">
                    {mode === 'later' ? '—' : `${text === '' ? '0' : text} ${unitWord}`}
                  </b>
                </div>
                <div className="tk-kg__chips">
                  {[500, 750, 1000, 1500, 2000].map((g) => (
                    <button key={g} type="button" className="tk-btn" aria-pressed={mode === 'now' && gramsOf(text) === g} onClick={() => (setMode('now'), setText(String(g / 1000)))}>
                      <span dir="ltr">
                        {g / 1000} {unitWord}
                      </span>
                    </button>
                  ))}
                </div>
                {item.requires_weighing && (
                  <button type="button" className="tk-btn tk-kg__later" aria-pressed={mode === 'later'} onClick={() => setMode('later')}>
                    <TkIco name="clock" />
                    {t('is.weigh_later')}
                  </button>
                )}
                {mode === 'now' && text !== '' && gramsOf(text) === null && (
                  <div className="tk-msg c-warn" role="alert">
                    {fill(t('weight.range'), { unit: unitWord })}
                  </div>
                )}
              </div>
              <div className="tk-keypad" role="group" aria-label={t('is.weight')}>
                {(['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'] as const).map((k) => (
                  <button key={k} type="button" aria-label={k === 'del' ? t('weight.delete') : undefined} onClick={() => (setMode('now'), setText(typed(mode === 'later' ? '' : text, k)))}>
                    {k === 'del' ? <TkIco name="del" /> : k}
                  </button>
                ))}
              </div>
            </section>
          )}
          {groups.map((g) => {
            const n = options.filter((o) => g.options.some((x) => x.option_id === o.option_id)).reduce((s, o) => s + o.quantity, 0);
            const cards = g.options.some((o) => stepsOption(g, o));
            // ⚠️ 02b v1.0.52 DN-B63 (QA17-35): the tablet's rule (groupPicks), in the frame's words
            const picks = groupPicks(g);
            const rule = picks.kind === 'choose' ? fill(t('is.pick'), { n: String(picks.n) }) : picks.kind === 'any' ? t('is.any') : fill(t('is.up_to'), { n: String(picks.n) });
            return (
              <section key={g.modifier_group_id}>
                <TkSecHead title={g.name} rule={rule} tone={g.min_choices > 0 ? (n >= g.min_choices ? 'ok' : 'need') : null} />
                <div className={cards ? 'tk-opts' : 'tk-chcs'}>
                  {g.options.map((o) => {
                    const picked = options.find((x) => x.option_id === o.option_id);
                    const state = optionState(o);
                    const short = picked !== undefined && violations.some((v) => v.reason === 'linked_not_orderable' && v.option_id === o.option_id);
                    const reason = state.on ? (short ? t('opt.reason.sold_out') : null) : t(REASON_KEY[state.reason]);
                    if (cards) {
                      const q = picked?.quantity ?? 0;
                      const groupTotal = n;
                      return (
                        <TkAddon
                          key={o.option_id}
                          name={o.name}
                          price_minor={o.price_minor}
                          q={q}
                          more={state.on && q < o.max_quantity && groupTotal < g.max_choices}
                          off={state.on ? null : reason}
                          warn={short ? reason : null}
                          onStep={(d) => step(g, o, d)}
                        />
                      );
                    }
                    return (
                      <button key={o.option_id} type="button" className="tk-chc" aria-pressed={picked !== undefined} disabled={!state.on && picked === undefined} onClick={() => tap(g, o.option_id)}>
                        <b><bdi>{o.name}</bdi></b>
                        {o.price_minor > 0 && (
                          <small dir={MONEY_DIR}>+{money(o.price_minor)}</small>
                        )}
                        {reason !== null && <small className="c-warn">{reason}</small>}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <TkNote value={note} max={KITCHEN_NOTE_MAX} onChange={setNote} />
          {/* 02b v1.0.21 §8 (STAB-5, option C): the line's serve override stays (spec); the frame has no row for it */}
          <div className="tk-serve-row" role="group" aria-label={t('serve.label')}>
            <small>{t('serve.label')}</small>
            {([[undefined, 'serve.menu_default'], ['sync', 'serve.together'], ['immediate', 'serve.as_ready']] as const).map(([value, key]) => (
              <button key={key} type="button" className="tk-btn" aria-pressed={serve === value} onClick={() => setServe(value)}>
                {t(key)}
              </button>
            ))}
          </div>
        </div>
        <TkSheetFoot
          qty={weighed ? null : <TkQty value={units} max={cap} onChange={setUnits} />}
          onRemove={editing ? p.onRemove : undefined}
          label={label}
          price={showPrice}
          ok={canAdd}
          onPrimary={add}
        />
      </TkSheet>
    );
  }
  if (noteOpen)
    return (
      <NoteSheet
        title={fill(t('note.kitchen_title'), { item: item.name })}
        max={KITCHEN_NOTE_MAX}
        initial={note}
        sheet={p.sheet}
        onSave={(n) => {
          setNote(n);
          setNoteOpen(false);
        }}
        onClose={() => setNoteOpen(false)}
      />
    );
  const vgName = item.variant_group_id === null ? null : (p.config.variant_groups.find((v) => v.variant_group_id === item.variant_group_id)?.name ?? null);
  return (
    <Dialog sheet={p.sheet} labelledBy="opt-t" onClose={p.onClose} className={groups.length > 0 || items.length > 1 ? 'dlg--w' : undefined}>
      <div className="dlg__h">
        <div className="dlg__t">
          <h2 id="opt-t">{vgName ?? item.name}</h2>
          <div className="ac__who" dir="auto">
            {weighed ? `${money(item.price_minor)} ${t(unit === 'g' ? 'menu.per.kg' : 'menu.per.l')} · ${fill(t('weight.rounds'), { unit: unitName(unit === 'ml' ? 'ml' : 'g') })}` : money(item.price_minor)}
          </div>
        </div>
        <CloseX onClose={p.onClose} />
      </div>
      <div className="dlg__b">
        {items.length > 1 && (
          <div className="on-light">
            <div className="seg seg--fill seg--opt" role="radiogroup">
              {items.map((v) => {
                const off = p.inputs !== null && !itemAvailability(v.item_id, p.inputs).orderable;
                return (
                  <button key={v.item_id} type="button" aria-pressed={v.item_id === item.item_id} disabled={off} onClick={() => switchItem(v.item_id)}>
                    {v.variant_name ?? v.name}
                    <small dir={MONEY_DIR}>{money(v.price_minor)}</small>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {weighed && <WeightChoice mode={mode} text={text} unit={unitName(unit === 'g' ? 'kg' : 'l')} canLater={item.requires_weighing} onMode={setMode} onText={setText} />}
        {groups.map((g) => {
          const n = options.filter((o) => g.options.some((x) => x.option_id === o.option_id)).reduce((s, o) => s + o.quantity, 0);
          const met = n >= g.min_choices;
          return (
            <div className="opt" key={g.modifier_group_id}>
              <div className="opt__h">
                <b>{g.name}</b>
                <span className={g.min_choices === 0 ? 'rule' : met ? 'rule ok' : 'rule need'}>{ruleText(g)}</span>
              </div>
              <div className="chips">
                {g.options.map((o) => {
                  const picked = options.find((x) => x.option_id === o.option_id);
                  const state = optionState(o);
                  // ticked, but its linked item cannot be made for this many: the chip says why (it stays tappable)
                  const short = picked !== undefined && violations.some((v) => v.reason === 'linked_not_orderable' && v.option_id === o.option_id);
                  // 02b-TK C1-4: an option taken more than once has its stepper below the chips
                  if (stepsOption(g, o) && (state.on || picked !== undefined)) return null;
                  if (!state.on && picked === undefined)
                    return (
                      <button key={o.option_id} type="button" className="chip" disabled>
                        <Ico name="x" />
                        {o.name} · {t(REASON_KEY[state.reason])}
                      </button>
                    );
                  return (
                    <button key={o.option_id} type="button" className="chip" aria-pressed={picked !== undefined} onClick={() => tap(g, o.option_id)}>
                      {o.name}
                      {o.price_minor > 0 && (
                        <small dir={MONEY_DIR}>
                          {' '}+{money(o.price_minor)}
                        </small>
                      )}
                      {picked !== undefined && picked.quantity > 1 && <span className="num"> ×{picked.quantity}</span>}
                      {short && <> · {t(state.on ? 'opt.reason.sold_out' : REASON_KEY[state.reason])}</>}
                    </button>
                  );
                })}
              </div>
              {g.options
                .filter((o) => stepsOption(g, o) && (optionState(o).on || options.some((x) => x.option_id === o.option_id)))
                .map((o) => {
                  const state = optionState(o);
                  const short = violations.some((v) => v.reason === 'linked_not_orderable' && v.option_id === o.option_id);
                  return (
                    <OptionStepper
                      key={o.option_id}
                      group={g}
                      option={o}
                      options={options}
                      onStep={(d) => step(g, o, d)}
                      label={
                        <>
                          <b>{o.name}</b>
                          {o.price_minor > 0 && (
                            <small dir={MONEY_DIR}>
                              {' '}+{money(o.price_minor)}
                            </small>
                          )}
                          {short && <> · {t(state.on ? 'opt.reason.sold_out' : REASON_KEY[state.reason])}</>}
                        </>
                      }
                    />
                  );
                })}
            </div>
          );
        })}
      </div>
      <div className="qline">
        {editing && p.onRemove !== undefined && (
          <button type="button" className="btn" onClick={p.onRemove}>
            {t('cart.remove')}
          </button>
        )}
        {weighed ? (
          <b dir="auto">{quantity === null ? `${item.name} · ${money(item.price_minor)} ${t(unit === 'g' ? 'menu.per.kg' : 'menu.per.l')}` : `${quantity / 1000} ${unitName(unit === 'g' ? 'kg' : 'l')} × ${money(item.price_minor)}`}</b>
        ) : (
          <span className="step" role="group" aria-label={t('cart.quantity')}>
            <button type="button" aria-label={t('cart.less')} disabled={units <= 1} onClick={() => setUnits((u) => Math.max(1, u - 1))}>
              −
            </button>
            <output className="num">{units}</output>
            <button type="button" aria-label={t('cart.more')} disabled={cap !== null && units >= cap} onClick={() => setUnits((u) => u + 1)}>
              +
            </button>
          </span>
        )}
        <span className="pv">
          <strong className="num" dir={MONEY_DIR}>
            {priceText}
          </strong>
        </span>
      </div>
      <div className="serve" role="group" aria-label={t('serve.label')}>
        <span className="serve__l">{t('serve.label')}</span>
        <div className="seg">
          {([[undefined, 'serve.menu_default'], ['sync', 'serve.together'], ['immediate', 'serve.as_ready']] as const).map(([value, key]) => (
            <button key={key} type="button" className="btn" aria-pressed={serve === value} onClick={() => setServe(value)}>
              {t(key)}
            </button>
          ))}
        </div>
      </div>
      <SavedKitchenNote note={note} />
      <div className="acts">
        <button type="button" className="btn" onClick={() => setNoteOpen(true)}>
          {kitchenNoteButton(note)}
        </button>
        <button type="button" className="btn btn--primary" disabled={!canAdd}
          onClick={add}
        >
          {canAdd || violations.length === 0 ? t(editing ? 'opt.save' : 'opt.add') : missingText(violations, groups)}
        </button>
      </div>
    </Dialog>
  );
}
