import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 08 v1.4.4 §8.3 S1a-1, test #41: the Inventory screen is on the Pulse staff kit only.

describe('[08e #41; S1a-1] the Inventory screen\'s kit', () => {
  it('[08e #41; S1a-1] no old-kit class or import under features/inventory', () => {
    const dir = join(__dirname, '../src/features/inventory');
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/className="[^"]*\b(pos-|dv__)|components\/bundle|from '@pos\/ui-kit/);
  });
});
