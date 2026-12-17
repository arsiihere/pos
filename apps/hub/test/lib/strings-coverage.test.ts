import { SCREEN_KEYS, screenLabelKey } from '@pos/domain';
import { describe, expect, it } from 'vitest';
import { EN } from '../../src/lib/strings';

// ⚠️ 05a v1.0.14 HA-8 (QA27 #5): a hub page's t() falls back to "Something went wrong. Try again." for a missing key,
// so every screen key must have its label (the approve form showed that tile for `inventory`).
describe('[05a v1.0.14 HA-8] hub strings cover every screen key', () => {
  it('each SCREEN_KEYS key has an English label that is not the error text', () => {
    for (const key of SCREEN_KEYS) {
      const label = (EN as Record<string, string>)[screenLabelKey(key)];
      expect(label, key).toBeTruthy();
      expect(label, key).not.toBe(EN['errors.unknown']);
    }
    expect((EN as Record<string, string>)[screenLabelKey('inventory')]).toBe('Inventory');
  });
});
