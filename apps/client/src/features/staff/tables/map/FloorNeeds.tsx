import { useState } from 'react';
import { t, type MessageKey } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import { dishesText, timeText } from '../../../alerts/labels';
import type { LegendKey, NeedsItem, NeedsKind, StateFilter } from './filters';
import { DN_TONE, DN_WORD, DnIco, withYouRowText, type DnIconName } from './FloorTile';
import { lateText } from '../../orders/late/late-now';
import { paidWordKey } from '../paid-state';

// ⚠️ 02a-DINE DN-4 (lane U1a; frames Floor*, FloorEmpty*, FloorOffline*, FloorKiosk): Needs you — one row per seating,
// sorted (filters.ts needsYou), from today's data only: late (my own slip rows), Bill asked with its age, calls,
// someone ordering on my zone, To clean. Empty: "All your tables are fine". The kiosk's list is "Floor now · every
// order taker" (DN-G18, the bills + clean part). Offline, every row says "as of {t} — may have changed". The legend
// under it is a row of buttons that filter the floor by state.
// ⚠️ U1b (02a v1.1.14 DN-G3, DN-G18): + Food ready · n dishes, Naan waiting, Paid · food coming from the hub's tile
// fields, late from `late_min`; "Floor now" for a manager adds the waiting approvals, information only (no button:
// they are answered on the manager's own device, ruling C-3).
// ⚠️ 01d v1.3.36 QA23-3: on that own device (a phone or tablet, never the kiosk) the approval row says "Tap to answer"
// and opens the table's sheet with the request's Approve / Reject on top (shell.answerHere).

const ICON: Record<NeedsKind, DnIconName> = { ready: 'check', with_you: 'ordered', late: 'late', naan: 'late', bill: 'bill', call: 'call', ordering: 'lock', approval: 'lock', clean: 'clean', qr: 'send', qr_not_sent: 'late', nobody: 'person', guest: 'call', guest_dirty: 'clean' };

const APPROVAL_TITLE = { void: 'dn.ny.void_wait', comp: 'dn.ny.comp_wait', discount: 'dn.ny.discount_wait' } as const;

export function needsTitle(item: Pick<NeedsItem, 'kind'> & Partial<NeedsItem>): string {
  switch (item.kind) {
    case 'ready':
      return fill(t('dn.ny.ready'), { n: String(item.count ?? 0) });
    case 'naan':
      return t('dn.ny.naan');
    case 'approval':
      return fill(t(APPROVAL_TITLE[item.approval ?? 'void']), { name: item.who ?? '' });
    case 'bill':
      return item.minutes === null ? t('dn.st.bill') : fill(t('dn.ny.bill'), { n: String(item.minutes) });
    case 'late':
      return item.minutes === null ? t('dn.st.late') : item.dish !== undefined ? lateText({ name: item.dish, minutes: item.minutes ?? 0 }) : fill(t('dn.ny.late'), { n: String(item.minutes) });
    case 'call':
      return t('tables.ny.call');
    case 'with_you':
      // ⚠️ 02a v1.1.30 DN-93 (QA22-5); ⚠️ 02a v1.1.32 DN-97 (QA24-4): the tile's face words, for every seating
      return withYouRowText(item.with_you ?? 0);
    case 'clean':
      // ⚠️ 02a v1.1.18 DN-47 (QA12-1): "Paid · 3 coming" — the tile's words (paidState); the same row turns "To clean"
      // ⚠️ 02a v1.1.33 DN-100 (QA25T-7): THE paid word (`paidWordKey`) — "To clean" / "Refunded" as the tile
      return fill(t(paidWordKey(item.paid ?? (item.food === true ? { kind: 'coming', n: item.count ?? 0 } : { kind: 'paid' }))), { n: String(item.count ?? 0) });
    case 'qr':
      return item.count === undefined ? t('alert.guest_order.card') : fill(t('dn.ny.qr'), { n: String(item.count) });
    case 'qr_not_sent':
      return t('alert.guest_call.card');
    case 'guest':
      return item.word ?? t('alert.guest_call.card_shortcut');
    case 'guest_dirty':
      return t('alert.guest_call.card_dirty');
    case 'nobody':
      return t('tables.nobodys');
    case 'ordering':
      return fill(t('tables.ny.ordering'), { name: item.who ?? '' });
  }
}

