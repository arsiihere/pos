import type { ReactNode } from 'react';

// Pictures 30 – 32 (08 v1.4.9 §8.8): the rates and dates inside a sentence are bold. They are its isolates that hold an
// amount ("Rs 700", "< Rs 0.01") or a day ("27 Jan", "28 Dec, 4:10 PM"); a name keeps the type of the sentence.
const FIGURE = /\u2068(?:<\u00a0)?(?:Rs\u00a0[^\u2069]*|\d{1,2}\s\p{L}+(?:,\s[^\u2069]*)?)\u2069(\/\u2060?\p{L}+)?/gu;

/** `unit`: whose "/kg" goes with its amount. `plain`: only kept in one piece, not bold. */
export function Figures({ text, unit = 'none', plain = false }: { text: string; unit?: 'none' | 'first' | 'all'; plain?: boolean }): ReactNode {
  const out: ReactNode[] = [];
  let at = 0;
  for (const [n, m] of [...text.matchAll(FIGURE)].entries()) {
    const whole = unit === 'all' || (unit === 'first' && n === 0);
    const figure = whole ? m[0] : m[0].slice(0, m[0].length - (m[1]?.length ?? 0));
    out.push(text.slice(at, m.index));
    out.push(plain ? <span key={n} className="dp-nw">{figure}</span> : <b key={n} className="dp-fig">{figure}</b>);
    at = m.index + figure.length;
  }
  return [...out, text.slice(at)];
}
