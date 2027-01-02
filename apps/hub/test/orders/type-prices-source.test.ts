import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// 20 §4 "One reader": a menu price is read from the config in three files of the hub, and all take it from
// `configForType` (21 R-6: a dish that changes its type, `change/facts.ts` hands that config to `change/price.ts`). A new file that names a price stands here with what its prices are, or this test is red.

const SRC = join(import.meta.dirname, '../../src');
/** file → what its `price_minor` is, when it is not the menu's */
const NOT_THE_MENU: Record<string, string> = {
  'alerts/queries/requests-to-answer.ts': 'of an ordered line',
  'delivery/audit-map.ts': 'of an ordered line',
  'delivery/commands/address.ts': 'the delivery charge line',
  'delivery/commands/charge.ts': 'the delivery charge line',
  'guest/cart-lines.ts': 'what buildSubmit worked out',
  'guest/service.ts': 'what buildSubmit worked out',
  'guest/submit.ts': 'what buildSubmit worked out',
  'inventory/bills.ts': "a supplier's price",
  'orders/change/carry.ts': 'the delivery charge line',
  'orders/change/dishes.ts': 'the copy on the ordered line',
  'orders/change/facts.ts': 'the copy on the ordered line beside what price.ts worked out',
  'orders/commands/return-to-kitchen.ts': 'always 0',
  'orders/commands/set-line-weight.ts': 'the copy on the ordered line',
  'orders/projection.ts': 'the copy on the ordered line',
};
const MENU_READERS = ['guest/menu.ts', 'orders/build-submit.ts', 'orders/change/price.ts'];
const TYPE_CONFIG = ['guest/menu.ts', 'orders/build-submit.ts', 'orders/change/facts.ts'];

const code = (file: string): string => readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).map((f) => relative('.', f)).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

describe('[20 §4] one reader of the menu prices', () => {
  it('no other file of the hub reads a menu price', () => {
    const naming = files.filter((f) => /\b(extra_)?price_minor\b/.test(code(f)));
    expect(naming.filter((f) => !MENU_READERS.includes(f)).sort()).toEqual(Object.keys(NOT_THE_MENU).sort());
  });

  it('the readers take it from configForType, and nobody else lays prices on a config', () => {
    expect(files.filter((f) => /\bconfigForType\(/.test(code(f))).sort()).toEqual(TYPE_CONFIG);
    expect(files.filter((f) => /\btype_prices\b/.test(code(f))).sort()).toEqual(['sync/config-client.ts']);
  });
});
