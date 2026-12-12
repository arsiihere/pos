// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa2.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02a v1.1.32 DN-99 (QA24-11 NIT): "Served (I took it)" sat over the end of "Chicken Karahi — Half" in the "Ready at
// the Pass" row — the name and the button were inline children of a block `.sub`, 0 px apart. The row is a flex row: the
// name takes the free width and wraps, the button keeps its width beside it or wraps under it. The golden service step 37
// measures the boxes in Chromium.
const KIT = join(__dirname, '../../../../../../../packages/ui-kit/components');
const css = readFileSync(join(KIT, 'pulse-dine.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const SRC = readFileSync(join(__dirname, 'U3Parts.tsx'), 'utf8');
const rule = (sel: string): string => new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';

describe('[02a v1.1.32 DN-99, QA24-11] the at-the-Pass dish row never lets its button cover the name', () => {
  it('the dish row is a wrapping flex row with a gap; the name shrinks and wraps; the button keeps its width', () => {
    expect(SRC).toMatch(/className="sub dn-prom__dish" data-at-pass-dish=\{e\.name\}>\s*<span className="dn-prom__dish-n" data-at-pass-name="">/);
    const row = rule('.dn-prom__t .sub.dn-prom__dish');
    expect(row).toContain('display: flex');
    expect(row).toContain('flex-wrap: wrap');
    expect(row).toMatch(/column-gap: (?:[1-9]\d*)px/);
    const name = rule('.dn-prom__dish-n');
    expect(name).toContain('min-width: 0');
    expect(name).toContain('overflow-wrap: break-word');
    expect(name).not.toMatch(/text-overflow|overflow: hidden|white-space: nowrap/);
    const btn = rule('.dn-prom__dish > .btn');
    expect(btn).toContain('flex: none');
  });

  it('wins over the block `.sub` rule: the more specific selector comes after it', () => {
    expect(css.indexOf('.dn-prom__t .sub.dn-prom__dish {')).toBeGreaterThan(css.indexOf('.dn-prom__t .sub {'));
  });
});
