import { t } from '../../../../i18n';
import { fill } from '../../../../i18n/en';
import type { TableState } from '@pos/domain';
import { withYouRowText } from './FloorTile';
import { lateText } from '../../orders/late/late-now';
import { Legend } from './Legend';
import type { NeedsItem, NeedsKind } from './filters';
import { MapIco, type MapIconName } from './Tile';

// 02-S03 Needs you: Bill asked, late, calls, To clean, "Bilal is ordering"; the legend sits under the list (`.needs`).
// Rows open the table sheet. "Bill paid {time}" (05) and "Void waiting" (04) are not shown until those modules.

// ⚠️ U1b: the Dine in floor's new kinds (ready, naan, approval) never reach this legacy list's roles; mapped for the type
const TONE: Record<NeedsKind, string> = { bill: 'c-bill', late: 'c-warn', call: 'c-ordered', clean: 'c-clean', ordering: 'c-seated', ready: 'c-eating', with_you: 'c-eating', naan: 'c-warn', approval: 'c-seated', qr: 'c-ordered', qr_not_sent: 'c-warn', nobody: 'c-seated', guest: 'c-ordered', guest_dirty: 'c-clean' };
const ICON: Record<NeedsKind, MapIconName> = { bill: 'bill', late: 'clock', call: 'call', clean: 'clean', ordering: 'lock', ready: 'clock', with_you: 'clock', naan: 'clock', approval: 'lock', qr: 'call', qr_not_sent: 'call', nobody: 'lock', guest: 'call', guest_dirty: 'clean' };

function title(item: NeedsItem): string {
  switch (item.kind) {
    case 'bill':
      return t('tables.ny.bill');
    case 'late':
      return item.minutes === null ? t('tables.flag.late_unknown') : item.dish !== undefined ? lateText({ name: item.dish, minutes: item.minutes ?? 0 }) : fill(t('tables.flag.late'), { n: String(item.minutes) });
    case 'call':
      return t('tables.ny.call');
    case 'with_you':
      return withYouRowText(item.with_you ?? 0); // ⚠️ 02a v1.1.32 DN-97: the tile's face words
    case 'clean':
      // ⚠️ 02a v1.1.18 DN-47 (QA12-1): the one paid-state rule's words — "Paid · N coming", else "To clean"
      return item.food === true ? fill(t('dn.st.paid_n'), { n: String(item.count ?? 0) }) : t('tables.ny.clean');
    case 'ordering':
      return fill(t('tables.ny.ordering'), { name: item.who ?? '' });
    default:
      return t('tables.ny.clean');
  }
}

function sub(item: NeedsItem): string | null {
  const n = String(item.minutes ?? 0);
  switch (item.kind) {
    case 'bill':
      if (item.minutes === null) return null;
      return item.mine === true ? fill(t('tables.ny.yours_ago'), { n }) : item.who ? fill(t('tables.ny.by_ago'), { name: item.who, n }) : fill(t('tables.ny.ago'), { n });
    case 'call':
      return item.who ? fill(t('tables.ny.by_ago'), { name: item.who, n }) : fill(t('tables.ny.ago'), { n });
    case 'ordering':
      return t('tables.ny.ordering_sub');
    default:
      return null;
  }
}

export function NeedsYou({ items, counts, onOpen }: { items: readonly NeedsItem[]; counts: Record<TableState, number>; onOpen(item: NeedsItem): void }) {
  return (
    <div className="card needs">
      <div className="needs__h">
        <h2>{t('tables.needs_you')}</h2>
        {items.length > 0 && <span className="cnt num">{items.length}</span>}
      </div>
      {items.map((item) => {
        const line = sub(item);
        return (
          <button key={item.key} type="button" className={`ny ${TONE[item.kind]}`} onClick={() => onOpen(item)}>
            <span className={`ny__c${item.name.includes(' + ') ? ' sm' : ''}`}>{item.name.replace(/ \+ /g, '+')}</span>
            <span>
              <span className="ny__t">
                <MapIco name={ICON[item.kind]} />
                {title(item)}
              </span>
              {line !== null && <span className="ny__s">{line}</span>}
            </span>
            <MapIco name="chev" />
          </button>
        );
      })}
      <Legend counts={counts} />
    </div>
  );
}
