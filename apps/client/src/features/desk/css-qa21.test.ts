// S35 f keeps node:* out of the browser code; this test reads the desk's CSS and the rail's source from disk
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02a v1.1.29 DN-91 (QA21-28): on the tablet's 430 px rail, T2's row chips ("Waiting", "Back · approved", "Ready",
// "New items") stayed on one line and ran past the rail into the pay column, over "Already paid" (a Chromium check of
// the built CSS: the chips' right edge 441 px > the rail's 430 px; with the rule, 281 px on two lines).

const DIR = join(__dirname, '../../../../../packages/ui-kit/components');
const css = readFileSync(join(DIR, 'staff-05-desk.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const RAIL = readFileSync(join(__dirname, 'Rail.tsx'), 'utf8');

describe('[02a v1.1.29 DN-91, QA21-28] a bill row\'s chips stay inside the rail', () => {
  it('the row\'s chip line is `.row.dk-x-gap6` under `.dk-row__m`, and it wraps (weightier than the desk\'s `:where(.dk-root) .row`)', () => {
    expect(RAIL).toMatch(/<span className="row dk-x-gap6">\s*\{chips\}/);
    expect(RAIL).toMatch(/<span className="dk-row__m">/);
    const rule = /\.dk-row__m > \.row\.dk-x-gap6 \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('flex-wrap: wrap');
    expect(rule).toContain('min-width: 0');
    expect(css).toMatch(/:where\(\.dk-root\) \.row \{ display: flex;/);
  });
});
