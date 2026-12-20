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
