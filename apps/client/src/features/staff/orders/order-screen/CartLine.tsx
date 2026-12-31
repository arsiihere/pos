import { piece as whole } from '../../../../i18n';
import { lineQtyText } from '@pos/domain';
import { useState } from 'react';
import type { BranchConfig } from '@pos/events';
import { t, type MessageKey } from '../../../../i18n';
import { en, fill } from '../../../../i18n/en';
import { Ico } from '../../../alerts/ui';
import { timeText } from '../../../alerts/labels';
import { MONEY_DIR, money } from '../money';
import { cartLineMoney, type CartLine as Line, type LineProblem, type NotSent, type UnitOf } from './cart';
import { MAX_KEY_QTY } from './keyboard';

// 02-S05 cart line (handoff CartLines.dc.html, Order, OrderProblem, OrderOffline): qty, name, options, kitchen note,
// price, clock time. The open line shows the stepper, Edit and Remove; a line problem marks it (`.prob`) with the
// reason and its fix ("Set to 2" / Remove). The time is "—" with no preview, highlighted when its promise moved.

export interface LineView {
  line: Line;
  eta_ms: number | null;
  moved: boolean;
  /** the zone's name on a counter (from_zone) line */
  zone_name: string | null;
  problem: LineProblem | null;
  open: boolean;
  /** the stepper's cap (O15) */
  cap: number | null;
  /** 02b v1.0.21 §8 (STAB-5): a split line's distinct part times with their counts, earliest first */
  parts?: Array<{ n: number; eta_ms: number }>;
  /** 02b-TK A2 item 5a (frame CartTimeDelta): why this line moved Ready by later */
  delta?: string;
  /** ⚠️ 02b v1.0.34 QR4-2 (QA-R4 BUG-2): a clamp at 99 just hit this line — "Max 99" by it for 3 s */
  maxed?: boolean;
}

export interface LineActions {
  toggle(key: string): void;
  setUnits(key: string, units: number): void;
  remove(key: string): void;
  edit(key: string): void;
  /** ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): the open line's "After karahi" chip (dine-in only) */
  afterKarahi?: (key: string) => void;
}

function Glyph({ d }: { d: string }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
const MINUS = 'M5 12h14';
const PLUS = 'M12 5v14M5 12h14';
const PEN = 'M4 20h4L19 9l-4-4L4 16z';
const NOTE = 'M5 4h14v12l-4 4H5z';

function nameOf(config: BranchConfig, line: Line): string {
  if (line.deal_id !== undefined) return config.deals.find((d) => d.deal_id === line.deal_id)?.name ?? '';
  return config.items.find((i) => i.item_id === line.item_id)?.name ?? '';
}

function optionsText(config: BranchConfig, line: Line): string | null {
  const names: string[] = [];
  const optionName = (id: string) => config.modifier_groups.flatMap((g) => g.options).find((o) => o.option_id === id)?.name ?? '';
  for (const o of line.options) names.push(o.quantity > 1 ? `${optionName(o.option_id)} ×${o.quantity}` : optionName(o.option_id));
  for (const c of line.deal_choices ?? []) names.push(config.items.find((i) => i.item_id === c.item_id)?.name ?? '');
  return names.length === 0 ? null : `+ ${names.join(', ')}`;
}

/** ⚠️ 02b v1.0.64 DN-B91: the one quantity text (`lineQtyText`) — "2×", "0.7 kg"; a weight not set yet "—" */
function qtyText(line: Line, unitOf: UnitOf): string {
  const unit = line.item_id === undefined || line.deal_id !== undefined ? 'piece' : (unitOf(line.item_id) ?? null);
  if (unit === null) return '—';
  return lineQtyText({ sale_unit: unit, quantity: line.quantity, units: line.quantity ?? 1 }, { kg: t('quantity.kg'), l: t('line.unit_l') }) ?? '—';
}

function whyText(p: LineProblem): string {
  switch (p.kind) {
    case 'only_left':
      return fill(t('cart.prob.only_left'), { n: String(p.n) });
    case 'station_paused':
      return t('cart.prob.station_paused');
    case 'sold_out':
      return t('menu.sold_out');
    case 'not_now':
      return t('cart.prob.not_now');
    case 'off':
      return t('menu.not_available');
  }
}

/** ⚠️ 02b v1.0.42 DN-G7 (§3.12): why the chained held round came back, in the queue log's words */
export function notSentWhy(config: BranchConfig, ns: NotSent): string {
  if (ns.code === 'BILL_NOT_OPEN') return t('dn.c.why_bill');
  if (ns.code === 'TABLE_SEATING_CHANGED') return t('dn.c.why_table');
  // ⚠️ 02b v1.0.44 DN-B34: the queue let it go unsent — its karahi round was refused or discarded
  if (ns.code === 'depends_refused') return t('dn.c.why_first');
  const key = `queue.why.${ns.code}`;
  const item = (ns.item_id === undefined ? undefined : config.items.find((i) => i.item_id === ns.item_id)?.name) ?? t('send.an_item');
  return fill(key in en ? t(key as MessageKey) : t('queue.why.other'), { item });
}

/**
 * ⚠️ 02b v1.0.33 QR3-5 (owner 2026-11-28 QA-R3, UX): the stepper's quantity takes typed digits — 1 to 99 (the
 * keyboard's MAX_KEY_QTY), within the line's cap; letters are dropped; leaving the field shows the line's quantity.
 * Each valid number sets the line at once.
 */
function QtyBox({ quantity, cap, onSet }: { quantity: number; cap: number | null; onSet: (n: number) => void }) {
  // the number reads as before; a tap (or Enter / Space on it) opens a digits field in its place
  const [typed, setTyped] = useState<string | null>(null);
  if (typed === null)
    return (
      <output
        className="num step__n"
        role="button"
        tabIndex={0}
        aria-label={t('cart.quantity')}
        onClick={() => setTyped('')}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          setTyped('');
        }}
      >
        {quantity}
      </output>
    );
  return (
    <input
      className="num step__n"
      type="text"
      inputMode="numeric"
      autoComplete="off"
      autoFocus
      aria-label={t('cart.quantity')}
      maxLength={3}
      placeholder={String(quantity)}
      value={typed}
      onChange={(e) => {
        // ⚠️ 02b v1.0.34 QR4-2 (QA-R4 BUG-2): three digits, so "150" is not cut to "15"; over 99 the line takes 99 and
        // says "Max 99" (the screen's setUnits)
        const digits = e.target.value.replace(/\D/g, '').slice(0, 3);
        setTyped(digits);
        const n = Number(digits);
        if (digits !== '' && n >= 1) onSet(cap !== null && cap < MAX_KEY_QTY ? Math.min(n, cap) : n);
      }}
      onBlur={() => setTyped(null)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape' ? e.currentTarget.blur() : undefined)}
    />
  );
}

