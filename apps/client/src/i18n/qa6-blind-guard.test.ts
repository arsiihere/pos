import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from './en';

// ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling 2026-12-02, reverses R5-22): the cashier never sees what the drawer should hold
// (blind count, B23). Guard: no cashier screen reads a drawer figure — the drop dialog has none, a drop refusal has none;
// only the manager's approval card (alerts labels, `requests-to-answer.money.drawer_minor`) shows the drawer.

const ROOT = join(__dirname, '..', 'features');
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.|testing\//.test(p) ? [p] : [];
  });
}

describe('[05 v1.0.57 P10 R6-13] blind count guard: no drawer figure on a cashier screen', () => {
  it('no source reads `drop_available_minor`, and the drop dialog has no drawer line', () => {
    const hits = files(ROOT).filter((p) => readFileSync(p, 'utf8').includes('drop_available_minor')).map((p) => relative(ROOT, p));
    expect(hits).toEqual([]);
    const petty = readFileSync(join(ROOT, 'desk', 'flows', 'Petty.tsx'), 'utf8');
    expect(petty).not.toMatch(/data-drop-drawer|billing\.drop\.drawer|dropChips\(/);
    expect(Object.keys(en)).not.toContain('billing.drop.drawer');
  });

  it('the drop refusal names no amount', () => {
    expect(en['errors.DROP_OVER_DRAWER']).toBe('More than this drawer can drop — ask a manager.');
    expect(en['errors.DROP_OVER_DRAWER']).not.toMatch(/\{|\d/);
  });
});
