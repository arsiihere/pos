// The owner view's CSS layer must restyle with the brand: no raw colour may live in it.
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// Owner rule, 2026-12-12 (07 v0.9.2 §8, design sign-off, batch 6): every --ov-* token is defined from a Pulse
// theme token in packages/ui-kit/tokens.css (var(--…)). The layer holds no raw colour, so another restaurant's
// --brand-* values, or data-theme="dark", restyle the owner view with no layout or token edit. The C frames'
// inline hex values (docs/design/handoff/07-owner-view/design-c/) are drawing values only.
// Font rule, same owner, same day: no new font. The layer names no font family; its fonts come from tokens.css
// (var(--font-sans), var(--font-display), var(--font-urdu)). The C frames' Plus Jakarta Sans is a drawing value only.

const KIT = join(__dirname, '../../../../../packages/ui-kit');
const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(readFileSync(join(KIT, 'components/pulse-07-owner.css'), 'utf8'));
const tokensCss = strip(readFileSync(join(KIT, 'tokens.css'), 'utf8'));
const pulseTokens = new Set([...tokensCss.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]));

// A raw colour: a hex value, a colour function, or a named colour. `color-mix(in oklab, …)` names a space, not a
// colour, so the functions match only with their own "(".
const NAMED = 'white|black|red|green|blue|yellow|orange|purple|pink|gray|grey|brown|maroon|navy|teal|olive|silver|gold|cream|beige';
const RAW = new RegExp(
  `#[0-9a-f]{3,8}\\b|\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\\(|(?<![-\\w])(?:${NAMED})(?![-\\w])`,
  'gi',
);
const rawColours = (s: string): string[] => [...s.matchAll(RAW)].map((m) => m[0]);

