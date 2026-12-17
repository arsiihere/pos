import { useEffect, useRef } from 'react';
import { Chip } from '../../components/Chip';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import type { OwnerDayRow } from './api';
import { dateLabel } from './format';
import { Ltr, Missing, Rs } from './parts';
import { partOf, placeOnDate } from './rangeLabel';

// 07 v0.9.3 §8, §3.1 (05 R-85: a date can hold two sessions); frame CF-SessionPicker: the newest 62 sessions, each with
// its date, its day report number ("DR-0341", never a "Z"), and Sales (G-9). A later session on a date carries
// "2nd / 3rd / {n}th day on this date" (⚠️ 07 v0.9.11 OV-2); no close time shows (owner D-1, 2026-12-12: the day report number names the session, as on the desk). A day still being prepared shows "Preparing…" and "—".

const zNo = (n: number) => fill(t('billing.report.z_no'), { no: String(n).padStart(4, '0') });

export function SessionPicker({
  days,
  today,
  selected,
  onPick,
  onClose,
}: {
  days: OwnerDayRow[] | null;
  today: string | null;
  selected: string | null;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const perDate = new Map<string, OwnerDayRow[]>();
  for (const d of days ?? []) perDate.set(d.business_date, [...(perDate.get(d.business_date) ?? []), d]);

  return (
    <div className="ov-scrim" onClick={onClose}>
      <div className="ov-sheet" role="dialog" aria-modal="true" aria-label={t('owner_view.picker.title')} onClick={(e) => e.stopPropagation()}>
        <header className="ov-sheet__h">
          <h2>{t('owner_view.picker.title')}</h2>
          <button ref={close} type="button" className="pos-btn" onClick={onClose}>
            {t('owner_view.picker.close')}
          </button>
        </header>
        <ul className="ov-srows">
          {(days ?? []).map((d) => {
            const twins = perDate.get(d.business_date) ?? [d];
            // ⚠️ 07 v0.9.11 OV-2 (QA27 #82): each session of a date says its own place, oldest first (was: only the newest, "2nd")
            const place = placeOnDate(days, d.business_day_id);
            const title = d.business_date === today ? `${t('owner_view.session.today')} · ${dateLabel(d.business_date)}` : dateLabel(d.business_date);
            return (
              <li key={d.business_day_id}>
                <button
                  type="button"
                  className={`ov-srow${d.business_day_id === selected ? ' is-sel' : ''}`}
                  aria-current={d.business_day_id === selected ? 'true' : undefined}
                  data-day={d.business_day_id}
                  onClick={() => onPick(d.business_day_id)}
                >
                  <span className="ov-srow__t">
                    <b>
                      <Ltr>{title}</Ltr>
                      {twins.length > 1 && (
                        <>
                          {' · '}
                          <Ltr>{partOf(d)}</Ltr>
                        </>
                      )}
                    </b>
                    <span className="ov-srow__s">
                      {d.building ? (
                        <Chip tone="info">{t('owner_view.picker.preparing')}</Chip>
                      ) : !d.closed ? (
                        <span className="ov-live">
                          <span className="ov-dot" aria-hidden="true" />
                          {t('owner_view.picker.live')}
                        </span>
                      ) : twins.length === 1 && d.z_no !== null ? (
                        <Ltr>{zNo(d.z_no)}</Ltr>
                      ) : null}
                      {place !== null && <Chip tone="accent">{place.text}</Chip>}
                      {d.earlier_hub && <Chip tone="info">{t('owner_view.earlier_hub')}</Chip>}
                    </span>
                  </span>
                  <span className="ov-srow__v">
                    {d.sales_minor === null ? <Missing reason={t('owner_view.picker.preparing')} /> : <Rs minor={d.sales_minor} />}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
