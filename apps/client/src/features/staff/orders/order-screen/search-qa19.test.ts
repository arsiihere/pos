// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as css-qa2.test.ts does)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02b QA19-27 (NIT): the tablet's dine-in menu search was an unstyled browser field with an eye icon — its styles
// were the takeaway screen's only (.osc--tk). Every order screen's search is the styled field with the search icon.
const css = readFileSync(join(__dirname, '../../../../../../../packages/ui-kit/components/staff-02b-tk.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const SRC = readFileSync(join(__dirname, 'OrderScreen.tsx'), 'utf8');
const blocks = (sel: string): string[] => {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (m[1]!.split(',').some((s) => s.trim() === sel)) out.push(m[2]!);
  return out;
};

describe('[02b QA19-27] the menu search is a styled field on every order screen', () => {
  it('the field and its input are styled for any order screen (dine-in too), not the takeaway screen only', () => {
    expect(blocks('.osc .tk-ksearch .search').join(';')).toMatch(/border: 1.5px solid/);
    expect(blocks('.osc .tk-ksearch .search input').join(';')).toMatch(/border: 0/);
    expect(blocks('.order--phone .tk-ksearch .search').join(';')).toMatch(/border: 1.5px solid/);
  });
  it('the search icon, never an eye', () => {
    expect(SRC).not.toMatch(/'search' : 'eye'/);
  });
});
