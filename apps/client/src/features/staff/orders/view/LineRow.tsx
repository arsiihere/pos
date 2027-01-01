import { lineQtyText } from '@pos/domain';
import type { KeyboardEvent, ReactNode } from 'react';
import { t } from '../../../../i18n';
import { Ico } from '../../../alerts/ui';
import type { LineView, SeatingLine } from '../contracts';
import { MONEY_DIR, money } from '../money';
import { useLinePendingVoid } from '../../../voids/pending';
import { VIco } from '../../../voids/icons';
import { useRevealInSheet } from '../../shell/reveal';
import { LineNote, MadeAgainNote } from './LineNotes';
import { isServedToGuest, isWeightPending, lineBadges, lineChip, optionsText, stageText, type HeldRound, type LinePlace } from './stage';
import { qtyText } from '../../../../i18n/line-qty';

// 02b v1.0.11 §8 Table view (frames TableView, OrderView, Stages): one order line `.ol` — units, name, the plain
// options line (Q-7), the kitchen note in quotes, the stage pill, badges, the billed amount. A selected line opens its
// actions under it (`children` → `.ol__ctrl`). `served` mode is the order-view fallback before H3 (Q-8): no stages,
// only a Served / Not served badge from the catch-up lines.

export interface LineRowProps {
  line: SeatingLine | LineView;
  mode: 'stages' | 'served';
  utcOffsetMs: number;
  selected?: boolean;
  onSelect?: (order_item_id: string) => void;
  /** the selected line's actions */
  children?: ReactNode;
  /** always under the line, full width (the comp waiting card, 27a2, draws its own `.ol__ctrl` row) */
  below?: ReactNode;
  /** ⚠️ 02a v1.1.15 DN-22 (QA D1-31): the line's round is held ("Held", not "Later") */
  held?: HeldRound;
  /** ⚠️ 02a v1.1.33 DN-103 (QA25T-16): the line's place (handed over / counter / at the Pass): the chip reads it first */
  place?: LinePlace;
  /** ⚠️ 03b v1.0.55 KR4-11: the hub clock now, for how long a guest waits for a dish made again */
  nowMs?: number | undefined;
}

const hasStage = (line: SeatingLine | LineView): line is SeatingLine => 'stage' in line;

/** "1.25 kg" for 1250 g; "0.5 L" for 500 ml — ⚠️ 02b v1.0.64 DN-B91: the one function (`lineQtyText`). */
export function weightText(quantity: number, unit: 'g' | 'ml'): string {
  return lineQtyText({ sale_unit: unit, quantity, units: 1 }, { kg: t('quantity.kg'), l: t('line.unit_l') })!;
}

export function LineRow({ line, mode, utcOffsetMs, selected = false, onSelect, children, below, held = null, place = null, nowMs }: LineRowProps) {
  const child = line.line_kind === 'option_child' || line.line_kind === 'deal_part';
  const struck = line.live_units === 0;
  const units = struck ? line.units : line.live_units;
  const weighed = line.sale_unit !== 'piece';
  const stage = mode === 'stages' && hasStage(line) ? lineChip(line, place, held) : null;
  const options = optionsText(line);
  // ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-26): the sub-lines in order — options, the note as “<bdi>…</bdi>” (never a dir=auto
  // string: an Urdu tail would flip its quotes), the weight
  const note = line.kitchen_note !== null && line.kitchen_note !== '' ? line.kitchen_note : null;
  void weighed;
  const badges = lineBadges(line);
  // a deal part's money lives in its deal line (§3.4): no amount on the part
  const price = line.line_kind === 'deal_part' ? '' : isWeightPending(line) ? '—' : money(line.billed_minor);
  const select = () => onSelect?.(line.order_item_id);
  // ⚠️ 02a v1.1.33 DN-101 (QA25T-25): the line's actions open in view, above the sheet's action bar
  const ctrl = useRevealInSheet<HTMLDivElement>(selected && children !== undefined);
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      select();
    }
  };
  // 04 §8 Pending tag: the named line shows PENDING VOID. ⚠️ 05 v1.0.47 QA-24 (F21, DB-41): a line locked by an open
  // void request is marked (`vwait`), never struck — the void is not applied until a manager approves it
  const pend = useLinePendingVoid(line.order_item_id);
  const cls = ['ol', child ? 'child' : null, struck ? 'struck' : null, pend !== null ? 'vwait' : null, selected ? 'sel' : null].filter((c) => c !== null).join(' ');
  return (
    <div
      className={cls}
      data-line={line.order_item_id}
      {...(onSelect === undefined ? {} : { tabIndex: 0, 'aria-expanded': selected, onClick: select, onKeyDown: onKey })}
    >
      <span className="ol__q num">{qtyText({ ...line, units }) ?? '—' /* ⚠️ 05 v1.0.94 D7G-1: a weighed line its weight, never "1×" */}</span>
      <span className="ol__n">
        <b>{child && line.line_kind === 'option_child' ? `+ ${line.name}` : line.name}</b>
        {pend !== null && pend.order_item_id === line.order_item_id && (
          <span className="vptag">
            <VIco name="hourglass" />
            {t('void.pending.tag')}
          </span>
        )}
        {options !== null && <span dir="auto">{options}</span>}
        {note !== null && (
          <LineNote note={note} />
        )}
        {hasStage(line) && line.made_again != null && <MadeAgainNote made={line.made_again} ready={line.stage === 'done'} nowMs={nowMs} utcOffsetMs={utcOffsetMs} />}
        {/* ⚠️ 05 v1.0.94 D7G-1: the weight is the quantity cell now (was a sub-line under "1×") */}
        {mode === 'served' && line.line_kind !== 'deal_part' && (
          // ⚠️ 02a v1.1.31 DN-95 (QA23-9): a refunded dish reads "Refunded", never "Served"
          <span className={`bdg ${isServedToGuest(line) ? 'c-ok' : 'c-mute'}`}>
            <Ico name={isServedToGuest(line) ? 'check' : line.refunded === true ? 'undo' : 'clock'} />
            {isServedToGuest(line) ? t('orders.served') : line.refunded === true ? t('stage.refunded') : t('orders.not_served')}
          </span>
        )}
        {badges.map((b) => (
          <span key={b.text} className={`bdg c-${b.tone}`}>
            <Ico name={b.icon} />
            {b.text}
          </span>
        ))}
      </span>
      <span className="ol__e">
        {stage !== null && (
          <span className={`stg c-${stage.tone}`}>
            <Ico name={stage.icon} />
            {stageText(stage, utcOffsetMs)}
          </span>
        )}
        <span className="ol__p" dir={MONEY_DIR}>
          {price}
        </span>
      </span>
      {selected && children !== undefined && (
        <div className="ol__ctrl" ref={ctrl} onClick={(e) => e.stopPropagation()}>
          {children}
        </div>
      )}
      {below}
    </div>
  );
}
