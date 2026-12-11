import { singularFor } from '../../i18n/en';

/**
 * Fills a ` · `-separated alert template; a part whose parameter is empty is dropped (no "T · …", Q-57: no
 * "{waiting} waiting"). ⚠️ 01d v1.3.36 QA23-10: the one filler of every alert card / title (labels.ts, labels-03b.ts):
 * a count of 1 takes the singular noun through the same rule as `fill` (i18n/en.ts singularFor) — "1 line", never
 * "1 lines".
 */
export function fillLine(template: string, values: Record<string, string | null>): string {
  const has = (part: string) =>
    [...part.matchAll(/\{(\w+)\}/g)].every(([, name]) => {
      const v = values[name as string];
      return v !== null && v !== undefined && v !== '';
    });
  const parts = template.split(' · ');
  const kept = parts.filter(has);
  const ones = Object.keys(values).filter((k) => values[k] === '1');
  const filled = (kept.length > 0 ? kept : parts).map((part) => singularFor(part, ones).replace(/\{(\w+)\}/g, (_whole, name: string) => values[name] ?? ''));
  return filled.join(' · ').replace(/\s+/g, ' ').trim();
}
