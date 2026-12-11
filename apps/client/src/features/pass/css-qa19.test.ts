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
      expect(r).not.toMatch(/--pcols|padding-inline|width/);
    }
    expect(rules.some((r) => /bottom: 16px/.test(r) && /top: auto/.test(r))).toBe(true);
  });
  it('the Pass list leaves room under its cards for the stack (scroll room only)', () => {
    expect(BANNER).toContain("{ sel: 'main.pass .pscroll', edge: 'bottom' }");
  });
});
