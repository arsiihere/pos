// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as css-qa19.test.ts)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

const KIT = join(__dirname, '../../../../../packages/ui-kit/components');
const strip = (name: string) => readFileSync(join(KIT, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// the Pass and KDS sheets (pulse-03 is the frames' byte copy, kds-03-additions the 03b layer)
const SHEETS = ['pulse-03.css', 'kds-03-additions.css'];
const rules = SHEETS.flatMap((f) =>
  strip(f)
    .split('}')
    .map((r) => r.split('{'))
    .filter((p) => p.length === 2)
    .map(([sel, body]) => ({ sel: sel!.trim(), body: body! })),
);
/** the last compound of each selector of a rule (`.pcards--fixed > .pc > .pc__ls` → `.pc__ls`) */
const lasts = (sel: string) => sel.replace(/^:is\(|\)$/g, '').split(',').map((s) => s.trim().split(/\s|>/).filter(Boolean).at(-1)!);

describe('[03b v1.0.43 KQ25-2, KQ25-8] the Pass and KDS scroll areas', () => {
  const gutter = rules.filter((r) => /scrollbar-gutter:\s*stable/.test(r.body)).flatMap((r) => lasts(r.sel));
  it('QA25-2: every scroll area keeps its bar\'s room (scrollbar-gutter: stable) — a bar that appears moves nothing sideways', () => {
    const areas = rules.filter((r) => /overflow(-y)?:\s*(auto|scroll)/.test(r.body)).flatMap((r) => lasts(r.sel));
    expect(areas.length).toBeGreaterThan(5);
    for (const a of areas) expect(gutter, `${a} scrolls without a stable gutter`).toContain(a);
  });
  it('QA25-8: no scroll area is `overflow: scroll` (a bar and arrows with nothing to scroll); the lines area\'s rows are whole pixels and it has no bottom padding', () => {
    expect(rules.filter((r) => /overflow(-[xy])?:\s*scroll/.test(r.body)).map((r) => r.sel)).toEqual([]);
    const g = rules.find((r) => r.sel === '.pcards--fixed > .pc > .pc__ls > .pc__g');
    expect(g?.body).toMatch(/height:\s*20px/);
    expect(g?.body).toMatch(/box-sizing:\s*border-box/);
    expect(rules.some((r) => r.sel === '.pcards--fixed > .pc > .pc__ls' && /padding-bottom:\s*0/.test(r.body))).toBe(true);
  });
});

// ⚠️ 03b v1.0.44 KQ26-2: the strip of v1.0.43 KQ25-4 (`stripLayout`, `stripRoom`) is withdrawn — the band is always
// reserved (css-qa26.test.ts)