const ovDecls = [...css.matchAll(/(--ov-[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => ({ name: m[1], value: m[2].trim() }));
const ovNames = new Set(ovDecls.map((d) => d.name));

describe('[07 v0.9.2 §8, design sign-off] pulse-07-owner.css takes every colour from the theme', () => {
  it('the raw-colour check itself catches hex, colour functions and named colours, and lets var() and color-mix spaces through', () => {
    expect(rawColours('a { color: #F4A321; background: #fff; }')).toEqual(['#F4A321', '#fff']);
    expect(rawColours('a { box-shadow: 0 1px 2px rgb(0 0 0 / 0.1); color: oklch(0.6 0.1 40); }')).toEqual(['rgb(', 'oklch(']);
    expect(rawColours('a { color: white; border-color: black; }')).toEqual(['white', 'black']);
    expect(rawColours('a { color: var(--ink); background: color-mix(in oklab, var(--chrome) 20%, transparent); }')).toEqual([]);
    expect(rawColours('a { color: var(--ink-muted); grid-area: header-red-zone; }')).toEqual([]);
  });

  it('holds no raw colour anywhere (hex, rgb()/hsl()/oklch()…, or a named colour)', () => {
    expect(rawColours(css)).toEqual([]);
  });

  it('defines the --ov-* tokens', () => {
    expect(ovDecls.length).toBeGreaterThan(0);
  });

  it('defines every --ov-* token from a Pulse theme token (var(--…) from tokens.css, or another --ov-* token)', () => {
    for (const { name, value } of ovDecls) {
      const refs = [...value.matchAll(/var\(\s*(--[a-z0-9-]+)/g)].map((m) => m[1]);
      expect(refs, `${name} uses no var()`).not.toHaveLength(0);
      for (const ref of refs) {
        expect(pulseTokens.has(ref) || ovNames.has(ref), `${name} uses ${ref}, which tokens.css doesn't define`).toBe(true);
      }
    }
  });
});

// A font family named directly: a quoted name, or a generic family keyword. Families come only through var(--font-*).
const FAMILY = /["']|(?<![-\w])(?:sans-serif|serif|monospace|cursive|fantasy|system-ui|ui-sans-serif|ui-serif|ui-monospace|emoji|math|fangsong)(?![-\w])/gi;
// Only font values are read: `font`, `font-family` and the --ov-font* tokens (selectors such as [data-theme="dark"]
// carry quotes too).
const fontValues = (s: string): string =>
  [...s.matchAll(/(?:^|[;{\s])(?:font|font-family|--ov-font[a-z-]*)\s*:\s*([^;}]+)/g)].map((m) => m[1]).join(';');
const fontFamilies = (s: string): string[] => [...fontValues(s).matchAll(FAMILY)].map((m) => m[0]);

describe('[07 v0.9.2 §8, design sign-off] pulse-07-owner.css takes every font from the theme', () => {
  it('the font check itself catches quoted names and generic families, and lets var(--font-*) through', () => {
    expect(fontFamilies('a { font-family: "Plus Jakarta Sans", sans-serif; }')).toEqual(['"', '"', 'sans-serif']);
    expect(fontFamilies('a { font: 800 44px/1 system-ui; }')).toEqual(['system-ui']);
    expect(fontFamilies('a { font: 800 44px/1 var(--ov-font-display); font-family: var(--font-urdu); }')).toEqual([]);
    expect(fontFamilies('[data-theme="dark"] { --ov-font: var(--font-sans); }')).toEqual([]);
    expect(fontFamilies('a { --ov-font: "Plus Jakarta Sans"; }')).toEqual(['"', '"']);
  });

  it('names no font family directly (no quoted name, no generic family)', () => {
    expect(fontFamilies(css)).toEqual([]);
  });

  it('every font-family is a var(--font-*) or var(--ov-font*) only', () => {
    for (const m of css.matchAll(/font-family\s*:\s*([^;}]+)/g)) {
      expect(m[1].trim(), m[0]).toMatch(/^var\(--(?:ov-)?font[a-z-]*\)$/);
    }
  });

  it('defines --ov-font, --ov-font-display and --ov-font-urdu from tokens.css\'s --font-sans, --font-display and --font-urdu', () => {
    const v = (n: string): string | undefined => ovDecls.find((d) => d.name === n)?.value;
    expect(v('--ov-font')).toBe('var(--font-sans)');
    expect(v('--ov-font-display')).toBe('var(--font-display)');
    expect(v('--ov-font-urdu')).toBe('var(--font-urdu)');
  });
});

// 07 §8 UX rules (lane D brief): anything the owner must read is at least 14px. Every font size the layer sets, in
// `font-size` or the `font` shorthand, is 14px or more (unitless line heights and var() sizes are not sizes).
const fontSizes = (s: string): number[] => {
  const out: number[] = [];
  for (const m of s.matchAll(/(?:^|[;{\s])font-size\s*:\s*(\d+(?:\.\d+)?)px/g)) out.push(Number(m[1]));
  for (const m of s.matchAll(/(?:^|[;{\s])font\s*:\s*(?:[a-z0-9-]+\s+)*?(\d+(?:\.\d+)?)px/g)) out.push(Number(m[1]));
  return out;
};

describe('[07 §8] pulse-07-owner.css sets no text under 14px', () => {
  it('the size check reads font-size and the font shorthand', () => {
    expect(fontSizes('a { font-size: 13px; } b { font: 800 44px/1 var(--ov-font); } c { font: 600 12px/16px var(--ov-font); }')).toEqual([13, 44, 12]);
  });

  it('every font size is at least 14px', () => {
    const sizes = fontSizes(css);
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter((n) => n < 14)).toEqual([]);
  });
});

describe('[Q07 MINOR 14 px] nothing the owner reads is under 14 px', () => {
  const sizes = [...css.matchAll(/font(?:-size)?\s*:[^;]*?(\d+(?:\.\d+)?)px/g)].map((m) => Number(m[1]));
  it('every px font size in the layer is ≥ 14', () => {
    expect(sizes.length).toBeGreaterThan(20);
    expect(sizes.filter((s) => s < 14)).toEqual([]);
  });
  it('<small> (item rows, card asides) is set to 14 px, never the browser\'s "smaller"', () => {
    expect(css).toMatch(/\.ov-root small\s*\{[^}]*font-size:\s*14px/);
  });
});

describe('[Q07 MINOR badge spacing] a badge never touches its icon or the name beside it', () => {
  const rule = (sel: string) => new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[2] ?? '';
  it('.ov-tag spaces its icon from its text', () => {
    expect(rule('.ov-tag')).toMatch(/gap:\s*var\(--space-1\)/);
  });
  it('a shift row\'s name and its chip sit apart (.ov-shift__h is a spaced flex row)', () => {
    expect(rule('.ov-shift__h')).toMatch(/display:\s*flex/);
    expect(rule('.ov-shift__h')).toMatch(/gap:\s*var\(--space-2\)/);
  });
});

describe('[Q07-13] a kind with nothing: its label gets the row, never the 40 px tile column', () => {
  it('.ov-kind.is-zero is a two-column row (label | "None")', () => {
    const zero = /\.ov-kind\.is-zero\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(zero).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\) auto/);
  });
});

describe('[Q07-39] .ov-wrap lets a long name break', () => {
  it('white-space normal, overflow-wrap anywhere', () => {
    const rule = /\.ov-ltr\.ov-wrap\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/white-space:\s*normal/);
    expect(rule).toMatch(/overflow-wrap:\s*anywhere/);
  });
});

describe('[Q07-30, Q07-38] the owner sidebar: no overlap in Urdu, nothing under 14 px', () => {
  const rule = (sel: string) => new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)?.[2] ?? '';
  it('the brand sub-line, group heads, counts and the name are 14 px', () => {
    const sel = rule('.ov-shell :is(.pos-sidenav__brand span, .pos-sidenav__group, .pos-sidenav__item small, .pos-sidenav__who, .pos-sidenav__who span)');
    expect(sel).toMatch(/font-size:\s*14px/);
  });
  it('the name line (.caption, which the kit pins at 12px !important) is 14 px', () => {
    expect(rule('.ov-shell .pos-sidenav .caption')).toMatch(/font-size:\s*14px\s*!important/);
  });
  it('in Urdu the title and the sub-line get room for Nastaliq (taller lines, a real gap)', () => {
    expect(rule('[lang="ur"] .ov-shell .pos-sidenav__brand > div')).toMatch(/gap:\s*var\(--space-2\)/);
    expect(rule('[lang="ur"] .ov-shell .pos-sidenav__brand :is(strong, span)')).toMatch(/line-height:\s*2\.4/);
  });
});

describe('[Q07-37, v0.9.6 §20] the range chips wrap at 391 px; "Pick dates" is never off-screen', () => {
  it('.ov-range wraps instead of scrolling sideways', () => {
    const rule = /\.ov-range\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/flex-wrap:\s*wrap/);
    expect(rule).not.toMatch(/overflow-x:\s*auto/);
  });
});