function sub(item: NeedsItem, asOf: string | null, utcOffsetMs: number): string | null {
  if (asOf !== null) return fill(t('dn.ny.as_of'), { t: asOf });
  const n = String(item.minutes ?? 0);
  const at = item.at === undefined || item.at === null ? null : timeText(item.at, utcOffsetMs);
  const by = (text: string | null) => (item.mine === true || item.who === undefined || item.who === null ? text : text === null ? item.who : `${item.who} · ${text}`);
  switch (item.kind) {
    case 'ready':
      return by(t('dn.ny.ready_sub'));
    case 'naan':
      return at === null ? null : fill(t('dn.ny.naan_sub'), { t: at });
    case 'approval':
      // ⚠️ 01d v1.3.36 QA23-3: "Tap to answer" where this person answers it (their own device), else as before
      return item.answerable === true ? t('dn.ny.approve_here') : t('dn.ny.approve_own');
    case 'bill':
      if (item.mine !== true) return item.who ?? null;
      return item.word === undefined ? t('dn.ny.bill_sub') : fill(t('billing.desk.asked_mode'), { mode: item.word });
    case 'late':
      return by(at === null ? null : fill(t('dn.ny.late_due'), { t: at }));
    case 'call':
      return item.who ? fill(t('tables.ny.by_ago'), { name: item.who, n }) : fill(t('tables.ny.ago'), { n });
    case 'guest':
      return fill(t('dn.ny.guest_sub'), { n });
    case 'qr':
    case 'guest_dirty':
      return fill(t('tables.ny.ago'), { n });
    case 'qr_not_sent':
      return item.dishes === undefined ? t('dn.ny.qr_not_sent_sub') : `${t('dn.ny.qr_not_sent_sub')} · ${dishesText(item.dishes)}`;
    case 'nobody':
      return t('dn.ny.nobody_sub');
    case 'ordering':
      return t('tables.ny.ordering_sub');
    case 'with_you':
    case 'clean':
      return item.mine === true ? null : (item.who ?? null);
  }
}

/** 02q B-1: what a guest wanted is seen to with one tap, without opening the table */
export const HAS_DONE: ReadonlySet<NeedsKind> = new Set(['guest', 'guest_dirty', 'qr_not_sent']);

export function NeedsRow({ item, asOf, utcOffsetMs = 0, onOpen, onDone }: { item: NeedsItem; asOf: string | null; utcOffsetMs?: number; onOpen(item: NeedsItem): void; onDone?: ((alert_id: string) => void) | undefined }) {
  const line = sub(item, asOf, utcOffsetMs);
  const row = (
    <button type="button" className={`dn-nyr dn-nyr--${item.kind}`} data-kind={item.kind} onClick={() => onOpen(item)}>
      <span className="dn-code dn-code--sm" dir="ltr">
        {item.name.replace(/ \+ /g, '+')}
      </span>
      <span className="dn-nyr__m">
        <b>
          <DnIco name={item.food === true ? 'ordered' : ICON[item.kind]} />
          {needsTitle(item)}
        </b>
        {line !== null && <small>{line}</small>}
      </span>
    </button>
  );
  const { alert_id } = item;
  if (onDone === undefined || alert_id === undefined || !HAS_DONE.has(item.kind)) return row;
  return (
    <div className="dn-nyw">
      {row}
      <button type="button" className="btn" data-done={alert_id} disabled={asOf !== null} onClick={() => onDone(alert_id)}>
        {t('dn.ny.done')}
      </button>
    </div>
  );
}

export interface NeedsProps {
  items: readonly NeedsItem[];
  /** the kiosk: "Floor now · every order taker" */
  floorNow: boolean;
  /** offline: "as of {t}" on every row; null online */
  asOf: string | null;
  /** the branch's UTC offset (clock times on the rows) */
  utcOffsetMs?: number;
  onOpen(item: NeedsItem): void;
  /** 02q B-1: "Done" on a guest's call */
  onDone?: ((alert_id: string) => void) | undefined;
}

