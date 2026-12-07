// S35 f keeps node:* out of the browser code; this test reads the manager lane's CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-cascade.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// 05 v1.0.50 QD-12 (F49) and QD-13 (R3-16): phone sizes and banners that never cover the Manager tools' data.

const DIR = join(__dirname, '../../../../../../packages/ui-kit/components');
const css = readFileSync(join(DIR, 'staff-05-desk-qa3-mgr.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const base = readFileSync(join(DIR, 'pulse-staff.css'), 'utf8');
const styles = readFileSync(join(__dirname, 'styles.ts'), 'utf8');

/** the declarations of every rule whose selector list holds `sel` */
function declsFor(sel: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (m[1]!.split(',').map((x) => x.trim()).includes(sel)) out.push(m[2]!);
  return out;
}
const px = (decls: string[], prop: string) => Math.max(...decls.flatMap((d) => [...d.matchAll(new RegExp(`${prop}:\\s*(\\d+)px`, 'g'))].map((x) => Number(x[1]))), 0);

describe('[05 v1.0.50 QD-12, F49] phone text ≥ 14 px and touch targets ≥ 56 px', () => {
  it('QA measured the banner tags 13 px and the wait line 10 px (pulse-staff.css): on the phone they are 14 px', () => {
    expect(base).toMatch(/\.tag \{[^}]*font-size: 13px/);
    expect(base).toMatch(/\.wt small \{[^}]*font-size: 10px/);
    for (const sel of ['.pu.staff.phone .abn .tag', '.pu.staff.phone .abn .wt small', '.pu.staff.phone .abn .fam', '.pu.staff.phone .tk-count'])
      expect(px(declsFor(sel), 'font-size'), sel).toBeGreaterThanOrEqual(14);
  });

  it('QA measured "Open my shift" 153 × 44 px on the phone: buttons there are ≥ 56 px tall', () => {
    for (const sel of ['.pu.staff.phone .tk-banner .tk-btn', '.pu.staff.phone .abn .btn', '.pu.staff.phone .dk-root .tk-btn']) expect(px(declsFor(sel), 'min-height'), sel).toBeGreaterThanOrEqual(56);
  });

  it('the file is loaded with Manager tools', () => {
    expect(styles).toContain("staff-05-desk-qa3-mgr.css'");
  });
});

describe('[05 v1.0.50 QD-13, R3-16] urgent / escalated banners never cover the Manager tools’ data', () => {
  it('while banners stand at the top-end (470 px wide), the Manager tools page keeps that column free', () => {
    expect(base).toMatch(/\.abns \{[^}]*width: 470px/);
    const d = declsFor('.pu.staff:has(.abns:not(.abns--phone):not(.abns--wide) > *) .dk-root.dk-mgr > .dk-page');
    expect(px(d, 'padding-inline-end')).toBeGreaterThanOrEqual(490);
  });
});
