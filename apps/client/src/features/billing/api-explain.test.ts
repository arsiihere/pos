import { describe, expect, it, vi } from 'vitest';
import { billingApi } from './api';

// ⚠️ 05 v1.0.46 DB-44 (G-13): the contract layer for the counted difference's explanation — the command reaches the
// hub as given; the manager card's read goes to its query path with the alert id encoded.
function harness() {
  const command = vi.fn(async () => ({ ok: true as const, data: {} }));
  const query = vi.fn(async () => ({ ok: true as const, data: {} }));
  const api = billingApi({ query, page: vi.fn(), command } as never, () => 'CMD1');
  return { api, command, query };
}

describe('[05 v1.0.46 DB-44] billing api — explain the difference', () => {
  it('ExplainDifference with and without a note', async () => {
    const { api, command } = harness();
    await api.explainDifference({ shift_id: 'SH1', reason_code: 'petty', note: 'milk' });
    await api.explainDifference({ shift_id: 'SH1', reason_code: 'count_again' });
    expect(command.mock.calls).toEqual([
      ['ExplainDifference', { shift_id: 'SH1', reason_code: 'petty', note: 'milk' }, { commandId: 'CMD1' }],
      ['ExplainDifference', { shift_id: 'SH1', reason_code: 'count_again' }, { commandId: 'CMD1' }],
    ]);
  });

  it('variance-reason reads /queries/variance-reason with the alert id encoded', async () => {
    const { api, query } = harness();
    await api.varianceReason('AL 1');
    expect(query.mock.calls).toEqual([['/queries/variance-reason?alert_id=AL%201']]);
  });
});