function Heading({ items, floorNow }: Pick<NeedsProps, 'items' | 'floorNow'>) {
  return (
    <div className="dn-ny__h">
      <h2>{t(floorNow ? 'dn.ny.floor' : 'dn.ny.title')}</h2>
      {items.length > 0 && <span className="tk-chip tk-chip--danger num">{items.length}</span>}
      {floorNow && <small>{t('dn.ny.floor_sub')}</small>}
    </div>
  );
}

/** Landscape / kiosk: the side column's list. */
export function NeedsList({ items, floorNow, asOf, utcOffsetMs = 0, onOpen, onDone }: NeedsProps) {
  return (
    <>
      <Heading items={items} floorNow={floorNow} />
      {items.length === 0 ? (
        <div className="tk-empty">
          <span className="tk-empty__ic">
            <DnIco name="check" />
          </span>
          <b>{t('dn.ny.empty_t')}</b>
          <p>{t('dn.ny.empty_p')}</p>
        </div>
      ) : (
        <div className="dn-ny__b">
          {items.map((item) => (
            <NeedsRow key={item.key} item={item} asOf={asOf} utcOffsetMs={utcOffsetMs} onOpen={onOpen} onDone={onDone} />
          ))}
        </div>
      )}
    </>
  );
}

const STRIP = 2;

/** Portrait: a strip above the map — the first two rows and "+n", which opens the whole list in place. */
export function NeedsStrip({ items, asOf, utcOffsetMs = 0, onOpen, onDone }: NeedsProps) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) {
    return (
      <div className="dn-nys" role="region" aria-label={t('dn.ny.title')}>
        <span className="dn-nys__fine">
          <DnIco name="check" />
          {t('dn.ny.empty_t')}
        </span>
      </div>
    );
  }
  const shown = open ? items : items.slice(0, STRIP);
  const more = items.length - shown.length;
  return (
    <div className={`dn-nys${open ? ' dn-nys--open' : ''}`} role="region" aria-label={t('dn.ny.title')}>
      {shown.map((item) => (
        <NeedsRow key={item.key} item={item} asOf={asOf} utcOffsetMs={utcOffsetMs} onOpen={onOpen} onDone={onDone} />
      ))}
      {more > 0 && (
        <button type="button" className="dn-nys__more num" aria-expanded={false} onClick={() => setOpen(true)}>
          +{more}
        </button>
      )}
      {open && (
        <button type="button" className="dn-nys__more" aria-expanded onClick={() => setOpen(false)}>
          <DnIco name="chev" />
        </button>
      )}
    </div>
  );
}

// ⚠️ 02a v1.1.17 DN-42 (QA2 D2-36): Late and Ready are chips too (after Cooking, where they come from)
const LEGEND: LegendKey[] = ['FREE', 'SEATED', 'ORDERED', 'LATE', 'READY', 'FOOD_ON_TABLE', 'BILL_REQUESTED', 'NEEDS_CLEANING'];
const LEGEND_TONE: Record<LegendKey, string> = { ...DN_TONE, LATE: 'late', READY: 'ready' };
// ⚠️ 02a v1.1.33 DN-100: the to-clean chip is THE paid word (a paid table with nothing coming)
const LEGEND_WORD: Record<LegendKey, MessageKey> = { ...DN_WORD, NEEDS_CLEANING: paidWordKey({ kind: 'paid' }), LATE: 'dn.st.late', READY: 'dn.st.ready' };

/** The legend: eight chips, colour + word + count, each tile counted once by its face; a tap keeps those tiles on the
 *  floor, a second tap shows all. */
export function FloorLegend({ counts, state, onState }: { counts: Record<LegendKey, number>; state: StateFilter; onState(next: StateFilter): void }) {
  return (
    <div className="dn-lgd">
      {LEGEND.map((s) => (
        <button key={s} type="button" className={`s-${LEGEND_TONE[s]}${state === s ? ' is-sel' : ''}`} aria-pressed={state === s} onClick={() => onState(state === s ? null : s)}>
          <i />
          {t(LEGEND_WORD[s])} <b className="num">{counts[s]}</b>
        </button>
      ))}
    </div>
  );
}
