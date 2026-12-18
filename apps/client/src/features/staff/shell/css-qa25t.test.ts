// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa24.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02b v1.0.62 DN-B83 – DN-B88, 02a v1.1.33 DN-100 – DN-103 (QA25T, the waiter's TCL 9198S): the tablet's layout
// rules live in ONE layer, staff-qa25t-tablet.css, the staff screens' last (qa5-sizes.ts imports it last). The e2e gate
// 02b-qa25t-layout.spec.ts walks the screens in Chromium at 600 × 928 and 1000 × 528, en and ur; this test pins the rules
// and that no staff layer outranks them.
const KIT = join(__dirname, '../../../../../../packages/ui-kit/components');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const LAYER = strip(readFileSync(join(KIT, 'staff-qa25t-tablet.css'), 'utf8'));
const SIZES = readFileSync(join(__dirname, '../qa5-sizes.ts'), 'utf8');

/** the boxes of one `:is(…)` list in the rule that sets `prop` */
function listOf(prefix: string, decl: string): string[] {
  const m = new RegExp(`${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} :is\\(([^)]*(?:\\([^)]*\\)[^)]*)*)\\) \\{([^}]*)\\}`, 'g');
  for (const hit of LAYER.matchAll(m)) if (hit[2]!.includes(decl)) return hit[1]!.split(',').map((x) => x.trim());
  return [];
}

/** a rough specificity (ids, classes / attributes / pseudo-classes, types) — `:where` counts 0, `:is` / `:not` their widest */
function specificity(sel: string): number {
  let s = sel.replace(/:where\([^)]*\)/g, '');
  let extra = 0;
  s = s.replace(/:(?:is|not)\(([^()]*)\)/g, (_m, inner: string) => {
    extra += Math.max(...inner.split(',').map((x) => specificity(x)));
    return '';
  });
  const classes = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  const types = (s.replace(/\.[\w-]+|\[[^\]]+\]|:+[\w-]+(\([^)]*\))?/g, ' ').match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return classes * 100 + types + extra;
}

const SCROLL = listOf('.pu.staff', 'overflow: auto');
const TEXT = listOf('.pu.staff', 'white-space: normal; overflow: visible; text-overflow: clip');

