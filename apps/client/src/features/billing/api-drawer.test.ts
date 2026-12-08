import { describe, expect, it, vi } from 'vitest';
import { billingApi } from './api';

// ⚠️ 05 v1.0.41 DB-22 (lane C): the contract layer for the drawer rows — DB-9 the drop, DB-10 the count by notes,
// DB-18 advances-today. The payloads reach the hub as given; reads go to their query paths.
const NOTES = { n5000: 1, n1000: 2, n500: 1, n100: 3, n50: 0, n20: 1, n10: 2, coins_minor: 700 };

function harness() {
  const command = vi.fn(async () => ({ ok: true as const, data: {} }));
  const query = vi.fn(async () => ({ ok: true as const, data: {} }));
  const api = billingApi({ query, page: vi.fn(), command } as never, () => 'CMD1');
  return { api, command, query };
}

describe('[05 v1.0.41 DB-22] billing api — drawer (lane C)', () => {
  it('[DB-9] RecordPettyCash kind drop with bag_no and note; no category', async () => {
    const { api, command } = harness();
    await api.recordPettyCash({ kind: 'drop', amount_minor: 5_000_000, bag_no: 'B-07', note: 'evening' });
    expect(command.mock.calls).toEqual([['RecordPettyCash', { kind: 'drop', amount_minor: 5_000_000, bag_no: 'B-07', note: 'evening' }, { commandId: 'CMD1' }]]);
  });

  it('[DB-10] CountShift / HandoverCount with notes and no counted_minor', async () => {
    const { api, command } = harness();
    await api.countShift({ shift_id: 'SH1', notes: NOTES });
    await api.handoverCount({ shift_id: 'SH1', notes: NOTES, to_staff_id: 'S2' });
    expect(command.mock.calls).toEqual([
      ['CountShift', { shift_id: 'SH1', notes: NOTES }, { commandId: 'CMD1' }],
      ['HandoverCount', { shift_id: 'SH1', notes: NOTES, to_staff_id: 'S2' }, { commandId: 'CMD1' }],
    ]);
  });

  it('[DB-18] advances-today reads /queries/advances-today with the staff id encoded', async () => {
    const { api, query } = harness();
    await api.advancesToday('S 1');
    expect(query.mock.calls).toEqual([['/queries/advances-today?staff_id=S%201']]);
  });
});

describe('[05 v1.0.41 DB-22] drawer texts (lane C)', () => {
  it('[DB-10] the count-by-notes mismatch reads its own text; any other VALIDATION_FAILED the generic one', async () => {
    const { billingErrorKey } = await import('./errors');
    expect(billingErrorKey('VALIDATION_FAILED', { field: 'counted_minor' })).toBe('errors.VALIDATION_FAILED.counted_minor');
    expect(billingErrorKey('VALIDATION_FAILED', { field: 'other' })).toBe('errors.VALIDATION_FAILED');
  });

  it('every lane C key has English, an Urdu draft, the same placeholders, and a row in docs/plans/05-urdu-todo.md', async () => {
    const { BILLING_KEYS_05_41_C } = await import('./errors');
    const { en } = await import('../../i18n/en');
    const { ur } = await import('../../i18n/ur');
    const todo = (await import('../../../../../docs/plans/05-urdu-todo.md?raw')).default;
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of BILLING_KEYS_05_41_C) {
      expect(en[key], key).toBeTruthy();
      expect(ur[key], key).toBeTruthy();
      expect(holes(ur[key]!), key).toEqual(holes(en[key]));
      expect(todo, key).toContain(`| \`${key}\` |`);
    }
    expect(en['billing.drop.prompt']).not.toMatch(/\d/); // B23: the prompt never carries an amount
  });
});
