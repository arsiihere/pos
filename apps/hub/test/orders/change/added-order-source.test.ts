import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

// 21 §4: a dish's ItemAdded stands on the order it was added to (`added_order_id`), and so does the ItemReturned that names
// a new plate. Nobody may look for them on the order the dish is in now.
const SRC = join(import.meta.dirname, '../../../src');
const OLD = /stream_id\s*=\s*\w+\.order_id\s+AND\s+\w+\.event_type\s*=\s*'(ItemAdded|ItemReturned)'/g;

it('[21 §4] no query looks for a dish’s ItemAdded or ItemReturned on its present order', () => {
  expect("e.stream_id = l.order_id AND e.event_type = 'ItemAdded'".match(OLD)).toHaveLength(1);
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  expect(files.length).toBeGreaterThan(300);
  expect(files.filter((f) => readFileSync(join(SRC, f), 'utf8').match(OLD) !== null)).toEqual([]);
});
