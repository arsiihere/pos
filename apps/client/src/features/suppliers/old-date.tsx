import { useRef, useState } from 'react';
import { t } from '../../i18n';
import { fill } from '../../i18n/en';
import { SureDialog } from './forms';
import type { Send } from './api';
import { fullDay } from './format';

// 14 v0.3 P-47 (owner D-10): a date of more than a year ago is asked about once, before it is sent. The hub does not ask.

/** the same day of last year; 29 Feb counts as 28 Feb */
const yearBefore = (today: string): string => {
  const day = `${String(Number(today.slice(0, 4)) - 1).padStart(4, '0')}${today.slice(4)}`;
  return today.endsWith('-02-29') ? day.replace(/29$/, '28') : day;
};
export const isOldDate = (date: string, today: string): boolean => date < yearBefore(today);

/** a date with the name of its box */
export interface Dated {
  name: string;
  date: string;
}

/** `ask` says whether the question stands now; after a yes the same date in the same box is not asked about again */
export function useOldDates(send: Send, today: string) {
  const [asked, setAsked] = useState<{ old: readonly Dated[]; go: () => void } | null>(null);
  const sure = useRef(new Map<string, string>());
  const ask = (dates: readonly Dated[], go: () => void): boolean => {
    const old = dates.filter((d) => isOldDate(d.date, today) && sure.current.get(d.name) !== d.date);
    if (old.length === 0) return false;
    send.say(null);
    setAsked({ old, go });
    return true;
  };
  const change = () => {
    const box = asked!.old[0]!.name;
    setAsked(null);
    setTimeout(() => document.querySelector<HTMLInputElement>(`[data-form] [name="${box}"]`)?.focus(), 0);
  };
  const question =
    asked === null ? null : (
      <SureDialog
        title={fill(t('kh.old.sure'), { dates: [...new Set(asked.old.map((d) => d.date))].map(fullDay).join(t('kh.comma')) })}
        no={t('kh.old.change')}
        yes={t('kh.old.yes')}
        send={send}
        onNo={change}
        onYes={() => {
          for (const d of asked.old) sure.current.set(d.name, d.date);
          setAsked(null);
          asked.go();
        }}
      />
    );
  return { ask, question };
}
