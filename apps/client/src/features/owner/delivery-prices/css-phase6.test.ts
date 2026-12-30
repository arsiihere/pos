// S35 f keeps node:* out of the browser code; this test reads the owner pages' CSS from disk
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';
import { en } from '../../../i18n/en';
import { ur } from '../../../i18n/ur';

// 08 v1.4.9 E6-18, picture 30 on the phone (QA P6-01). A Chromium check at 390 px: with an `auto` price column
// "Rs 1,900/kg → Rs 2,280/kg" took the row and the name broke inside a word ("Mozzar / ella"); with at most 55 % of the
// row two long rates stand on two lines, two short ones on one, as in the picture.
const css = readFileSync(join(__dirname, '../../../../../../packages/ui-kit/components/pulse-07-owner.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('[08 v1.4.9 E6-18; QA P6-01] "What got dearer" on the phone', () => {
  it('the rates never take more than 55 % of the row from the name', () => {
    const phone = /@media \(max-width: 700px\) \{\s*\.dp-row \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(phone).toContain('grid-template-columns: minmax(0, 1fr) fit-content(55%)');
  });
});

// E6-17 (QA P6-03): the line stood at the top of the page only, many screens above the card on the phone. A Chromium
// check at 1280, 800 and 390 px: the box stays in view at the last card.
describe('[08 v1.4.9 E6-17; QA P6-03] what was saved, or not, stays in view', () => {
  it('the box is sticky', () => {
    expect(/\.dp-said \{([^}]*)\}/.exec(css)?.[1] ?? '').toMatch(/position: sticky; inset-block-start: 8px;/);
  });
});

// Picture 34 (QA P6-10): on the phone "5.7" ended one line and "%" stood alone on the next.
describe('[08 v1.4.9 E6-20; QA P6-10] a number keeps its Rs and its % on one line', () => {
  it.each([['en', en], ['ur', ur]] as const)('%s', (_, texts) => {
    for (const key of ['branches.price_alert.help', 'branches.price_alert.range'] as const) {
      expect(texts[key]).toMatch(/\d\u00a0%/);
      expect(texts[key]).not.toMatch(/\d %|Rs \d/);
    }
  });
});

// E6-7 (QA P6-12): the long text ran out of its half of the row at every size. A Chromium check at 360 – 1280 px, both
// languages: the text stays inside its button.
describe('[08 v1.4.9 E6-7; QA P6-12] "Set the price on the item\'s page" fits its button', () => {
  it('it has a row of its own and may wrap', () => {
    expect(/\.dp-btns \{([^}]*)\}/.exec(css)?.[1] ?? '').toContain('flex-wrap: wrap;');
    expect(/\.dp-btns a\.pos-btn \{([^}]*)\}/.exec(css)?.[1] ?? '').toMatch(/flex-basis: 100%; white-space: normal;/);
  });
});

// Picture 62 (QA P8B-25): it stood as plain text on the page's ground, all of one size.
describe('[15 v0.3 O-37; QA P8B-25] "Last 7 days" is a card, and what came without an order is the biggest in it', () => {
  it('the sizes', () => {
    const size = (sel: string) => Number(new RegExp(`${sel} \\{[^}]*font: \\d+ (\\d+)px`).exec(css)?.[1]);
    expect(size('\\.dp-week__n b')).toBeGreaterThan(size('\\.dp \\.dp-week h2') * 1.4);
  });
});

// A Chromium check at 390 px: 48 columns of paper made the page wider than the phone, and the amounts stood off the screen.
describe('[QA P8B-31] the receipt preview scrolls inside its card', () => {
  it('it never makes the page wider', () => {
    expect(/\.pos-billing__preview \{([^}]*)\}/.exec(css)?.[1] ?? '').toMatch(/contain: inline-size;.*overflow-x: auto;/);
  });
});
