import type { SupplierDay } from '@pos/domain';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { rs } from './format';

// 14 v0.3 P-46 (picture 42): the suppliers' part of the day, the same rows on X, Z and "Today so far". The first two are
// inside petty cash; the rest never touched the drawer.

export interface SupplierDayRow {
  k: string;
  text: string;
  sub?: string;
  amount: string;
  /** two figures, an old one and a new one */
  change?: true;
}

export function supplierDayRows(s: SupplierDay): SupplierDayRow[] {
  const some = (k: string, minor: number, text: string, sub: string): SupplierDayRow[] => (minor === 0 ? [] : [{ k, text, sub, amount: rs(minor) }]);
  return [
    ...some('counter', s.counter_minor, t('kh.day.counter'), t('kh.day.counter_sub')),
    ...some('counter_back', s.counter_back_minor, t('kh.day.counter_back'), t('kh.day.counter_sub')),
    ...some('owner', s.owner_minor, t('kh.day.owner'), t('kh.day.no_drawer')),
    ...some('bank', s.bank_minor, t('kh.day.bank'), t('kh.day.no_drawer')),
    ...some('owner_back', s.owner_back_minor, t('kh.day.owner_back'), t('kh.day.not_in_drawer')),
    ...s.put_right.map((p, i) => ({
      k: `put_right.${i}`,
      change: true as const,
      text: t('kh.day.put_right'),
      sub: t('kh.day.no_drawer'),
      amount: fill(t(p.to_minor === null ? 'kh.day.put_right_gone' : 'kh.day.put_right_to'), { from: rs(p.from_minor), to: rs(p.to_minor ?? 0) }),
    })),
    {
      k: 'owe',
      text: t('kh.day.owe'),
      ...(s.to_follow === 0 ? {} : { sub: fill(t(s.to_follow === 1 ? 'kh.day.to_follow_one' : 'kh.day.to_follow'), { n: String(s.to_follow) }) }),
      amount: rs(s.owed_minor),
    },
    ...(s.advance_minor === 0 ? [] : [{ k: 'advance', text: t('kh.day.advance'), amount: rs(s.advance_minor) }]),
  ];
}
