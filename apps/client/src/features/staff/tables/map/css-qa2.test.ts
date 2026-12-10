// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa3.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02a v1.1.17 DN-43 (QA2 D2-21, D2-27): no clipped table names, numbers or Urdu labels on the dine floor.

const DIR = join(__dirname, '../../../../../../../packages/ui-kit/components');
const css = readFileSync(join(DIR, 'pulse-dine.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const SRC = readFileSync(join(__dirname, 'DineFloor.tsx'), 'utf8');
/** every declaration block of a selector written exactly so (a selector list counts too) */
const blocks = (sel: string): string[] => {
  const out: string[] = [];
  for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (m[1]!.split(',').some((s) => s.trim() === sel)) out.push(m[2]!);
  return out;
};

describe('[02a v1.1.17 DN-43] nothing on the dine floor is clipped', () => {
  it('[02a v1.1.17 DN-43] a tile name wraps to two lines ("Family 1", never "Fam…")', () => {
    const code = blocks('.dn-t__code').join(';');
    expect(code).not.toMatch(/white-space: nowrap/);
    expect(code).not.toMatch(/text-overflow: ellipsis/);
    expect(code).toMatch(/-webkit-line-clamp: 2/);
  });

  it('[02a QA19-26] a tile name breaks between words only ("Family / 1", never "Famil / y 1")', () => {
    const code = blocks('.dn-t__code').join(';');
    expect(code).not.toMatch(/overflow-wrap: anywhere/);
    expect(code).not.toMatch(/word-break: break-all/);
    expect(code).toMatch(/overflow-wrap: normal/);
  });

  it('[02a v1.1.17 DN-43] the tile number and its label wrap ("No order 15 min", never "15 mi")', () => {
    const n = blocks('.dn-t__n').join(';');
    expect(n).not.toMatch(/white-space: nowrap/);
    expect(n).toMatch(/white-space: normal/);
  });

  it('[02a v1.1.17 DN-43] the Seat a table button no longer shares .dn-seat with the Seat sheet (it keeps its own height)', () => {
    expect(SRC).not.toMatch(/className="[^"]*\bdn-seat\b[^"]*"/);
    expect(SRC).toMatch(/className="[^"]*\bdn-seatbtn\b[^"]*"/);
    expect(blocks('.dn-pbar .dn-seatbtn').join(';')).toMatch(/flex: 1/);
    expect(blocks('.dn-pbar .dn-seat')).toEqual([]);
  });

  it('[02a v1.1.17 DN-43] in Urdu the header alert line wraps (floor bar and the dine order bar)', () => {
    const floor = blocks('.pu.staff[dir="rtl"]:has(main.dn-floor--p) .top:not(:has(.tabs-top)) .tk-ctx > div > :not(b):not(small)').join(';');
    expect(floor).toMatch(/white-space: normal/);
    const order = blocks('.pu.staff[dir="rtl"] .top:has(.tk-ctx__code) .tk-ctx > div > .bind').join(';');
    expect(order).toMatch(/white-space: normal/);
  });
});

// ⚠️ 02a v1.1.17 DN-40 / DN-43 (QA2 D2-29; QA7-15 R7-15 guard): the four slots keep their places whatever their sub-line
// says (offline "Needs the hub", More's three words) — equal columns that never grow to their content, the sub-line wraps
describe('[02a v1.1.17 DN-40, DN-43] the four slots never move', () => {
  it('[02a v1.1.17 DN-40] the slot columns are minmax(0, 1fr) (a plain 1fr grows to a long sub-line) and the sub-line wraps', () => {
    expect(blocks('.dn-slots').join(';')).toMatch(/grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
    expect(blocks('.dn-slot').join(';')).toMatch(/min-width: 0/);
    expect(blocks('.dn-slot small').join(';')).toMatch(/overflow-wrap: anywhere/);
    // the sheet foot is a centred column (pulse-02 align-items: center): the row stretches, never shrinks to its text
    expect(blocks('.tv__f .dn-slots').join(';')).toMatch(/align-self: stretch/);
  });
});
