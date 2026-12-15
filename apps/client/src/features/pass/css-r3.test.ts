// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (as css-qa26.test.ts)
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';
import { MAX_AT_ONCE, MOTION_MS } from './motion';

// ⚠️ 03b v1.0.45 KR3-1, KR3-4, KR3-8 (design `Final`, `Motion`): the round-3 Pass sizes and the motion, CSS only.

const KIT = join(__dirname, '../../../../../packages/ui-kit/components');
const CSS = readFileSync(join(KIT, 'pass-r3.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const BASE_CSS = readFileSync(join(KIT, 'kds-03-additions.css'), 'utf8');
const top = CSS.split('@media')[0]!;
const rule = (sel: string) => {
  const i = top.indexOf(`${sel} {`);
  expect(i, sel).toBeGreaterThanOrEqual(0);
  return top.slice(i, top.indexOf('}', i));
};
const ms = (s: string) => (s.endsWith('ms') ? Number(s.slice(0, -2)) : Number(s.slice(0, -1)) * 1000);

describe('[03b v1.0.45 KR3-8] motion: CSS only, no loops, reduced motion = colour only', () => {
  it('no animation repeats (no infinite, every count ≤ 3) and nothing moves a card: only the ⏱ mark shakes ±2 px', () => {
    expect(CSS).not.toMatch(/infinite/);
    for (const m of CSS.matchAll(/animation:\s*[\w-]+\s+[\d.]+m?s\s+[\w-]+\s+(\d+)/g)) expect(Number(m[1])).toBeLessThanOrEqual(3);
    const shake = CSS.match(/@keyframes pc-r3-shake \{([\s\S]*?)\}\s*\}/)![1]!;
    for (const m of shake.matchAll(/translateX\((-?\d+)px\)/g)) expect(Math.abs(Number(m[1]))).toBeLessThanOrEqual(2);
    // transform only in the shake, and the shake only on the ⏱ mark
    expect(CSS.match(/(^|[^-])transform:/g)!.length).toBe(3);
    expect(rule('.pu .pc.pc--r3[data-motion="late"] .pc__lt')).toContain('pc-r3-shake');
  });

  it('the durations are the design\'s and the rule\'s (late 1 s, ready 1.2 s, new 0.3 s); at most 3 at once', () => {
    const late = rule('.pu .pc.pc--r3[data-motion="late"] > .pc__h').match(/pc-r3-flash ([\d.]+m?s)/)![1]!;
    const ready = rule('.pu .pc.pc--r3[data-motion="ready"]').match(/pc-r3-glow ([\d.]+m?s)/)![1]!;
    const fresh = rule('.pu .pc.pc--r3[data-motion="new"]').match(/pc-r3-fade ([\d.]+m?s)/)![1]!;
    expect([ms(late), ms(ready), ms(fresh)]).toEqual([MOTION_MS.late, MOTION_MS.ready, MOTION_MS.new]);
    expect(MAX_AT_ONCE).toBe(3);
  });

  it('prefers-reduced-motion: every card motion off (the late / ready colours stay)', () => {
    const reduced = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\[data-motion\][^{]*\{\s*animation:\s*none/);
    expect(reduced).toContain('.pc__lt');
  });
});

describe('[03b v1.0.45 KR3-1, KR3-3, KR3-4] the design sizes', () => {
  it('row 48 px; pill 38 px, radius 19, 1.5 px border, Undo dashed; Reprint 48 × 48; main button 52 px green; ID 26 px', () => {
    expect(rule('.pu .pc .pl.pl--r3')).toContain('min-height: 48px');
    const pill = top.slice(top.indexOf('.pu .pc .pl.pl--r3 .btn.pl__pill,'));
    expect(pill.slice(0, pill.indexOf('}'))).toMatch(/height: 38px;[\s\S]*border-radius: 19px; border: 1\.5px solid/);
    expect(rule('.pu .pc .btn.pl__pill.btn--undo')).toContain('border-style: dashed');
    expect(rule('.pu .pc.pc--r3 .pc__rp')).toMatch(/width: 48px;[\s\S]*height: 48px/);
    expect(rule('.pu .pc.pc--r3 > .pc__f > .btn')).toContain('height: 52px');
    expect(rule('.pu .pc.pc--r3 > .pc__f > .btn.btn--main')).toContain('background: var(--r3-ok)');
    expect(rule('.pu .pc.pc--r3 .pc__n')).toContain('font-size: 26px');
    expect(rule('.pu .pc.pc--r3.pc--lateb')).toContain('inset 0 0 0 3px var(--r3-late-edge)');
    expect(rule('.pu .pc.pc--r3.pc--late')).toContain('background: var(--r3-orange-bg)');
  });

  it('[KR3-9] Urdu labels are one line at line-height 1.65; the English dish name keeps the Latin face', () => {
    expect(CSS).toMatch(/\.pu\[lang="ur"\] \.pc\.pc--r3 :is\([^)]*\.pl__t[^)]*\)[\s\S]*?line-height: 1\.65;[^}]*white-space: nowrap/);
    expect(CSS).toMatch(/\.pu\[lang="ur"\] \.pc\.pc--r3 \.pl__nm \{ font-family: var\(--font-ui/);
  });
});

describe('[03b v1.0.45 KR3-1, KR3-6, KR3-7] the row places its own parts; the bar and the strip sizes', () => {
  it('the old line grid\'s named areas never place a round-3 row\'s parts (the name was squeezed into a 20 px cell)', () => {
    expect(rule('.pu .pc .pl.pl--r3 > *')).toMatch(/grid-area:\s*auto/);
    expect(rule('.pu .pc .pl.pl--r3 > .pl__si')).toMatch(/grid-column:\s*1\b/);
    expect(rule('.pu .pc .pl.pl--r3 > .pl__t')).toMatch(/grid-column:\s*2\b/);
    expect(rule('.pu .pc .pl.pl--r3 > .pl__end')).toMatch(/grid-column:\s*3\b/);
  });
  it('the Pass top bar is 56 px; the strip 36 px', () => {
    // these rules sit after the reduced-motion block: read from the whole file (outside any @media)
    const last = (sel: string) => {
      const i = CSS.lastIndexOf(`${sel} {`);
      expect(i, sel).toBeGreaterThanOrEqual(0);
      return CSS.slice(i, CSS.indexOf('}', i));
    };
    expect(last('.pu.staff.staff--pass .top')).toMatch(/(^|[^-])height:\s*56px/);
    expect(last('.pu .pstrip.pstrip--r3')).toMatch(/min-height:\s*36px/);
  });
});

describe('[03b v1.0.45 KR3-10 – KR3-14] density: one 48 px row track, the empty status strip, one bottom row, Tidy, counts, no shadows', () => {
  const last = (sel: string) => {
    const i = CSS.lastIndexOf(`${sel} {`);
    expect(i, sel).toBeGreaterThanOrEqual(0);
    return CSS.slice(i, CSS.indexOf('}', i));
  };
  it('[KR3-10] the round-3 row drops the old line grid\'s areas and its 20 + 24 px (Urdu 26 + 28 px) tracks: one 48 px row', () => {
    const r = last('.pu .pc .pl.pl--r3,\n.pu[lang="ur"] .pc .pl.pl--r3');
    expect(r).toMatch(/grid-template-areas:\s*none/);
    expect(r).toMatch(/grid-template-rows:\s*none/);
    expect(r).toMatch(/min-height:\s*48px/);
  });
  it('[KR3-10] an empty status strip takes no room', () => {
    expect(last('.pcards--c > .pslot > .pc.pc--r3 > .pc__slot:empty')).toMatch(/display:\s*none/);
  });
  it('[KR3-11] the dock is out of the page\'s flow, in the banner band\'s end lane: one reserved bottom row', () => {
    const d = last('.pu main.pass:has(> .pstrip--r3) > .pdock');
    expect(d).toMatch(/position:\s*fixed/);
    expect(d).toMatch(/bottom:\s*var\(--pb-bottom/);
    expect(d).toMatch(/inset-inline-end:\s*var\(--pb-end/);
    expect(d).toMatch(/width:\s*var\(--pb-end-w/);
    expect(d).toMatch(/(^|[^-])height:\s*52px/);
  });
  it('[KR3-12] Tidy sits at the strip\'s inline end', () => {
    expect(last('.pu .pstrip--r3 .pst-tidy')).toMatch(/margin-inline-start:\s*auto/);
  });
  it('[KR3-13] the tab counts are plain numbers and the Pass inbox badge is neutral: no danger colour', () => {
    const n = last('.pu.staff.staff--pass .top .pfilter--bar .n');
    expect(n).toMatch(/background:\s*none/);
    expect(n).not.toMatch(/danger|red/);
    const b = last('.pu.staff.staff--pass .top .btn--icon .badge');
    expect(b).not.toMatch(/danger|red/);
  });
  it('[KR3-14, ⚠️ v1.0.46 KR3-16] no scroll shadows on a round-3 card; no inner scroll, so no fade either', () => {
    expect(last('.pcards--c > .pslot > .pc.pc--r3 > .pc__ls,\n.pcards--c > .pslot > .pc.pc--r3.pc--late > .pc__ls')).toMatch(/background:\s*none/);
    expect(CSS).not.toMatch(/\.pc--r3[^{]*\.pc__ls\s*\{[^}]*gradient/);
    expect(CSS).not.toMatch(/\.pc__ls::after/);
    const rows = last('.pu .pcards--c > .pslot > .pc > .pc__ls');
    expect(rows).toMatch(/overflow:\s*visible/);
  });
});


describe('[03b v1.0.46 KR3-16 – KR3-23] layout (c), dish late, the waiter list in the card, the band', () => {
  const last = (sel: string) => {
    const i = CSS.lastIndexOf(`${sel} {`);
    expect(i, sel).toBeGreaterThanOrEqual(0);
    return CSS.slice(i, CSS.indexOf('}', i));
  };
  it('[KR3-16] the cards sit where PassGrid puts them; a card never scrolls inside (its rows overflow visible)', () => {
    expect(last('.pu .pcards.pcards--c')).toMatch(/position:\s*relative/);
    expect(last('.pu .pcards--c > .pslot')).toMatch(/position:\s*absolute/);
    expect(last('.pu .pcards--c > .pslot > .pc')).toMatch(/overflow:\s*visible/);
    expect(last('.pu .pcards--c > .pslot > .pc > .pc__ls')).toMatch(/overflow:\s*visible/);
    expect(CSS).not.toMatch(/\.pcards--c[^{]*\{[^}]*overflow-y:\s*(auto|scroll)/);
  });
  it('[KR3-23] no scroll anchoring on the Pass: a card changing size above the view never scrolls the page', () => {
    expect(last('.pu main.pass .pscroll')).toMatch(/overflow-anchor:\s*none/);
  });
  it('[KR3-23] the status strip sits under the foot (order 1): the main button never moves when it appears', () => {
    expect(CSS).toMatch(/\.pu \.pcards--c > \.pslot > \.pc > \.pc__slot \{ order: 1; \}/);
    expect(last('.pu .pcards--c > .pslot > .pc')).toMatch(/flex-direction:\s*column/);
  });
  it('[KR3-16 (3)] a wide card: its dish columns side by side, a hairline between', () => {
    expect(last('.pu .pc.pc--r3 .pc__ls.pc__ls--cols')).toMatch(/grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(last('.pu .pc.pc--r3 .pc__ls.pc__ls--cols[data-cols="3"]')).toMatch(/grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/);
    expect(last('.pu .pc.pc--r3 .pc__dc + .pc__dc')).toMatch(/border-inline-start:\s*1px/);
  });
  it('[KR3-18] the late row is the soft orange; [KR3-20] its flash is once, colour only with reduced motion', () => {
    expect(last('.pu .pc .pl.pl--r3.pl--late')).toMatch(/background:\s*var\(--r3-orange-bg\)/);
    expect(CSS).toMatch(/\.pu \.pc \.pl\.pl--r3\.pl--flash \{ animation: pc-r3-flash 1s ease-out 1; \}/);
    expect(CSS).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.pu \.pc \.pl\.pl--r3\.pl--flash \{ animation: none; \}/);
  });
  it('[KR3-17] the waiter list: 48 px name buttons, two a row, in the foot', () => {
    expect(last('.pu .pc.pc--r3 .rcvs.rcvs--card')).toMatch(/grid-template-columns:\s*repeat\(2/);
    expect(last('.pu .pc.pc--r3 .rcvs--card .rcv')).toMatch(/min-height:\s*48px/);
  });
  it('[KR3-21] the band stays always reserved, 52 px (KQ26-2 still needs it): no rule makes it 0 px', () => {
    expect(BASE_CSS).toMatch(/\.pass > \.pbanners \{ flex: none; height: 52px; min-height: 52px;/);
    expect(CSS).not.toMatch(/\.pbanners \{[^}]*height:\s*0/);
  });
});
