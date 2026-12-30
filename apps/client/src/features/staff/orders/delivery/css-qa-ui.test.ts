// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as send/css-qa18.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// 12 v1.6 §8 (owner QA 2026-12-20, kiosk 1920 × 1080, bugs 15, 18, 21, 22 and the strip): the delivery kit's layout
// rules — cards keep their size and the column scrolls, the find result is compact, a warning reads as a warning, a
// disabled button looks disabled, every text box has a visible border at rest, the drawer's toast shows above it.
const KIT = join(__dirname, '../../../../../../../packages/ui-kit/components');
const css = readFileSync(join(KIT, 'staff-12-delivery.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (sel: RegExp) => [...css.matchAll(new RegExp(`(?:^|\\})\\s*${sel.source}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]!).join(';');

describe('[12 v1.6 §8, QA bug 15] board columns', () => {
  it('a kitchen card never shrinks in its column (the column scrolls)', () => {
    expect(rule(/\.dl-kit \.dl-scroll>\*/)).toMatch(/flex:none/);
  });
  it('the find result is compact: no flex grow, a max height, it scrolls', () => {
    const r = rule(/\.dl \.dl-found/);
    expect(r).toMatch(/flex:none/);
    expect(r).toMatch(/max-height:/);
    expect(r).toMatch(/overflow-y:auto/);
  });
});

// ⚠️ 12 v1.6 (QA R3-26 attempt 2, owner D-24): Needs a look is a capped, scrolling flex column; its cards shrank to
// ~55 px with ~130 px of content, so each card covered the next one's Dispatch / Cancel.
describe('[12 v1.6 D-24, QA R3-26] Needs a look', () => {
  it('a Needs a look card never shrinks in its group (the group scrolls)', () => {
    expect(rule(/\.dl-look>\*/)).toMatch(/flex:none/);
    expect(rule(/\.dl-look/)).toMatch(/overflow-y:auto/);
  });
});

// ⚠️ 12 v1.6 (QA R3-26 minor, owner D-28): a carried tag's "Carried · 21 Dec" sits small on its own line under "D2"
describe('[12 v1.6 D-28, QA R3-26 minor] the carry line', () => {
  it('is a small block line, not the big number font', () => {
    const r = rule(/\.tok-carry/);
    expect(r).toMatch(/display:block/);
    expect(r).toMatch(/font-size:1[2-4]px/);
  });
  // ⚠️ 12 v1.6 (QA R3-26 re-check, kiosk 1568 × 711, owner 2026-12-22 01:03): `.dl-k small` (0,1,1: display:flex,
  // white-space:nowrap, 14px) beat `.tok-carry` (0,1,0) — the line ran out of the 62 px number column over the card's
  // text; a bag's / the drawer head's big `.tok` font reached the line. One rule for every card kind and the drawer head,
  // above every `.dl-k small` / `.tok` / `.tk-tv__tok` rule: small, wraps inside its column, never clips.
  it('one rule beats every card and drawer-head font: a 13 px block that wraps inside its column', () => {
    const r = rule(/:is\(\.tok,\.tk-tv__tok\) \.tok-carry\.tok-carry/);
    expect(r).toMatch(/display:block/);
    expect(r).toMatch(/font:700 13px\/1\.2 /);
    expect(r).toMatch(/white-space:normal/);
    expect(r).toMatch(/max-width:100%/);
    expect(r).toMatch(/overflow-wrap:anywhere/);
  });
  it('the base line never keeps nowrap (it wraps inside the number column)', () => {
    expect(rule(/\.tok-carry/)).not.toMatch(/nowrap/);
  });
  it('a narrow kiosk ready column (1568 px kiosk: 308 px) stacks its groups — never three 82 px columns under 178 px bags', () => {
    expect(rule(/\.dl--k \.dl-rdy>\.dl-scroll/)).toMatch(/container-type:inline-size/);
    expect(css).toMatch(/@container \(max-width:560px\)\{\.dl--k \.dl-gs\{grid-template-columns:minmax\(0,1fr\)\}\.dl--k \.dl-gs>\.dl-g\{grid-column:1\/-1\}/);
  });
});

describe('[12 v1.6 §8, QA bug 21] card text and the no-rider banner', () => {
  it('the address wraps to two lines instead of cutting mid-word', () => {
    const r = rule(/\.dl-who \.dl-addr/);
    expect(r).toMatch(/white-space:normal/);
    expect(r).toMatch(/-webkit-line-clamp:2/);
  });
  it('a late kitchen card is marked', () => {
    expect(rule(/\.dl-k--late/)).toMatch(/border-color:var\(--danger/);
  });
  it('"No rider is in yet" is a warning, not a success', () => {
    const r = rule(/\.dl-idle--warn/);
    expect(r).toMatch(/background:var\(--warn-tint\)/);
    expect(r).toMatch(/color:var\(--warn\)/);
  });
  it('a paused area is shown on the board', () => {
    expect(rule(/\.dl-paused/)).toMatch(/background:var\(--warn-tint\)/);
  });
});

describe('[12 v1.6 §8 Takeaway strip] Send bags with nothing ready', () => {
  it('a disabled delivery button looks disabled', () => {
    const r = rule(/:is\(\.dl,\.dl-strip,\.tk-drawer\[data-delivery\],\.dd-sheet\) \.tk-btn\[disabled\]/);
    expect(r).toMatch(/opacity:\.45/);
    expect(r).toMatch(/box-shadow:none/);
  });
});

describe('[12 v1.6 §8, QA bugs 18, 22] drawer and its sheets', () => {
  it('every text box in a delivery sheet has a visible border at rest', () => {
    const r = rule(/\.dd-sheet :is\(input:not\(\[type\]\),input\[type=text\],input\[type=search\],textarea,select\)/);
    expect(r).toMatch(/border:1\.5px solid var\(--line-strong\)/);
  });
  it('the picked charge preset is marked', () => {
    expect(rule(/\.dd-sheet \.tk-chip\[aria-pressed=true\]/)).toMatch(/box-shadow:inset 0 0 0 2px var\(--accent\)/);
  });
  it('the drawer\'s buttons wrap their text instead of spilling out', () => {
    const r = rule(/\.tk-drawer\[data-delivery\] \.tk-drawer__f \.tk-btn/);
    expect(r).toMatch(/white-space:normal/);
    expect(r).toMatch(/height:auto/);
  });
  it('address, landmark and phone are lines of their own', () => {
    expect(rule(/\[data-dd-contact\]>\*/)).toMatch(/display:block/);
  });
  it('a toast shows above the open delivery drawer', () => {
    expect(rule(/\.pu:has\(\.tk-drawer\[data-delivery\]\) \.toast/)).toMatch(/z-index:35/);
  });
});

// 12 delivery QA ui (owner QA round 2, bugs 28, 35, 38, 39, 41, 42)
describe('[12 v1.6 §8, QA round 2] board cards, sheets, Urdu', () => {
  it('bug 28: on a card the customer block shrinks (no form-panel padding) and the card clips; the area header wraps', () => {
    const who = rule(/:is\(\.dl-bag,\.dl-k,\.dl-found\) \.dl-who/);
    expect(who).toMatch(/flex:1 1 100%/);
    expect(who).toMatch(/padding:0/);
    expect(rule(/\.dl-bag/)).toMatch(/overflow:hidden/);
    expect(rule(/\.dl-g__h/)).toMatch(/flex-wrap:wrap/);
  });
  it('bug 28: on the board the alert banners sit below its header row', () => {
    expect(rule(/\.pu\.staff:has\(\.dl-tools\) \.abns/)).toMatch(/top:168px/);
  });
  it('bug 38: a pickable bag has its own Open button, one tap target', () => {
    const r = rule(/\.dl-bag__open/);
    expect(r).toMatch(/position:absolute/);
    expect(r).toMatch(/width:44px/);
  });
  it('bug 39: the Send bags sheet is wide, bags fill by width, stacked on a narrow screen', () => {
    expect(rule(/\.dl-strip-sheet/)).toMatch(/width:min\(1240px/);
    expect(rule(/\.dl-strip-sheet \.dl-bags/)).toMatch(/auto-fill/);
    expect(css).toMatch(/@media \(max-width:1100px\)\{\.dl-strip-sheet \.dl-board\{grid-template-columns:minmax\(0,1fr\)\}\}/);
  });
  it('bug 41: a delivered stop reads as done', () => {
    expect(rule(/\.dl-stop--axis\.dl-stop--done/)).toMatch(/background:var\(--ok-tint\)/);
  });
  it('bug 42: Urdu lines in rider lanes and drawer buttons get the Urdu line height', () => {
    expect(rule(/\[dir=rtl\] \.dl-lane__w :is\(b,small\)/)).toMatch(/line-height:1\.65/);
    expect(rule(/\[dir=rtl\] \.tk-drawer\[data-delivery\] \.tk-drawer__f \.tk-btn/)).toMatch(/line-height:1\.6/);
  });
});

describe('[12 v1.6 (QA) R3-09 (1)] a picked reason chip looks picked', () => {
  it('the rider-short reason chip in its picked state has the accent ring and tint', () => {
    const r = rule(/\.bchip\[aria-pressed=true\]/);
    expect(r).toMatch(/box-shadow:inset 0 0 0 2px var\(--accent\)/);
    expect(r).toMatch(/background:var\(--accent-tint\)/);
  });
});

// ⚠️ 12 v1.6 (QA R3-11 (2), round-2 #42): in Urdu (Nastaliq) the person menu's two-line items and the drawer's two-line
// buttons ("ڈیلیوری چارج / صرف منیجر") overlapped — each line gets Nastaliq room
describe('[12 v1.6 (QA) R3-11 (2)] Urdu two-line items have room', () => {
  it('the person menu item and its sub line, and the drawer button lines, get a Nastaliq line height', () => {
    expect(rule(/\.pu\[lang="ur"\] \.tk-pop \.tk-mi>span/)).toMatch(/line-height:1\.8/);
    expect(rule(/\.pu\[lang="ur"\] \.tk-pop \.tk-mi small/)).toMatch(/line-height:1\.8/);
    expect(rule(/\.pu\[lang="ur"\] \.tk-drawer \.tk-btn\[data-dd\]/)).toMatch(/height:auto/);
    expect(rule(/\.pu\[lang="ur"\] \.tk-drawer \.tk-btn\[data-dd\] \.col/)).toMatch(/line-height:1\.8/);
  });
});

describe('[12 v1.6 (QA) R3-14 (1)] the open-delivery banners never push the cart lines out', () => {
  it('their box has a capped height and scrolls', () => {
    const r = rule(/\.dl-open-list/);
    expect(r).toMatch(/max-height:140px/);
    expect(r).toMatch(/overflow-y:auto/);
  });
});

// ⚠️ 12r QA R-21, R-26 (14), (16)
describe('[12r R-21, R-26] whole numbers on the board and in the load window', () => {
  it('the load window’s row columns do not catch the bags’ own grid: D100 is whole', () => {
    for (const sel of css.match(/[^{}]*\.dl-load>div[^{}]*\{/g)!.join().split(',').filter((x) => /\.dl-load>div(?!>)/.test(x))) expect(sel).toContain(':not(.dl-bags)');
  });
  it('the (i) button has its own room under the phone number', () => {
    expect(rule(/\.dl-bagw \.dl-bag__f/)).toMatch(/min-height:44px/);
  });
  it('many stops wrap in the lane', () => {
    expect(rule(/\.dl-toks/)).toMatch(/flex-wrap:wrap/);
  });
});