describe('[02b v1.0.62 DN-B83, QA25T class rule] STAFF_SCROLL: no content container on a staff screen clips its content', () => {
  it('the layer is the staff screens\' last (after the QA5 / QA6 floors)', () => {
    const imports = [...SIZES.matchAll(/^import '([^']+)'/gm)].map((x) => x[1]!);
    expect(imports.at(-1)).toMatch(/staff-qa25t-tablet\.css$/);
  });

  it('every list, sheet body, dialog body, rail and chip row scrolls — the boxes QA25T named, and the rest the search found', () => {
    for (const box of ['.tv__b', '.dlg__b', '.dlg__body', '.dlg', '.pills', '.chipsx', '.cats', '.items', '.lines', '.ph-body', '.needs', '.dn-ny__b', '.dn-nys', '.dn-side', '.dn-lgd', '.zones', '.lcard__b', '.tk-q__scroll', '.tk-drawer__b', '.vsheet-scroll', '.vbody', '.au__body'])
      expect(SCROLL, box).toContain(box);
    // a chip row reads whole at the end of its scroll: no end fade
    expect(LAYER).toMatch(/\.pu\.staff :is\(\.pills, \.chipsx\) \{ -webkit-mask-image: none; mask-image: none; \}/);
  });

  it('no staff layer clips a listed box with a selector that outranks the rule (the byte copies keep their frame-only clip, outranked)', () => {
    const files = readdirSync(KIT).filter((f) => /^(pulse-staff|pulse-02|pulse-04|pulse-dine|staff-.*)\.css$/.test(f) && f !== 'staff-qa25t-tablet.css');
    const ours = specificity('.pu.staff :is(.x)');
    const beat: string[] = [];
    for (const f of files) {
      const css = strip(readFileSync(join(KIT, f), 'utf8'));
      for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        if (!/overflow(?:-[xy])?:\s*(?:hidden|clip)/.test(m[2]!)) continue;
        for (const sel of m[1]!.split(/,(?![^(]*\))/).map((x) => x.trim())) {
          const subject = /(\.[\w-]+)(?::[\w-]+)?\s*$/.exec(sel.replace(/\s*>\s*/g, ' > '))?.[1];
          if (subject === undefined || !SCROLL.includes(subject)) continue;
          if (specificity(sel) >= ours) beat.push(`${f}: ${sel}`);
        }
      }
    }
    expect(beat).toEqual([]);
  });

  it('STAFF_TEXT_WRAP: a one-line label wraps (never an ellipsis), at an Urdu line height', () => {
    expect(TEXT).toEqual(['.dn-t__for', '.dn-t__who', '.dn-nyr__m small', '.tk-ctx small', '.dn-sh__t small', '.ar__t > span:not(.fam)']);
    expect(LAYER).toContain(`.pu.staff[lang="ur"] :is(${TEXT.join(', ')}) { line-height: 1.9; }`);
  });

  it('a short screen: a dialog scrolls as one box; the takeaway cart scrolls under its foot, padded by the foot\'s height', () => {
    expect(LAYER).toMatch(/@media \(max-height: 640px\) \{\s*\.pu\.staff \.dlg > :is\(\.dlg__b, \.dlg__body\) \{ flex: none; overflow: visible; \}/);
    expect(LAYER).toContain('scroll-padding-bottom: calc(var(--cart-foot-h, 0px) + 8px)');
    expect(LAYER).toMatch(/\.cart__foot \{ position: sticky; bottom: 0;/);
  });
});

describe('[02b v1.0.62 DN-B83 (c), 02a v1.1.33 DN-103] 48 dp', () => {
  it('Quick add, the cart stepper and its quantity, the language choices are 48 dp targets', () => {
    expect(LAYER).toContain('.pu.staff .dn-slot__sub { min-height: 48px;');
    expect(LAYER).toContain('.pu.staff .osc--tk > .cart .ln > .step button { min-height: 48px; min-width: 48px; }');
    expect(LAYER).toContain('.pu.staff .step .step__n[role="button"] { min-width: 48px; min-height: 48px;');
    expect(LAYER).toMatch(/\.pu\.staff \.lang-pick button \{ min-height: 48px; min-width: 64px;/);
  });
});

describe('[02b v1.0.62 DN-B84, QA25T-11 / -24] a narrow header, the item cards, the takeaway cart', () => {
  it('≤ 1100 px wide: the tabs never shrink; the person name, Back\'s label, the clock and the letter mark hide; text wraps', () => {
    const narrow = /@media \(min-width: 761px\) and \(max-width: 1100px\) \{([\s\S]*?)\n\}/.exec(LAYER)?.[1] ?? '';
    expect(narrow).toContain('.pu.staff .top .tabs-top { flex: none; min-width: max-content; overflow: visible;');
    expect(narrow).toContain('.pu.staff .top .tabs-top .btn { flex: none; min-width: 48px;');
    expect(narrow).toContain('.pu.staff .top .me .me__n, .pu.staff .top .tk-back .tk-back__l, .pu.staff .top .end > .clock, .pu.staff .top .brand > .mark { display: none; }');
    expect(narrow).toMatch(/white-space: normal; overflow: visible; text-overflow: clip;/);
    expect(narrow).toContain('.pu.staff .top { height: auto; min-height: 80px;');
  });

  it('an item card is at least 240 px wide: fewer columns, never a squeezed card; a name breaks between words only (02b-TK QK-2)', () => {
    expect(LAYER).not.toMatch(/overflow-wrap:\s*anywhere|word-break:\s*break-all/);
    expect(LAYER).toContain('.pu.staff .items--h { grid-template-columns: repeat(auto-fill, minmax(max(240px, calc((100% - (var(--icols, 2) - 1) * 14px) / var(--icols, 2))), 1fr)); }');
  });
});

describe('[02a v1.1.33 DN-100 / DN-101, QA25T-6 / -1] a short landscape floor and sheet', () => {
  it('≤ 600 px tall: Needs you keeps two rows (184 px), the legend is one sideways row, the dock one row; a compact sheet foot', () => {
    expect(LAYER).toContain('.pu.staff .dn-side > .dn-ny__b { flex: 1 0 184px; }');
    expect(LAYER).toMatch(/\.pu\.staff \.dn-side > \.dn-lgd \{ flex-wrap: nowrap; overflow-x: auto;/);
    expect(LAYER).toContain('.pu.staff .dn-dock { flex-direction: row;');
    expect(LAYER).toContain('.pu.staff .tv__f .dn-slots { grid-auto-rows: minmax(72px, auto); }');
  });
});

describe('[02b v1.0.62 DN-B85 / DN-B86 / DN-B87 / DN-B88] keyboard, avatar, banner, badge', () => {
  it('the keyboard is up: the phone header, tab bar and send bar step aside', () => {
    expect(LAYER).toContain('html[data-kb="up"] .pu.staff.phone :is(.ph-top, .tabbar, .sbar) { display: none; }');
  });
  it('the phone avatar is a plain button; a shell banner wraps its parts, each ≥ 160 px', () => {
    // a real target on every phone screen: 56 px, the manager phone's floor (05 v1.0.55 R5-30) and over the waiter's 48
    expect(LAYER).toMatch(/\.pu\.staff button\.ph-me \{ border: 0; padding: 0;[^}]*width: 56px; height: 56px; \}/);
    expect(LAYER).toContain('.pu.staff .tk-banners > .tk-banner { flex-wrap: wrap;');
    expect(LAYER).toContain('.pu.staff .tk-banners > .tk-banner > :is(span, a, button) { flex: 1 1 160px; min-width: min(160px, 100%); }');
  });
  it('a line badge is as wide as its words (pulse-02 `.ol__n span` stretched it)', () => {
    expect(LAYER).toContain('.pu.staff .ol__n .bdg { display: inline-flex; width: fit-content; max-width: 100%; }');
  });
});
