import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { HubResult } from '../../api/hub-admin';
import type { BusinessDayView } from '../billing/contracts';
import { Ico } from '../alerts/ui';
import { navigate } from '../../app/router';
import type { LiveBus } from '../staff/shell/live';
import { INVENTORY_SAVED } from './api';

// 08 v1.4.7 §8.6 (08e S-4; E4-8 – E4-11): the latest closed business day still without a daily sheet. One reader, in the
// staff shell, for the card after the day close, the line under "Day not started" and the line on the tools home. It
// reminds only: nothing here stops a day from closing or starting.

export interface SheetLeft {
  business_day_id: string;
  /** "20 Oct", with its report number when two days share the date */
  day: string;
  shared: boolean;
  /** null = the hub could not read it */
  not_counted: number | null;
  needed: number | null;
  /** read while no day was open: it is the day just closed */
  between: boolean;
}

export interface InventoryReminder {
  sheet: SheetLeft | null;
  /** the device has the Inventory screen */
  device: boolean;
  /** and this person sees it */
  sees: boolean;
  mayCount: boolean;
  mayClose: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** left to right in an Urdu line too */
const ltr = (text: string): string => `\u2066${text}\u2069`;

export function sheetLeft(v: BusinessDayView): SheetLeft | null {
  const s = v.inventory_sheet;
  if (s === undefined || v.day === null) return null;
  const between = v.day.closed_at !== null;
  const [, mm, dd] = s.business_date.split('-');
  const date = `${Number(dd)} ${MONTHS[Number(mm) - 1] ?? ''}`;
  const z_no = s.z_no;
  return {
    business_day_id: s.business_day_id,
    day: ltr(z_no === undefined ? date : `${date} · DR-${String(z_no).padStart(4, '0')}`),
    shared: z_no !== undefined,
    not_counted: s.not_counted,
    needed: s.not_counted === null ? null : s.needed,
    between,
  };
}

/** E4-11: when it is read. `shown` = a reminder is on this page now (then also every 60 s) */
export function useSheetLeft(o: { read: () => Promise<HubResult<BusinessDayView>>; live: LiveBus; who: string | null; route: string; shown: (s: SheetLeft) => boolean }): SheetLeft | null {
  const [left, setLeft] = useState<SheetLeft | null>(null);
  const { read, live, who, route } = o;
  const no = useRef(0);
  const again = useCallback(async () => {
    if (who === null) return;
    const mine = (no.current += 1);
    const r = await read();
    // a failed read keeps what was shown
    if (mine === no.current && r.ok) setLeft(sheetLeft(r.data));
  }, [read, who]);
  useEffect(() => {
    no.current += 1; // an answer for the person before is dropped
    setLeft(null);
  }, [who]);
  useEffect(() => void again(), [again, route]);
  useEffect(() => {
    if (who === null) return;
    const seen = () => document.visibilityState === 'visible' && void again();
    const off = live.subscribe((m) => {
      if (m.kind === 'reconnect' || (m.kind === 'event' && (m.event.event_type === 'BusinessDayOpened' || m.event.event_type === 'BusinessDayClosed'))) void again();
    });
    document.addEventListener('visibilitychange', seen);
    window.addEventListener(INVENTORY_SAVED, again);
    return () => {
      off();
      document.removeEventListener('visibilitychange', seen);
      window.removeEventListener(INVENTORY_SAVED, again);
    };
  }, [again, live, who]);
  const shown = left !== null && o.shown(left);
  useEffect(() => {
    if (!shown) return;
    const id = setInterval(() => void again(), REMIND_MS);
    return () => clearInterval(id);
  }, [shown, again]);
  return left;
}
export const REMIND_MS = 60_000;

/** "3 items not counted" */
export const notCountedText = (n: number): string => (n === 1 ? t('inventory.remind.not_counted_one') : fill(t('inventory.remind.not_counted'), { n: String(n) }));

/** E4-8a: that day by its id; null = the day open now */
export const inventoryHref = (page: 'count' | 'close', dayId: string | null): string => `/inventory?${dayId === null ? '' : `day=${encodeURIComponent(dayId)}&`}page=${page}`;

/** E4-8: the one button of a reminder: the count while a count is missing or not known, else the sheet; by the person's own rights */
export function useWay(r: InventoryReminder): { page: 'count' | 'close'; go: () => void } | null {
  const s = r.sheet;
  return useMemo(() => {
    if (s === null || !r.device || !r.sees) return null;
    const page = s.needed === 0 ? 'close' : 'count';
    if (page === 'close' ? !r.mayClose : !r.mayCount) return null;
    return { page, go: () => navigate(inventoryHref(page, s.business_day_id)) };
  }, [s, r.device, r.sees, r.mayClose, r.mayCount]);
}
const wayText = (page: 'count' | 'close'): string => t(page === 'count' ? 'inventory.close.count' : 'inventory.close.action');

/** a text that names the day: the date and its report number go to the next line whole, never in two (QA P4-02) */
function Named({ text, day }: { text: string; day: string }) {
  const [before, after] = text.split(day);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <bdi className="inv-remind__day">{day}</bdi>
      {after}
    </>
  );
}

