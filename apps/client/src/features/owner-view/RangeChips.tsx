import { useId, useState } from 'react';
import { Icon } from '../../components/Icon';
import { t, type MessageKey } from '../../i18n';
import { fill } from '../../i18n/en';
import { addDays, dateLabel, datesBetween } from './format';
import type { OwnerRange } from './OwnerView';

// 07 v0.9.3 §8 Sales "Range chips (≤ 31)"; frames CF-Sales, CF-SalesCustom: Today · Yesterday · 7 days · 28 days ·
// Pick dates. More than 31 dates is refused in place, before any read (the hub / cloud refuse it too: 400 { field:
// 'to' }, shown the same way).

export const RANGE_MAX = 31;

const PRESETS: ReadonlyArray<{ preset: OwnerRange['preset']; label: MessageKey; back: number }> = [
  { preset: 'today', label: 'owner_view.range.today', back: 0 },
  { preset: 'yesterday', label: 'owner_view.range.yesterday', back: -1 },
  { preset: '7', label: 'owner_view.range.7', back: 6 },
  { preset: '28', label: 'owner_view.range.28', back: 27 },
];

/** The presets end at the business today (v0.9.6 §20); "Yesterday" is the business date before it. */
export function rangeFor(preset: Exclude<OwnerRange['preset'], 'custom'>, today: string, yesterday: string = addDays(today, -1)): OwnerRange {
  if (preset === 'yesterday') return { preset, from: yesterday, to: yesterday };
  const back = PRESETS.find((p) => p.preset === preset)!.back;
  return { preset, from: addDays(today, -back), to: today };
}

export function RangeChips({ range, today, yesterday, onRange, refused }: { range: OwnerRange; today: string; yesterday: string; onRange: (r: OwnerRange) => void; refused: boolean }) {
  const [picking, setPicking] = useState(false);
  const formId = useId();
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const n = from <= to ? datesBetween(from, to) : 0;
  const tooMany = n > RANGE_MAX;

  return (
    <div className="ov-range-wrap">
      <div className="ov-range" role="group" aria-label={t('owner_view.tab.sales')}>
        {PRESETS.map((p) => (
          <button
            key={p.preset}
            type="button"
            className="ov-chip"
            aria-pressed={range.preset === p.preset}
            data-range={p.preset}
            onClick={() => {
              setPicking(false);
              onRange(rangeFor(p.preset as Exclude<OwnerRange['preset'], 'custom'>, today, yesterday));
            }}
          >
            {t(p.label)}
          </button>
        ))}
        <button
          type="button"
          className="ov-chip"
          aria-pressed={range.preset === 'custom'}
          aria-expanded={picking}
          aria-controls={formId}
          data-range="custom"
          onClick={() => setPicking((v) => !v)}
        >
          <Icon name="calendar" />
          {range.preset === 'custom' && !picking ? `${dateLabel(range.from)}${range.from === range.to ? '' : ` – ${dateLabel(range.to)}`}` : t('owner_view.range.custom')}
        </button>
      </div>
      {picking && (
        <form
          id={formId}
          className={`ov-pick${tooMany ? ' pos-field--error' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            if (tooMany || n === 0) return;
            setPicking(false);
            onRange({ preset: 'custom', from, to });
          }}
        >
          <label className="pos-field">
            <span className="pos-field__label">{t('owner_view.range.from')}</span>
            <input className="pos-input" type="date" name="from" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="pos-field">
            <span className="pos-field__label">{t('owner_view.range.to')}</span>
            <input className="pos-input" type="date" name="to" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
          </label>
          {tooMany && (
            <p className="pos-field__error" role="alert" data-range-error>
              {fill(t('owner_view.range_err_n'), { n: String(n) })}
            </p>
          )}
          <p className="ov-card__p">{t('owner_view.range.max')}</p>
          <button type="submit" className="pos-btn pos-btn--primary" disabled={tooMany || n === 0}>
            {t('owner_view.range.show')}
          </button>
        </form>
      )}
      {refused && !picking && (
        <p className="pos-field__error" role="alert" data-range-error>
          {t('owner_view.range_err')}
        </p>
      )}
    </div>
  );
}
