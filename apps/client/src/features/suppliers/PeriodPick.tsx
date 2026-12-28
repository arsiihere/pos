import { useEffect, useState } from 'react';
import { t, type MessageKey } from '../../i18n';
import { periodOf, PRESETS, type Period, type Preset } from './format';

/** a named period goes along with the day: past midnight "This month" has the new day too; two dates stay as they are */
export function usePeriod(start: string, today: string | undefined): [Period, (p: Period) => void] {
  const [period, setPeriod] = useState<Period>(() => periodOf('month', start));
  useEffect(() => {
    if (today !== undefined) setPeriod((was) => (was.preset === 'dates' ? was : periodOf(was.preset, today)));
  }, [today]);
  return [period, setPeriod];
}

// 14 v0.3 P-39: this month, last month, last 3 months, or two dates (sent only while they are in order).
export function PeriodPick({ value, today, onChange }: { value: Period; today: string; onChange: (p: Period) => void }) {
  const [dates, setDates] = useState({ from: value.from, to: value.to });
  const wrong = value.preset === 'dates' && (dates.from === '' || dates.to === '' || dates.from > dates.to);
  const set = (next: { from: string; to: string }) => {
    setDates(next);
    if (next.from !== '' && next.to !== '' && next.from <= next.to) onChange({ preset: 'dates', ...next });
  };
  return (
    <div className="kh-period">
      <select
        className="kh-in"
        name="period"
        aria-label={t('kh.period')}
        value={value.preset}
        onChange={(e) => {
          const preset = e.target.value as Preset;
          const next = preset === 'dates' ? { ...value, preset } : periodOf(preset, today);
          setDates({ from: next.from, to: next.to });
          onChange(next);
        }}
      >
        {PRESETS.map((p) => (
          <option key={p} value={p}>
            {t(`kh.period.${p}` as MessageKey)}
          </option>
        ))}
      </select>
      {value.preset === 'dates' && (
        <div className="kh-period__d">
          {(['from', 'to'] as const).map((k) => (
            <label key={k}>
              {t(`kh.${k}`)}
              <input className="kh-in" type="date" name={k} max={today} value={dates[k]} onChange={(e) => set({ ...dates, [k]: e.target.value })} />
            </label>
          ))}
          {wrong && (
            <p className="kh-red" role="alert">
              {t('kh.period.wrong')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
