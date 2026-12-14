// S35 f keeps node:* out of the browser code; this test reads the ui-kit CSS source from disk (vitest serves a
// `.css?raw` import empty), as css-qa3.test.ts does
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { describe, expect, it } from 'vitest';

// ⚠️ 02b v1.0.45 DN-B48 (QA2 D2-20): the cart line's chip row (×2 ×4 ×6 ×8 · After karahi) wraps — never clipped.

const DIR = join(__dirname, '../../../../../../../packages/ui-kit/components');
const css = readFileSync(join(DIR, 'staff-02b-tk.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('[02b v1.0.45 DN-B48] the cart chip row', () => {
  it('[02b v1.0.45 DN-B48] .tk-qchips wraps (the "After karahi" chip is never clipped)', () => {
    expect(css).toMatch(/\.tk-qchips \{[^}]*flex-wrap: wrap/);
  });
});

// ⚠️ 02b v1.0.62 DN-B86 (QA25T-18): the empty cart's icon ring was clipped in a short portrait cart
describe('[02b v1.0.62 DN-B86, QA25T-18] the empty cart ring is never clipped', () => {
  const staff = readFileSync(join(DIR, 'pulse-staff.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('the ring never shrinks; the empty block centres safely (starts at the top when it does not fit)', () => {
    expect(staff).toMatch(/\.empty \.ring \{ flex-shrink: 0; \}/);
    expect(staff).toMatch(/\.lines > \.empty \{[^}]*justify-content: safe center/);
  });
});
