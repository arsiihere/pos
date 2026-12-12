// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as css-qa19.test.ts)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';
import { stripLayout, stripRoom, STRIP_GAP } from './banner-strip';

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

describe('[03b v1.0.43 KQ25-4] the Pass banner strip', () => {
  it('stacks what shows, bottom to top, with one gap between two; what does not show takes no room', () => {
    expect(stripLayout([0, 0, 0])).toEqual({ height: 0, offsets: [0, 0, 0] });
    expect(stripLayout([209, 0, 0])).toEqual({ height: 209, offsets: [0, 209, 209] });
    expect(stripLayout([209, 40, 76])).toEqual({ height: 209 + STRIP_GAP + 40 + STRIP_GAP + 76, offsets: [0, 209 + STRIP_GAP, 209 + STRIP_GAP + 40 + STRIP_GAP] });
    expect(stripLayout([0, 0, 76])).toEqual({ height: 76, offsets: [0, 0, 0] });
  });
  it('the room given back to the card height is the strip and its gap while shown, 0 while hidden', () => {
    const el = document.createElement('div');
    el.hidden = true;
    expect(stripRoom(el)).toBe(0);
    expect(stripRoom(null)).toBe(0);
    el.hidden = false;
    Object.defineProperty(el, 'offsetHeight', { value: 209 });
    expect(stripRoom(el)).toBe(209 + STRIP_GAP);
  });
});
