// 17 v0.4 picture 80 (QA P9-10): the kit's later `.pos-scrim { position: absolute }` hung the field sheet on the scrolled page.
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../../../../../../packages/ui-kit/components/owner-forms-17.css'), 'utf8');

it('[picture 80; QA P9-10] the field sheet stands on the screen, whatever the page is scrolled to', () => {
  expect(/^\.pos-scrim\.tfo-scrim \{([^}]*)\}/m.exec(css)?.[1] ?? '').toMatch(/position: fixed;.*z-index: 20;/);
});

it('[QA P9-13] the stock table\'s "Add" sheet too', () => {
  const kit = readFileSync(join(__dirname, '../../../../../../packages/ui-kit/components/bundle.css'), 'utf8');
  expect(/^\.pos-scrim:has\(> \.pos-sheet\) \{([^}]*)\}/m.exec(kit)?.[1] ?? '').toMatch(/position: fixed;.*z-index: 20;/);
});

it.each([
  ['suppliers-14.css', 'input.kh-in'],
  ['pulse-dine.css', '.pu[lang="ur"] input.inp:not(.inp--plate, .inp--big)'],
  ['bundle.css', '[lang="ur"] input.pos-input:not(.pos-input--mono):not(.pos-input--code)'],
])('[QA P9-17] %s: a line as high as Urdu letters need, so that none is cut while it is typed', (file, box) => {
  const css = readFileSync(join(__dirname, '../../../../../../packages/ui-kit/components', file), 'utf8');
  expect(css.split('\n').filter((l) => l.startsWith(`${box} {`)).join()).toContain('line-height: 48px;');
});

it('[QA P9-19] the phone head of the Stock page: the day and the menu under the title, never one over the other', () => {
  const kit = readFileSync(join(__dirname, '../../../../../../packages/ui-kit/components/bundle.css'), 'utf8');
  expect(kit).toContain('.pos-page--stock .pos-appbar--phone { flex-wrap: wrap;');
  expect(kit).toContain('.pos-page--stock .pos-appbar--phone > :is(.pos-chip, [data-status-line]) { order: 1; max-width: 100%; }');
});
