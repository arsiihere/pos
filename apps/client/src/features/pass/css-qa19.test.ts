// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa18.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 03b v1.0.34 KQ19-9 (QA19-9 (a)): an alert card re-flowed the Pass grid from 3 columns to 2 and back. No rule
// changes the grid's columns or width while a banner shows; the stack docks at the bottom and the list gets scroll room.
const KIT = join(__dirname, '../../../../../packages/ui-kit/components');
const strip = (name: string) => readFileSync(join(KIT, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const css = ['pulse-03.css', 'kds-03-additions.css', 'pulse-staff.css', 'staff-02-additions.css'].map(strip).join('\n');
const BANNER = readFileSync(join(__dirname, '../alerts/Banner.tsx'), 'utf8');

describe('[03b v1.0.34 KQ19-9] alerts never re-flow the Pass grid', () => {
  it('no rule keyed on a shown banner changes the Pass grid columns or its width', () => {
    const rules = css.split('}').filter((r) => /main\.pass/.test(r) && /\.abns/.test(r));
    for (const r of rules) {
      // ⚠️ 03b v1.0.44 KQ26-2: a rule may size the stack itself (its lane's width); never the grid
      expect(r).not.toMatch(/--pcols|\.pscroll|\.pcards/);
    }
    // ⚠️ 03b v1.0.43 KQ25-4: ~~bottom: 16px~~ — the stack's bottom is the banner strip's (~~--pb-abns~~ ⚠️ 03b v1.0.44 KQ26-2:
    // --pb-bottom, the always-reserved band's foot, pass/banner-strip.ts)
    expect(rules.some((r) => /bottom: var\(--pb-bottom/.test(r) && /top: auto/.test(r))).toBe(true);
  });
  it('[03b v1.0.43 KQ25-4] ~~the Pass list leaves room under its cards for the stack~~ — the stack sits in its own strip, not over the cards', () => {
    expect(BANNER).not.toContain("{ sel: 'main.pass .pscroll', edge: 'bottom' }");
    for (const sel of ['.abns', '.toast', '.staff__warn']) {
      const pb = css.split('}').filter((r) => r.includes('main.pass) ' + sel + ' {') || r.includes('main.pass) ' + sel + ' {'));
      expect(pb.some((r) => /bottom: var\(--pb-/.test(r)), sel).toBe(true);
    }
  });
});
