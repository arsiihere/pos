// S35 f keeps node:* out of the browser code; this test reads the desk's CSS sources (vitest serves a `.css?raw` import
// empty), so it reads the files from disk
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// 05 v1.0.43 DU-27 (build-shots A-8): the desk's danger banners are red whatever order the bundle puts the 02b-TK
// layer in. staff-02b-tk.css sets `.tk-banner { background: var(--info-tint) }` (one class); a desk danger rule of the
// same weight loses to it when that file comes later, and the banner drew blue (DeskOffline, DeskError, …).

const DIR = join(__dirname, '../../../../../packages/ui-kit/components');
const read = (f: string) => readFileSync(join(DIR, f), 'utf8');
const desk = read('staff-05-desk.css');
const FILES: Record<string, string> = Object.fromEntries(['staff-05-desk.css', 'staff-05-desk-u2.css', 'staff-05-desk-u3.css', 'staff-05-desk-u4.css'].map((f) => [f, read(f)]));

/** the class-level weight of a selector (classes, attributes, pseudo-classes); `:where(…)` weighs nothing */
function classWeight(sel: string): number {
  const s = sel.replace(/:where\([^)]*\)/g, '');
  return (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
}

function rulesWith(cls: string): Array<{ file: string; selector: string }> {
  const out: Array<{ file: string; selector: string }> = [];
  for (const [f, src] of Object.entries(FILES)) {
    const css = src.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{[^}]*\}/g))
      for (const sel of m[1]!.split(',').map((x) => x.trim()))
        if (sel.includes(cls) && /background/.test(m[0])) out.push({ file: f, selector: sel });
  }
  return out;
}

describe('[05 v1.0.43 DU-27] desk banner colours outrank the 02b-TK .tk-banner', () => {
  it('every danger-banner background rule weighs more than one class (A-8)', () => {
    const rules = rulesWith('tk-banner--danger');
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(classWeight(r.selector), `${r.file}: ${r.selector}`).toBeGreaterThan(1);
  });
});

describe('[05 v1.0.43 DU-33] alert cards on the kiosk desk stand over the rail\'s foot (A-21)', () => {
  it('the side stack (.abns, not phone / wide) moves to the rail\'s start and bottom while the kiosk desk shows; the pay column is free', () => {
    const css = desk.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find((m) => m[1]!.includes(':has(.dk-root--kiosk)') && m[1]!.includes('.abns:not(.abns--phone):not(.abns--wide)'));
    expect(rule, 'rule').toBeDefined();
    const decl = rule![2]!;
    expect(decl).toMatch(/inset-inline-end:\s*auto/);
    expect(decl).toMatch(/inset-inline-start:\s*\d+px/);
    expect(decl).toMatch(/top:\s*auto/);
    expect(decl).toMatch(/bottom:\s*\d+px/);
    // narrower than the 540 px rail
    expect(Number(/width:\s*(\d+)px/.exec(decl)![1])).toBeLessThanOrEqual(508);
    // outranks pulse-staff.css `:where(.pu) .abns` (one class)
    expect(classWeight(rule![1]!.trim())).toBeGreaterThan(1);
  });
});

