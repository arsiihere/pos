import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// 20 §4 "One reader": on the staff pages a menu price comes from `configForType`. A file that takes the raw snapshot and
// names a price or a cart's sum stands here with the reason, or this test is red.

const SRC = join(import.meta.dirname, '../src/features');
const code = (file: string): string => readFileSync(join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes('harness'));

/** the screens that build a cart's or a waiting round's sum from the branch's menu */
const READERS = ['staff/orders/order-screen/Held.tsx', 'staff/orders/order-screen/OrderScreen.tsx', 'staff/orders/table-view/OrdersPart.tsx', 'staff/tables/sheet/QuickAdd.tsx'];

/** their `price_minor` is what the order itself costs, as the hub said it; of the snapshot they read the payment methods */
const THE_ORDERS_OWN = ['alerts/DoorReturnCard.tsx', 'staff/orders/delivery/cash/DoorList.tsx', 'staff/orders/delivery/cash/DoorSettle.tsx'];

describe('[20 §4] one reader of the menu prices', () => {
  it('every file that reads the snapshot and a menu price goes through configForType', () => {
    const reading = files.filter((f) => /config\.snapshot\(\)/.test(code(f)) && /\bprice_minor\b|\bcartTotal\(|\bcartLineMoney\(|\bQueuedRound\b/.test(code(f)));
    expect(reading.sort()).toEqual([...THE_ORDERS_OWN, ...READERS]);
    for (const f of READERS) expect(code(f), f).toMatch(/\bconfigForType\(/);
  });

  it('nobody else lays prices on a config', () => {
    expect(files.filter((f) => /\bconfigForType\(/.test(code(f))).sort()).toEqual(READERS);
  });
});
