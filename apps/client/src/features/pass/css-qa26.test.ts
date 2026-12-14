// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as css-qa25.test.ts)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';
import { KDS_GRID } from '../kds/fixed-grid';
import { BAND_GAP, BAND_H, BAND_VARS, bandLanes, STACK_SHARE } from './banner-strip';

const KIT = join(__dirname, '../../../../../packages/ui-kit/components');
const strip = (name: string) => readFileSync(join(KIT, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = ['pulse-03.css', 'kds-03-additions.css']
  .flatMap((f) => strip(f).split('}'))
  .map((r) => r.split('{'))
  .filter((p) => p.length === 2)
  .map(([sel, body]) => ({ sel: sel!.trim(), body: body! }));
const SCREEN = readFileSync(join(__dirname, 'PassScreen.tsx'), 'utf8');

describe('[03b v1.0.44 KQ26-2] QA26-2: the Pass banner band is always reserved', () => {
  it('the band is drawn always (never hidden) at one fixed height; no rule hides it or sizes it by what shows', () => {
    expect(SCREEN).toMatch(/<div className="pbanners" ref=\{stripRef\} data-banner-strip="" aria-hidden="true" \/>/);
    expect(rules.some((r) => r.sel.includes('.pbanners[hidden]'))).toBe(false);
    const band = rules.filter((r) => r.sel === '.pass > .pbanners');
    expect(band.length).toBe(1);
    expect(band[0]!.body).toMatch(new RegExp(`(^|;)\\s*height:\\s*${BAND_H}px`));
    expect(band[0]!.body).toMatch(new RegExp(`min-height:\\s*${BAND_H}px`));
    // the card height is the area's: nothing is added back for a banner any more
    expect(SCREEN).not.toMatch(/stripRoom|useBannerStrip/);
  });
  it('every band item is one row of at most the band, at its foot, and clips its content (no scroll bar)', () => {
    for (const sel of ['.pu:has(main.pass) .abns {', '.pu:has(main.pass) .toast {']) {
      const r = rules.find((x) => `${x.sel} {` === sel);
      expect(r, sel).toBeDefined();
      expect(r!.body).toMatch(/bottom: var\(--pb-bottom/);
      expect(r!.body).toMatch(new RegExp(`height: ${BAND_H}px`));
      expect(r!.body).toMatch(/overflow: hidden/);
    }
    expect(rules.find((x) => x.sel === '.pu:has(main.pass) .staff__warn' && /--pb-bottom/.test(x.body))).toBeDefined();
    // no Pass band rule uses the withdrawn strip variables
    expect(rules.filter((r) => /--pb-(abns|toast|warn)\b/.test(r.body)).map((r) => r.sel)).toEqual([]);
  });
  it('bandLanes: two fixed lanes — the stack at the inline start, the toast / warning lane at the end; RTL swaps the sides', () => {
    const box = { left: 14, right: 1554, bottom: 635 };
    const ltr = bandLanes(box, 1568, 711, false);
    const width = 1554 - 14;
    expect(ltr['--pb-bottom']).toBe(711 - 635);
    expect(ltr['--pb-start']).toBe(14);
    expect(ltr['--pb-end']).toBe(1568 - 1554);
    expect(ltr['--pb-stack-w']).toBe(Math.round((width - BAND_GAP) * STACK_SHARE));
    expect(ltr['--pb-stack-w'] + BAND_GAP + ltr['--pb-end-w']).toBe(width);
    const rtl = bandLanes({ left: 20, right: 1554, bottom: 635 }, 1568, 711, true);
    expect(rtl['--pb-start']).toBe(14);
    expect(rtl['--pb-end']).toBe(20);
    expect(Object.keys(ltr).sort()).toEqual([...BAND_VARS].sort());
  });
  it('the lanes depend only on the band\'s box: nothing that shows in it changes them', () => {
    const box = { left: 14, right: 786, bottom: 1200 };
    expect(bandLanes(box, 800, 1280, false)).toEqual(bandLanes({ ...box }, 800, 1280, false));
  });
});

describe('[03b v1.0.44 KQ26-8b] QA25-8: a fixed-row box\'s rows clip their content; its controls fit the row', () => {
  const body = (sel: string) => rules.filter((r) => r.sel === sel).map((r) => r.body).join(';');
  it('the Pass card\'s status slot: rows exactly 40 px, clipped; a control in one at most 40 px (was "Ask a manager" 44 px)', () => {
    expect(body('.pcards--fixed > .pc > .pc__slot > *')).toMatch(/height: 40px; max-height: 40px; overflow: hidden/);
    expect(body('.pcards--fixed > .pc > .pc__slot :is(.btn, .tk-btn, button)')).toMatch(/min-height: 0; height: 40px; max-height: 40px/);
  });
  it('the Pass dock: rows clipped, no margin or block padding on the handed row, controls at most 44 px of its 52', () => {
    expect(body('.pdock__items > *')).toMatch(/overflow: hidden/);
    expect(body('.pdock .pass-undo')).toMatch(/margin: 0; padding-block: 0/);
    expect(body('.pdock__items :is(.btn, .tk-btn)')).toMatch(/height: 44px; max-height: 44px/);
  });
  it('the KDS card: its slot\'s rows clipped; the fixed card\'s ring 48 px, body gaps 6 px, acts without top padding', () => {
    expect(body('.kcards--fixed > .kl .kl__slot > *')).toMatch(/max-height: 36px; box-sizing: border-box; overflow: hidden/);
    const ring = rules.filter((r) => r.sel === '.kcards--fixed > .kl .ktm .ring').at(-1)!;
    expect(ring.body).toMatch(/width: 48px; height: 48px/);
    expect(body('.kcards--fixed > .kl .kl__body')).toMatch(/gap: 6px/);
    expect(body('.kcards--fixed > .kl > .kl__acts')).toMatch(/padding-top: 0/);
  });
  it('same class, the Pass takeover section: one whole card (the takeover floor) plus its head; one card column in portrait', () => {
    const tko = rules.filter((r) => r.sel === '.pscroll > .tko' && /height: \d+px/.test(r.body)).at(-1)!;
    const h = Number(/(?:^|;)\s*height: (\d+)px/.exec(tko.body)![1]);
    expect(h).toBe(KDS_GRID.takeover.floor + 84);
    const css = strip('kds-03-additions.css');
    expect(css).toMatch(/@media \(orientation: portrait\) \{\s*\.pscroll > \.tko \.tko__b \{ grid-template-columns: minmax\(0, 1fr\) 220px; \}\s*\.pscroll > \.tko \.kcards \{ --kcols: 1; \}/);
  });
});