describe('[05 v1.0.46 DU-41] a returned line strikes its name and price cells only (R2-3)', () => {
  it('the strike is on .dk-ln__name and .money, never on the whole .n cell (its chips)', () => {
    expect(desk).toContain('.dk-ln--off .dk-ln__name, .dk-ln--off .money { color: var(--ink-faint); text-decoration: line-through; }');
    expect(desk).not.toMatch(/\.dk-ln--off \.n[ ,{]/);
  });
});

describe('[05 v1.0.47 QA-29, F41] Close the day: the open-bills row never overflows the page', () => {
  it('the inline bills row wraps (it outranks `.dk-sub div`, which never wraps) and may shrink', () => {
    const css = FILES['staff-05-desk-u3.css']!.replace(/\/\*[\s\S]*?\*\//g, '');
    const rule = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].find((m) => m[1]!.includes('dk-sub__inline'));
    expect(rule?.[2]).toMatch(/flex-wrap:\s*wrap/);
    expect(rule?.[2]).toMatch(/min-width:\s*0/);
    expect(classWeight(rule![1]!.trim())).toBeGreaterThan(classWeight('.dk-sub div'));
  });
});


// 05 v1.0.47 QA-29 (desk QA round 1): the layout minors on the desk, as CSS rules (a browser check runs in CI's e2e)
describe('[05 v1.0.47 QA-29, F5, F6, F49, F50] desk layout rules', () => {
  const qa = read('staff-05-desk-qa1.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...qa.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), decl: m[2]! }));
  const ruleOf = (part: string) => rules.find((r) => r.sel.includes(part));

  it('F5: the shell toast and the desk toasts stand at the top (bottom: auto), never over the pay foot', () => {
    for (const part of ['.pu:has(.dk-root) .toast', '.tk-toast.dk-x-toast', '.tk-toast.dk-u2-toast']) {
      const r = ruleOf(part);
      expect(r, part).toBeDefined();
      expect(r!.decl).toMatch(/top:\s*96px/);
      expect(r!.decl).toMatch(/bottom:\s*auto/);
    }
    // outranks staff-05-desk-u2.css `.dk-root .tk-toast.dk-u2-toast` (3) and pulse-staff.css `:where(.pu) .toast` (1)
    expect(classWeight(ruleOf('.tk-toast.dk-u2-toast')!.sel.split(',').find((x) => x.includes('dk-u2-toast'))!.trim())).toBeGreaterThan(3);
  });

  it('F6 / F50: the bill lines never shrink (flex: none), the list scrolls, a long name wraps', () => {
    expect(ruleOf('.dk-lines > .dk-ln')!.decl).toMatch(/flex:\s*none/);
    expect(rules.find((r) => r.sel === '.dk-lines')!.decl).toMatch(/overflow-y:\s*auto/);
    expect(ruleOf('.dk-ln .dk-ln__name')!.decl).toMatch(/overflow-wrap:\s*anywhere/);
    expect(ruleOf('[dir="rtl"] .dk-row__m b')!.decl).toMatch(/line-height:\s*1\.9/);
  });

  it('F49: the To pay / Paid today segment is 56 px; no desk text under 14 px in the desk layers', () => {
    expect(ruleOf('.dk-seg button')!.decl).toMatch(/min-height:\s*56px/);
    expect(ruleOf('.cd-open')!.decl).toMatch(/min-height:\s*56px/);
    expect(ruleOf('.dk-root .tk-kbd')!.decl).toMatch(/font-size:\s*14px/);
    // every smaller size in the base layer is overridden here
    const small = [...desk.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^}]*font-size:\s*1[0-3]px[^}]*\}/g)].map((m) => m[1]!.trim());
    for (const sel of small) expect(qa.includes(sel.replace(/^:where\(\.dk-root\) /, '.dk-root ')), sel).toBe(true);
  });
});

// 05 v1.0.48 QB-11 (desk QA round 2): the layout minors as CSS rules (a browser check runs in CI's e2e)
describe('[05 v1.0.48 QB-11, R2-29 R2-33] desk layout rules (round 2)', () => {
  const qa2 = read('staff-05-desk-qa2-desk.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...qa2.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), decl: m[2]! }));
  const ruleOf = (part: string) => rules.find((r) => r.sel.includes(part));

  it('R2-29: the context title never runs under "Customer screen" (its column shrinks, the button keeps its width); the rail list scrolls, its last row never under the stats', () => {
    expect(ruleOf('.tk-ctx > div')!.decl).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*max-content/);
    expect(classWeight(ruleOf('.tk-ctx > div')!.sel)).toBeGreaterThan(classWeight('.top .tk-ctx > div'));
    expect(ruleOf('.cd-open')!.decl).toMatch(/white-space:\s*nowrap/);
    expect(ruleOf('.dk-root .dk-list')!.decl).toMatch(/overflow-y:\s*auto/);
  });

  it('R2-33: the pay column’s blocks never squash ("Customer gave" keeps its height when the change tip shows); the column scrolls', () => {
    expect(ruleOf('.dk-pay__b > *')!.decl).toMatch(/flex-shrink:\s*0/);
    expect(ruleOf('.dk-root .dk-pay__b')!.decl).toMatch(/overflow-y:\s*auto/);
  });
});
