import type { TypePricesData } from '@pos/events';
import { useContext, useEffect, useState } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { navigate } from '../../../app/router';
import { t } from '../../../i18n';
import { BranchNames, storedBranch } from '../branch';
import { useLeave } from '../guard';
import { shownRupees } from '../money';
import { typeName } from './parts';
import { cellOf, draftOf, pricerOf, sectionsOf, TYPES, type Kind } from './prices';

/** 20 §5: "Delivery Rs 1,320 · Parking Rs 1,260" under the price of an item, a deal or an extra, for the branch picked
 *  last; nothing when no type has a price of its own here. */
export function typePricesText(data: TypePricesData, kind: Kind, refId: string): string | null {
  const row = sectionsOf(data).flatMap((s) => s.rows).find((r) => r.key === `${kind}|${refId}`);
  if (row === undefined) return null;
  const pricer = pricerOf(data, draftOf(data));
  const own = TYPES.flatMap((type) => {
    const { price_minor } = cellOf(pricer, type, row);
    return price_minor === row.thing.menu_minor ? [] : [`${typeName(type)} \u2066Rs ${shownRupees(price_minor)}\u2069`];
  });
  return own.length === 0 ? null : own.join(' · ');
}

/** The branch's prices by order type, for the lines of one form (one read). */
export function useTypePrices(api: CloudAdmin, wanted: boolean): { data: TypePricesData; branch: string | null } | null {
  const names = useContext(BranchNames);
  const ids = [...names.keys()];
  const branchId = wanted ? (storedBranch(ids) ?? ids[0] ?? null) : null;
  const [data, setData] = useState<TypePricesData | null>(null);
  useEffect(() => {
    if (branchId === null) return;
    let live = true;
    void api.getTypePrices(branchId).then((r) => live && r.ok && setData(r.data));
    return () => {
      live = false;
    };
  }, [api, branchId]);
  return data === null || branchId === null ? null : { data, branch: ids.length < 2 ? null : (names.get(branchId) ?? null) };
}

export function TypePricesLine({ prices, kind, refId }: { prices: ReturnType<typeof useTypePrices>; kind: Kind; refId: string }) {
  const leave = useLeave();
  const text = prices === null ? null : typePricesText(prices.data, kind, refId);
  if (prices === null || text === null) return null;
  return (
    <a
      className="pos-note tp-line"
      data-type-prices-line=""
      href="#/type-prices"
      title={t('tp.title')}
      onClick={(event) => {
        event.preventDefault();
        leave(() => navigate('/type-prices'));
      }}
    >
      {prices.branch === null ? null : <><bdi>{prices.branch}</bdi>: </>}
      {text}
    </a>
  );
}
