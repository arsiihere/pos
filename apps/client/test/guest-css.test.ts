import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../../../packages/ui-kit/components/guest.css'), 'utf8');
const layer = (rule: string): number => Number(new RegExp(`^${rule.replaceAll('.', '\\.')} \\{[^}]*z-index: (\\d+)`, 'm').exec(css)?.[1] ?? 0);

it('[02q §3.14 P-4] QA P7-4: the × of a dish’s page lies over the video, or a phone has no way out', () => {
  expect(layer('.gq__film')).toBeGreaterThan(0);
  expect(layer('.gq .gq__x')).toBeGreaterThan(layer('.gq__film'));
});

it('[02q P-1a, PR-4] QA P7-5: "Most ordered today" comes and goes by itself, so it takes no place in the card', () => {
  expect(/^\.gq__tag \{ position: absolute;/m.test(css)).toBe(true);
  // where there is no photo, its 16 px lie in the edge above the name
  const [, edge] = /^\.gq__card \{[^}]*padding: (\d+)px/m.exec(css)!;
  const [, high] = /^\.gq__tag \{[^}]*line-height: (\d+)px/m.exec(css)!;
  expect(Number(edge)).toBeGreaterThan(Number(high));
});

it('[02q PR-4] QA P7-7: in design C the Urdu mark is in the page’s own Nastaliq, 14 px at least', () => {
  expect(css).toMatch(/^\.gq:not\(\.gq--plain\)\[dir='rtl'\] \.gq__tag \{ font-family: [^}]*Lalezar/m);
  const [, size] = /^\.gq--plain\[dir='rtl'\] \.gq__card \.gq__tag \{[^}]*font-size: (\d+)px/m.exec(css) ?? [];
  expect(Number(size)).toBeGreaterThanOrEqual(14);
});

it('[02q §3.5] QA P7-12: "Order received" lies over every part of the cards that scroll under it, and under the popups', () => {
  const parts = ['.gq__open::after', '.gq__tag', '.gq__film', '.gq--plain .gq__plus', '.gq__cats'].map(layer);
  expect(Math.min(...parts)).toBeGreaterThan(0);
  expect(layer('.gq__over')).toBeGreaterThan(Math.max(...parts));
  expect(layer('.gq__over')).toBeLessThan(layer('.gq__veil'));
});