/** 02b-TK A2 item 3 (frame HomeRush; CHANGES §4 #6 "four quantity chips"): the open line's ×2 ×4 ×6 ×8. */
export const QTY_CHIPS = [2, 4, 6, 8] as const;

export function CartLineRow({ view, config, unitOf, utcOffsetMs, actions, qchips = false, alwaysStepper = false }: { view: LineView; config: BranchConfig; unitOf: UnitOf; utcOffsetMs: number; actions: LineActions; qchips?: boolean; alwaysStepper?: boolean }) {
  const { line } = view;
  const m = cartLineMoney(config, line, unitOf);
  // a pending weight shows what is billed now (its linked children) or "—"; missing menu data shows "—"
  const price = m.kind === 'unknown' || (m.kind === 'pending' && m.minor === 0) ? '—' : money(m.minor);
  const options = optionsText(config, line);
  const piece = line.quantity !== null && (line.deal_id !== undefined || (line.item_id !== undefined && unitOf(line.item_id) === 'piece'));
  const classes = ['ln', view.open ? 'open' : null, view.problem !== null ? 'prob' : null].filter((c) => c !== null).join(' ');
  const stepper = piece && view.problem === null ? (
    <span className="step" role="group" aria-label={t('cart.quantity')}>
      {/* ⚠️ 05 v1.0.79 QA18-22: the counter takeaway row's stepper at 1 is Remove (it was a dead One less, and the line came
          off only by tapping it › Remove); the tablet's open-line stepper keeps One less off at 1 */}
      {alwaysStepper && (line.quantity ?? 1) <= 1 ? (
        <button type="button" aria-label={t('cart.remove')} onClick={() => actions.remove(line.key)}>
          <Ico name="x" />
        </button>
      ) : (
        <button type="button" aria-label={t('cart.less')} disabled={(line.quantity ?? 1) <= 1} onClick={() => actions.setUnits(line.key, (line.quantity ?? 1) - 1)}>
          <Glyph d={MINUS} />
        </button>
      )}
      <QtyBox quantity={line.quantity ?? 1} cap={view.cap} onSet={(n) => actions.setUnits(line.key, n)} />
      <button
        type="button"
        aria-label={t('cart.more')}
        disabled={(line.quantity ?? 0) >= Math.min(view.cap ?? MAX_KEY_QTY, MAX_KEY_QTY)}
        onClick={() => actions.setUnits(line.key, (line.quantity ?? 0) + 1)}
      >
        <Glyph d={PLUS} />
      </button>
    </span>
  ) : null;
  return (
    <li className={classes} data-key={line.key}>
      {alwaysStepper && stepper !== null ? stepper : (
        <span className="ln__q" dir="ltr">{qtyText(line, unitOf)}</span>
      )}
      <div className="ln__m" role="button" tabIndex={0} onClick={() => actions.toggle(line.key)} onKeyDown={(e) => (e.key === 'Enter' ? actions.toggle(line.key) : undefined)}>
        <b>{nameOf(config, line)}</b>
        {view.maxed === true && (
          <span className="tk-maxq-line c-warn" role="status" data-line-max="">
            {fill(t('m.max_qty'), { n: String(MAX_KEY_QTY) })}
          </span>
        )}
        {options !== null && <span>{options}</span>}
        {line.kitchen_note !== undefined && (
          // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-26): the note is an isolated run, the quotes outside it; no dir on the wrapper
          <span className="nt">
            <Glyph d={NOTE} />“<bdi>{line.kitchen_note}</bdi>”
          </span>
        )}
        {view.zone_name !== null && (
          <span className="bd c-ok">
            <Ico name="pin" />
            {view.zone_name}
          </span>
        )}
        {line.quantity === null && <span>{t('cart.weight_pending')}</span>}
        {/* 02b v1.0.21 §8 (STAB-5): a line's own serve override */}
        {line.serve_mode !== undefined && <span className="bd c-info">{t(line.serve_mode === 'sync' ? 'serve.badge_together' : 'serve.badge_as_ready')}</span>}
        {/* ⚠️ 02b v1.0.42 DN-G7 (frame OrderNaanAfter): "after karahi · you send it"; a refused held round "not sent · why" */}
        {line.after_karahi === true &&
          (line.not_sent === undefined ? (
            <span className="dn-after" data-after-karahi="">
              {t('dn.c.after')}
            </span>
          ) : (
            <span className="dn-after dn-after--ns" data-not-sent="">
              {fill(t('dn.c.not_sent'), { why: notSentWhy(config, line.not_sent) })}
            </span>
          ))}
        {line.comp_it === true && (
          <span className="bd c-info">
            <Ico name="repeat" />
            {t('compit.badge')}
          </span>
        )}
      </div>
      <div className="ln__s">
        <span className="ln__p" dir={MONEY_DIR}>
          {price}
        </span>
        {view.zone_name === null && (
          <span className={view.eta_ms === null ? 'eta none' : view.moved ? 'eta moved' : 'eta'} dir="ltr">
            <Ico name="clock" />
            {view.eta_ms === null ? '—' : <span className="num">{timeText(view.eta_ms, utcOffsetMs)}</span>}
          </span>
        )}
      </div>
      {view.parts !== undefined && view.zone_name === null && (
        <div className="ln__parts" dir="auto">
          {view.parts.map((p) => whole(fill(t('cart.part_ready'), { n: String(p.n), time: timeText(p.eta_ms, utcOffsetMs) }))).join(' · ')}
        </div>
      )}
      {view.delta !== undefined && (
        <div className="tk-delta" role="status">
          <Ico name="clock" />
          <span>{view.delta}</span>
        </div>
      )}
      {view.problem !== null && (
        <div className="ln__prob">
          <span className="why">
            <Ico name="warn" />
            {whyText(view.problem)}
          </span>
          {view.problem.kind === 'only_left' && (
            <button type="button" className="btn" onClick={() => actions.setUnits(line.key, (view.problem as { n: number }).n)}>
              {fill(t('cart.prob.set_to'), { n: String(view.problem.n) })}
            </button>
          )}
          <button type="button" className="btn btn--icon" aria-label={t('cart.remove')} onClick={() => actions.remove(line.key)}>
            <Ico name="x" />
          </button>
        </div>
      )}
      {view.open && view.problem === null && (
        <div className="ln__ctrl">
          {!alwaysStepper && stepper}
              <button type="button" className="btn" onClick={() => actions.edit(line.key)}>
                <Glyph d={PEN} />
                {t('cart.edit')}
              </button>
              <button type="button" className="btn btn--quiet ln__rm" aria-label={t('cart.remove')} onClick={() => actions.remove(line.key)}>
                <Ico name="x" />
              </button>
        </div>
      )}
      {qchips && piece && view.open && view.problem === null && (
        <div className="tk-qchips" role="group" aria-label={t('cart.quantity')}>
          {QTY_CHIPS.map((n) => (
            <button key={n} type="button" dir="ltr" aria-pressed={line.quantity === n} disabled={view.cap !== null && n > view.cap} onClick={() => actions.setUnits(line.key, n)}>
              ×{n}
            </button>
          ))}
          {actions.afterKarahi !== undefined && (
            <button type="button" aria-pressed={line.after_karahi === true} onClick={() => actions.afterKarahi?.(line.key)}>
              {t('dn.c.after_btn')}
            </button>
          )}
        </div>
      )}
    </li>
  );
}
