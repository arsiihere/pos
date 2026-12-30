import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 08e, owner 2026-12-30: one unit word on every page, through src/i18n/units.ts
describe('unit words', () => {
  it('no screen shows formatQuantity\'s English unit: it is only parsed or stripped', () => {
    const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(d, f.name)) : /\.tsx?$/.test(f.name) && !/\.test\./.test(f.name) ? [join(d, f.name)] : []));
    const root = join(import.meta.dirname, '../src');
    const bad = files(root).flatMap((f) =>
      readFileSync(f, 'utf8').split('\n').filter((l) => /formatQuantity\(/.test(l) && !/^\s*(\/\/|\*)/.test(l) && !f.endsWith('i18n/units.ts') && !/replace\(\/ \(kg\|L\)|split\(' '\)\[0\]/.test(l)).map((l) => `${f.slice(root.length)}: ${l.trim()}`),
    );
    expect(bad).toEqual([]);
  });
});