/** E4-8: the card under the closed day */
export function ReminderCard({ reminder }: { reminder: InventoryReminder }) {
  const way = useWay(reminder);
  const s = reminder.sheet;
  if (s === null || !s.between) return null;
  const count = s.needed !== null && s.needed > 0;
  const title = count ? fill(t('inventory.remind.for_day'), { items: notCountedText(s.not_counted!), day: s.day }) : fill(t('inventory.remind.sheet_open'), { day: s.day });
  const text = count
    ? t('inventory.remind.before_next')
    : s.needed === null
      ? t('inventory.remind.unreadable')
      : `${s.not_counted === 0 ? t('inventory.remind.all_counted') : fill(t('inventory.remind.can_close'), { items: notCountedText(s.not_counted!) })} ${t('inventory.remind.see_short')}`;
  return (
    <div className="dk-card dk-u3-w620 inv-remind-card" data-inventory-reminder="card" role="status">
      <b>
        <Named text={title} day={s.day} />
      </b>
      <p>{text}</p>
      {!reminder.device && <p className="inv-remind-card__other">{t('inventory.remind.other_device')}</p>}
      {way !== null && (
        <button type="button" className="tk-btn tk-btn--lg tk-btn--primary" onClick={way.go}>
          {wayText(way.page)}
        </button>
      )}
    </div>
  );
}

/** E4-9: under "Day not started"; E4-10: on the tools home while the next day is open */
export function ReminderLine({ reminder, at }: { reminder: InventoryReminder; at: 'start' | 'home' }) {
  const way = useWay(reminder);
  const s = reminder.sheet;
  if (s === null || (at === 'start' && !s.between)) return null;
  const count = s.needed !== null && s.needed > 0;
  const text =
    at === 'home'
      ? `${fill(t('inventory.remind.next_day'), { day: s.day })}${count ? ` ${fill(t('inventory.remind.now_estimate'), { items: notCountedText(s.not_counted!) })}` : ''}`
      : count
        ? fill(t(s.shared ? 'inventory.remind.start_day' : 'inventory.remind.start'), { items: notCountedText(s.not_counted!), day: s.day })
        : fill(t(s.shared ? 'inventory.remind.sheet_open' : 'inventory.remind.start_sheet'), { day: s.day }) + (s.shared ? t('inventory.remind.stop') : '');
  return (
    <div className={`tk-banner tk-banner--warn inv-remind${at === 'home' ? ' dk-x-r14' : ''}`} data-inventory-reminder={at} role="status">
      <Ico name="warn" />
      <span>
        <Named text={text} day={s.day} />
      </span>
      {way !== null && (
        <button type="button" className="tk-btn" onClick={way.go}>
          {wayText(way.page)}
        </button>
      )}
      {!reminder.device && <span className="tk-banner__ask">{t('inventory.remind.other_device')}</span>}
    </div>
  );
}
