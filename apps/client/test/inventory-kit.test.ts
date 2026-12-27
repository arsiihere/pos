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

// 08 v1.4.5 §8.4 S1b-4, test #50, picture docs/design/08e/phase-2/11 (QA P2-05): in the roles editor the words of a right the
// screen gives keep the row's own three columns, so they end where the switches above them end, in the names' size and colour.
it('[08 #50; S1b-4] "Given by the Inventory screen" ends where the switches end, in the names\' size and colour', () => {
  const css = readFileSync(join(__dirname, '../../../packages/ui-kit/components/bundle.css'), 'utf8').split('\n');
  const rule = (sel: string) => css.find((l) => l.startsWith(`${sel} {`)) ?? '';
  expect(rule('.pos-grant')).toContain('grid-template-columns: minmax(0, 1fr) 452px minmax(0, 1fr);');
  expect(rule('.pos-grant--given')).toBe('');
  expect(rule('.pos-grant__label')).toContain('17px/22px');
  expect(rule('.pos-grant__by')).toContain('font: 400 17px/22px var(--font-sans); color: var(--ink); text-align: end;');
});

// Picture 11 on the phone (QA P2-16): the name on its own line, the words under it, at the row's end.
it('[08 #50; S1b-4] on the phone "Given by the Inventory screen" stands under the name, in the same size', () => {
  const css = readFileSync(join(__dirname, '../../../packages/ui-kit/components/bundle.css'), 'utf8');
  expect(css).toMatch(/^\.pos-grant--stack \{ grid-template-columns: minmax\(0, 1fr\); \}$/m);
  expect(css).not.toMatch(/\.pos-grant--given\.pos-grant--stack|\.pos-grant--stack \.pos-grant__by/);
});

// 08 v1.4.5 §8.4 S1b-8, test #47, pictures 6 and 7 on the phone (QA P2-09): "2:10 PM" is never cut over two lines.
it('[08 #47; S1b-8] the time of a card stays on one line', () => {
  const css = readFileSync(join(__dirname, '../../../packages/ui-kit/components/staff-08-inventory.css'), 'utf8');
  expect(css).toMatch(/^\.inv-un__at \{ white-space: nowrap; \}$/m);
  expect(css, 'E3-16 (QA P3-02): a price goes to the next line whole').toMatch(/^\.inv-price \{ white-space: nowrap; \}$/m);
});

// Picture 8d in Urdu (QA P2-14): an Urdu line hangs 4 px under its box; without room for it two lines got a scroll bar.
it('[08 #47; S1b-8a] the look list has room under its last Urdu line', () => {
  const css = readFileSync(join(__dirname, '../../../packages/ui-kit/components/staff-08-inventory.css'), 'utf8');
  expect(css).toMatch(/^\.inv-un__l \{ [^}]*padding-bottom: 6px;/m);
});
