// S35 f keeps node:* out of the browser code; this test reads the audit CSS sources (vitest serves a `.css?raw` import
// empty), so it reads the files from disk
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// 05 v1.0.48 QB-11 (R2-25): the activity log's text is at least 14 px. pulse-04.css (VU1's byte copy of the hand-off)
// draws the log's small text at 11–13.5 px; pulse-04-audit.css (the log's own layer, loaded after it) lifts every such
// rule inside the log (`.au`, the screen's root) to 14 px, so the void screens that share pulse-04.css keep theirs.

const DIR = join(__dirname, '../../../../../packages/ui-kit/components');
const read = (f: string) => readFileSync(join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** every `selector → px` of a file's rules that set a font size (font-size, or the size in a `font` shorthand) */
function sizes(css: string): Array<{ selector: string; px: number }> {
  const out: Array<{ selector: string; px: number }> = [];
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    const body = m[2]!;
    const size = /font-size:\s*([\d.]+)px/.exec(body) ?? /(?:^|;)\s*font:[^;]*?([\d.]+)px/.exec(body);
    if (size === null) continue;
    for (const selector of m[1]!.split(',').map((x) => x.trim())) out.push({ selector, px: Number(size[1]) });
  }
  return out;
}

/** the activity log's own rules in pulse-04.css: its rows, day lines, foot, filter bar and filter popovers */
const LOG = /^(\.aur|\.au__|\.oc$|\.left$|\.flt|\.pop__|\.cal|\.dr )/;

describe('[05 v1.0.48 QB-11, R2-25] activity log text ≥ 14 px', () => {
  const base = sizes(read('pulse-04.css')).filter((r) => LOG.test(r.selector) && r.px < 14);
  const lifted = new Map(sizes(read('pulse-04-audit.css')).map((r) => [r.selector, r.px]));

  it('every log rule under 14 px in pulse-04.css (12–13 px rows, 11.5 px times) is lifted to ≥ 14 px inside .au', () => {
    expect(base.map((r) => r.selector)).toContain('.aur .t small'); // the hand-off's 11.5 px time line
    expect(base.length).toBeGreaterThan(10);
    for (const r of base) expect(lifted.get(`.au ${r.selector}`), `.au ${r.selector} (was ${r.px}px)`).toBeGreaterThanOrEqual(14);
  });

  it('nothing the log’s own layer sets is under 14 px', () => {
    for (const [selector, px] of lifted) expect(px, selector).toBeGreaterThanOrEqual(14);
  });
});
