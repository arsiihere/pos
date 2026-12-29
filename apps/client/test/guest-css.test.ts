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
