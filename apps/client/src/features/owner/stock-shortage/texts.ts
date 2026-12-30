import type { OwnerShortage, OwnerShortageReason } from '@pos/domain';
import type { StockShortageData, StockShortageDay } from '@pos/events';
import { language, t } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { shortDate } from '../../../i18n/token-label';
import { clock, localDate, weekdayName } from '../../owner-view/format';
import { iso, rupees } from '../delivery-prices/prices';

// 16 v0.2 K-2 to K-5a: the words of a day. The figures are the closed sheet's (K-1); here they are only shown.

/** a figure with its unit, or a date, stays in one piece and keeps its direction */
export const whole = (text: string): string => iso(text.replace(/\s/g, '\u00a0'));
const n = (count: number): string => iso(String(count));

export const rs = (minor: number): string => rupees(String(minor));
export const dateText = (d: Pick<StockShortageDay, 'business_date' | 'session_no'>): string => `${whole(shortDate(d.business_date))}${d.session_no === null ? '' : `\u00a0${iso(`(${d.session_no})`)}`}`;
export const dayText = (d: Pick<StockShortageDay, 'business_date' | 'session_no'>): string => `${weekdayName(new Date(`${d.business_date}T00:00:00Z`).getUTCDay())} ${dateText(d)}`;

/** as the branch's sheet shows it: kg / L from 100 g / ml up ("0.6 kg") */
export function qtyText(qty: number, unit: 'g' | 'ml' | 'piece'): string {
  if (unit === 'piece') return whole(`${qty.toLocaleString('en-US')} ${t(qty === 1 ? 'ss.unit.piece' : 'quantity.pieces')}`);
  if (qty < 100) return whole(`${qty} ${t(`ss.unit.${unit}`)}`);
  return whole(`${(qty / 1_000).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${t(unit === 'g' ? 'quantity.kg' : 'quantity.l')}`);
}

export const limitsText = (s: OwnerShortage): string => fill(t('ss.limits'), { pct: whole(`${s.limits.pct_bp / 100} %`), amount: rs(s.limits.value_minor) });
/** K-4: one reason, inside a line; it holds no quantity */
export const reasonText = (r: OwnerShortageReason): string => t(`ss.why.${r}`);
export function sentence(text: string): string {
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${language() === 'ur' ? '۔' : '.'}`;
}

/** K-5a: while the branch is not live, a day without a sheet says what was so when the branch last reported. */
export function notLiveText(d: StockShortageDay, data: StockShortageData): string | null {
  if (data.not_live_since === null || (d.state !== 'open' && d.state !== 'no_sheet')) return null;
  const [at, offset] = [data.not_live_since, data.utc_offset_ms];
  if (offset === null) return t('ss.not_live'); // no zone is ever assumed (07 A3)
  const [date, time] = [localDate(at, offset), clock(at, offset)];
  return `${t('ss.not_live')}${t('kh.comma')}${whole(date === d.business_date ? time : `${shortDate(date)}${t('kh.comma')}${time}`)}`;
}

/** K-2a, K-4, K-5: what a sheet with nothing above the limits says, and whether that holds for all its items. */
export function quietText(s: OwnerShortage): { text: string; clear: boolean } {
  const doubted = s.unreliable.length;
  if (s.items === 0) return { text: t('ss.no_items'), clear: false };
  if (doubted === 0) return { text: t('ss.none'), clear: true };
  if (doubted < s.items) return { text: fill(t('ss.none_of'), { ok: n(s.items - doubted), all: n(s.items), n: n(doubted) }), clear: false };
  return { text: doubted === 1 ? fill(t('ss.doubted'), { n: n(1) }) : fill(t('ss.doubted_all'), { n: n(doubted) }), clear: false };
}
