import { describe, expect, it } from 'vitest';
import '../../index';
import { payloadSchema } from '../../registry';

// 02q §5.2: the three table-stream events of table QR ordering and the additive fields on existing events.
const examples: Record<string, Record<string, unknown>> = {
  TableQrCodeSet: { table_id: 'T1', code: '7K2M9QX4TB3H', by_staff_id: 'M1' },
  GuestBillAsked: { table_id: 'T1', seating_id: 'S1', visit_id: 'V1', mode_id: 'card' },
  GuestOrdersPaused: { table_id: 'T1', paused: true, by_staff_id: 'W1' },
};

describe('[02q §5.2] table QR events', () => {
  it.each(Object.keys(examples))('%s round-trips and is strict', (type) => {
    const schema = payloadSchema(type, 1);
    expect(schema.parse(examples[type])).toEqual(examples[type]);
    expect(schema.safeParse({ ...examples[type], extra: 1 }).success).toBe(false);
    for (const key of Object.keys(examples[type]!)) {
      const rest = Object.fromEntries(Object.entries(examples[type]!).filter(([k]) => k !== key));
      expect(schema.safeParse(rest).success, `${type} without ${key}`).toBe(false);
    }
  });

  it('a table code is 12 Crockford base-32 characters', () => {
    const schema = payloadSchema('TableQrCodeSet', 1);
    for (const code of ['', '7K2M9QX4TB3', '7K2M9QX4TB3HH', '7k2m9qx4tb3h', '7K2M9QX4TB3I', '7K2M9QX4TB3U'])
      expect(schema.safeParse({ ...examples.TableQrCodeSet, code }).success, code).toBe(false);
  });

  it('[H-2] TableHolderChanged takes the reason claimed from the unclaimed holder, by the claimer', () => {
    const claimed = { table_id: 'T1', seating_id: 'S1', from_staff_id: 'unclaimed', to_staff_id: 'W1', reason: 'claimed', by_staff_id: 'W1' };
    expect(payloadSchema('TableHolderChanged', 1).parse(claimed)).toEqual(claimed);
  });
});
