import type { TableState } from '@pos/domain';
import { useState } from 'react';
import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { NeedsItem, NeedsKind, StateFilter } from './filters';
import { DN_TONE, DN_WORD, DnIco, type DnIconName } from './FloorTile';

// ⚠️ 02a-DINE DN-4 (lane U1a; frames Floor*, FloorEmpty*, FloorOffline*, FloorKiosk): Needs you — one row per seating,
// sorted (filters.ts needsYou), from today's data only: late (my own slip rows), Bill asked with its age, calls,
// someone ordering on my zone, To clean. Empty: "All your tables are fine". The kiosk's list is "Floor now · every
// order taker" (DN-G18, the bills + clean part). Offline, every row says "as of {t} — may have changed". The legend
// under it is a row of buttons that filter the floor by state.

const ICON: Record<NeedsKind, DnIconName> = { bill: 'bill', late: 'late', call: 'call', clean: 'clean', ordering: 'lock' };

function title(item: NeedsItem): string {
  switch (item.kind) {
    case 'bill':
      return item.minutes === null ? t('dn.st.bill') : fill(t('dn.ny.bill'), { n: String(item.minutes) });
    case 'late':
      return item.minutes === null ? t('dn.st.late') : fill(t('dn.ny.late'), { n: String(item.minutes) });
    case 'call':
      return t('tables.ny.call');
    case 'clean':
      return t('dn.st.clean');
    case 'ordering':
      return fill(t('tables.ny.ordering'), { name: item.who ?? '' });
  }
}

function sub(item: NeedsItem, asOf: string | null): string | null {
  if (asOf !== null) return fill(t('dn.ny.as_of'), { t: asOf });
  const n = String(item.minutes ?? 0);
  switch (item.kind) {
    case 'bill':
      return item.mine === true ? t('dn.ny.bill_sub') : (item.who ?? null);
    case 'late':
      return item.mine === true ? null : (item.who ?? null);
    case 'call':
      return item.who ? fill(t('tables.ny.by_ago'), { name: item.who, n }) : fill(t('tables.ny.ago'), { n });
    case 'ordering':
      return t('tables.ny.ordering_sub');
    case 'clean':
      return item.who ?? null;
  }
}

export function NeedsRow({ item, asOf, onOpen }: { item: NeedsItem; asOf: string | null; onOpen(item: NeedsItem): void }) {
  const line = sub(item, asOf);
  return (
    <button type="button" className={`dn-nyr dn-nyr--${item.kind}`} data-kind={item.kind} onClick={() => onOpen(item)}>
      <span className="dn-code dn-code--sm" dir="ltr">
        {item.name.replace(/ \+ /g, '+')}
      </span>
      <span className="dn-nyr__m">
        <b>
          <DnIco name={ICON[item.kind]} />
          {title(item)}
        </b>
        {line !== null && <small>{line}</small>}
      </span>
    </button>
  );
}

export interface NeedsProps {
  items: readonly NeedsItem[];
  /** the kiosk: "Floor now · every order taker" */
  floorNow: boolean;
  /** offline: "as of {t}" on every row; null online */
  asOf: string | null;
  onOpen(item: NeedsItem): void;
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
export function NeedsList({ items, floorNow, asOf, onOpen }: NeedsProps) {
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
            <NeedsRow key={item.key} item={item} asOf={asOf} onOpen={onOpen} />
          ))}
        </div>
      )}
    </>
  );
}

const STRIP = 2;

/** Portrait: a strip above the map — the first two rows and "+n", which opens the whole list in place. */
export function NeedsStrip({ items, asOf, onOpen }: NeedsProps) {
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
        <NeedsRow key={item.key} item={item} asOf={asOf} onOpen={onOpen} />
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

const LEGEND: TableState[] = ['FREE', 'SEATED', 'ORDERED', 'FOOD_ON_TABLE', 'BILL_REQUESTED', 'NEEDS_CLEANING'];

/** The legend: six states, colour + word + count; a tap keeps that state on the floor, a second tap shows all. */
export function FloorLegend({ counts, state, onState }: { counts: Record<TableState, number>; state: StateFilter; onState(next: StateFilter): void }) {
  return (
    <div className="dn-lgd">
      {LEGEND.map((s) => (
        <button key={s} type="button" className={`s-${DN_TONE[s]}${state === s ? ' is-sel' : ''}`} aria-pressed={state === s} onClick={() => onState(state === s ? null : s)}>
          <i />
          {t(DN_WORD[s])} <b className="num">{counts[s]}</b>
        </button>
      ))}
    </div>
  );
}
