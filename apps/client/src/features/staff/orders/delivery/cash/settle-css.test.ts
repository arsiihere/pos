// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as ../css-qa-ui.test.ts does
/* eslint-disable no-restricted-imports */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 12 v1.6 pre-pilot 4 (owner 2026-12-22 01:03, "note-count sheet cut off"; QA f149d0d17, kiosk 1568×711): the shared
// note count (desk/note-count.tsx, the ShiftClose markup) is two columns of 120 + 56 + n + 56 + 96 px rows, ~824 px, and
// the settle sheet was the default 600 px `.dlg`: it scrolled sideways and cut the right column. The settle sheet's own
// rules (staff-12-delivery-settle.css) widen the centred sheet and let the count's columns shrink and wrap to one on a
// narrow sheet; the shift close keeps staff-05-desk.css as it is.
const KIT = join(__dirname, '../../../../../../../../packages/ui-kit/components');
const file = join(KIT, 'staff-12-delivery-settle.css');
const css = (existsSync(file) ? readFileSync(file, 'utf8') : '').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (sel: string) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1]!.trim() === sel).map((m) => m[2]!).join(';');

describe('[12 v1.6 pre-pilot 4] the settle sheet fits its note count', () => {
  it('the centred settle sheet is wider than the 600 px default, never wider than the screen', () => {
    expect(rule('.pu .scrim:not(.scrim--sheet) > .dlg.dl-settle-dlg')).toMatch(/width:\s*min\(880px,\s*calc\(100vw - 32px\)\)/);
  });
  it('the count wraps its columns (two when they fit, else one) and every column may shrink', () => {
    expect(rule('.pu .dlg.dl-settle-dlg .dk-count')).toMatch(/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(300px,\s*1fr\)\)/);
  });
  it('a row keeps its − / + at 48 px and lets the name, the count and the money give way', () => {
    const r = rule('.pu .dlg.dl-settle-dlg .dk-cnt');
    expect(r).toMatch(/grid-template-columns:\s*minmax\(64px,\s*104px\) 48px minmax\(28px,\s*1fr\) 48px minmax\(64px,\s*auto\)/);
    expect(rule('.pu .dlg.dl-settle-dlg .dk-cnt .money')).toMatch(/min-width:\s*0/);
  });
  it('is the settle sheet\'s own: no rule outside .dl-settle-dlg', () => {
    const sels = [...css.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!.trim()).filter((s) => !s.startsWith('@'));
    expect(sels.length).toBeGreaterThan(0);
    for (const s of sels) expect(s).toContain('.dl-settle-dlg');
  });
  // the settle with door payments has its own class: with the rider app off the window is `main`'s
  it('[12r QA R-101; SW-3] the rider app\'s styles name no window of `main`: only .dl-door-dlg', () => {
    const own = readFileSync(join(KIT, 'staff-12r-counter.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(own).toContain('.dl-door-dlg');
    expect(own).not.toContain('.dl-settle-dlg');
  });
});
