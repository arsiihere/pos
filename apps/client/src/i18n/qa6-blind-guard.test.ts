import { describe, expect, it } from 'vitest';
import { en } from './en';

// ⚠️ 05 v1.0.57 P10 (R6-13, lead ruling 2026-12-02, reverses R5-22): the cashier never sees what the drawer should hold
// (blind count, B23). Guard: no cashier screen reads a drawer figure — the drop dialog has none, a drop refusal has none;
// only the manager's approval card (alerts labels, `requests-to-answer.money.drawer_minor`) shows the drawer.

const sources = import.meta.glob(['../features/**/*.{ts,tsx}', '!../features/**/*.test.{ts,tsx}', '!../features/**/testing/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('[05 v1.0.57 P10 R6-13] blind count guard: no drawer figure on a cashier screen', () => {
  it('no source reads `drop_available_minor`, and the drop dialog has no drawer line', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(Object.entries(sources).filter(([, text]) => text.includes('drop_available_minor')).map(([p]) => p)).toEqual([]);
    const petty = Object.entries(sources).find(([p]) => p.endsWith('/desk/flows/Petty.tsx'))![1];
    expect(petty).not.toMatch(/data-drop-drawer|billing\.drop\.drawer|dropChips\(/);
    expect(Object.keys(en)).not.toContain('billing.drop.drawer');
  });

  it('the drop refusal names no amount', () => {
    expect(en['errors.DROP_OVER_DRAWER']).toBe('More than this drawer can drop — ask a manager.');
    expect(en['errors.DROP_OVER_DRAWER']).not.toMatch(/\{|\d/);
  });
});
