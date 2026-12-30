// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as pass/css-qa26.test.ts)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 03b v1.0.48 KQ28-2 (QA27 #25: "Extra makhan" under a tiny inner scroll bar): every modifier and note is always
// visible on a KDS card — the screen's card height is a minimum, nothing inside a card scrolls or clips. The browser
// half (every option of a 6-option card on screen, no scrollable element in a card) is e2e 03b-kds "[KQ28-2]".

const KIT = join(__dirname, '../../../../../packages/ui-kit/components');
const strip = (name: string) => readFileSync(join(KIT, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = ['pulse-03.css', 'kds-03-additions.css']
  .flatMap((f) => strip(f).split('}'))
  .map((r) => r.split('{'))
  .filter((p) => p.length === 2)
  .map(([sel, body]) => ({ sel: sel!.replace(/\s+/g, ' ').trim(), body: body! }));
const decl = (body: string, prop: string): string | null => {
  const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(body);
  return m === null ? null : m[1]!.trim();
};

describe('[03b v1.0.48 KQ28-2] a KDS card never scrolls or clips inside', () => {
  it('no rule on a card or its body / options / notes sets overflow other than visible', () => {
    const card = /(^|[\s>,(])\.kl(\b(?!__slot|__acts|--gap)|__body|__opts|__note|__on|__it|__sub)/;
    const bad = rules.filter((r) => card.test(r.sel) && !/\.kl__slot|\.kl__acts|\.ktm|\.btn|\.kl__why|\.kl__tags|\.kl__msg/.test(r.sel)).flatMap((r) =>
      ['overflow', 'overflow-y', 'overflow-x'].flatMap((p) => {
        const v = decl(r.body, p);
        return v === null || v === 'visible' ? [] : [`${r.sel} { ${p}: ${v} }`];
      }),
    );
    expect(bad).toEqual([]);
  });
  it('[03b v1.0.52 LF-2] a row is as tall as its tallest card, also on a full screen; the screen\'s card height is each card\'s minimum', () => {
    const grids = rules.filter((r) => /\.kcards--fixed$/.test(r.sel) && decl(r.body, 'grid-auto-rows') !== null);
    expect(grids.length).toBeGreaterThan(0);
    for (const g of grids) expect(decl(g.body, 'grid-auto-rows')).toBe('max-content');
    expect(rules.filter((r) => r.sel === '.kcards--fixed > .kl').map((r) => decl(r.body, 'min-height')).filter((x) => x !== null)).toEqual(['var(--card-h, 0)']);
  });
});
