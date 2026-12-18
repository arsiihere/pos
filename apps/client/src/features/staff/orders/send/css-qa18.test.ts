// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa2.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02b v1.0.54 DN-B66 (QA18-17): the Sent dialog's "From the counter" head row wrapped one word per line — its one <b>
// sat in the `.sl` grid's 40 px first column. The head spans the whole row and does not wrap.
const KIT = join(__dirname, '../../../../../../../packages/ui-kit/components');
const strip = (name: string) => readFileSync(join(KIT, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// pulse-02.css stays a byte copy of the handoff file: the 02 additions live in staff-02-additions.css (loaded after it)
const grid = strip('pulse-02.css');
const css = strip('staff-02-additions.css');
const SRC = readFileSync(join(__dirname, 'SendDialog.tsx'), 'utf8');

describe('[02b v1.0.54 DN-B66] QA18-17: the Sent dialog\'s "From the counter" head', () => {
  it('is a `.sl.sl--h` row whose <b> spans every column, on one line', () => {
    expect(SRC).toMatch(/className="sl sl--h"[^>]*>\s*<b>\{t\('cart\.from_counter'\)\}<\/b>/);
    expect(grid).toMatch(/\.sl \{ display: grid; grid-template-columns: 40px /);
    const rule = /\.sl\.sl--h > b \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('grid-column: 1 / -1');
    expect(rule).toContain('white-space: nowrap');
  });
});
