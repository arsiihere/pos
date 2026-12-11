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
