import { describe, expect, it } from 'vitest';
import { permitStateOf } from './use-intake';

// 12 v1.4 §6.2 (`blacklisted_cod`) / 01d my-requests: the permit the delivery panel shows.
const row = (state: string, waiting_for?: string[]) => ({ alert_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', kind: 'blacklisted_cod', state, close_reason: null, decision: null, answerer_name: null, raised_at: 1, waiting_ms: 0, ask_in_person: false, lock: { table_code: null, point_code: null, requester_name: null, device_name: null, kind_label_key: 'k' }, ...(waiting_for === undefined ? {} : { waiting_for }) });
const was = { alert_id: '01HZZZZZZZZZZZZZZZZZZZZZZZ', state: 'pending' as const, waiting_for: ['Imran'] };

describe('[12 v1.4 §6.2] permit state from my-requests', () => {
  it('pending (with who it waits for), approved, rejected; withdrawn / closed / missing = gone', () => {
    expect(permitStateOf([row('pending', ['Kashif'])], was.alert_id, was)).toEqual({ ...was, waiting_for: ['Kashif'] });
    expect(permitStateOf([row('approved')], was.alert_id, was).state).toBe('approved');
    expect(permitStateOf([row('rejected')], was.alert_id, was).state).toBe('rejected');
    expect(permitStateOf([row('withdrawn')], was.alert_id, was).state).toBe('gone');
    expect(permitStateOf([], was.alert_id, was).state).toBe('gone');
  });
  it('an approved permit stays approved once the request leaves my-requests', () => {
    expect(permitStateOf([], was.alert_id, { ...was, state: 'approved' }).state).toBe('approved');
  });
});
