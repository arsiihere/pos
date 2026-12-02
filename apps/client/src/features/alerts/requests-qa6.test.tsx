import { describe, expect, it } from 'vitest';
import { requestCount } from './DeskStrip';
import type { AlertRow } from './store';

// ⚠️ 05 v1.0.58 QA6-19 (R6-19): the desk strip and the bell show ONE number — the open manager requests, seen or not.
const row = (alert_id: string, kind: string, state: 'open' | 'closed', seen = false) => ({ alert_id, kind, state, seen_by_me: seen }) as unknown as AlertRow;
const view = (alert_id: string, kind: string, state: string, can_answer = true) => ({ alert_id, kind, state, can_answer });

describe('[05 v1.0.58 QA6-19 R6-19] requestCount', () => {
  it('the open manager requests the person may answer — seen or not; never a kitchen alert, an answered one or one they may not answer (unless the device holds it)', () => {
    const views = [view('R1', 'discount', 'open'), view('R2', 'remove_payment', 'open'), view('R3', 'discount', 'approved'), view('R4', 'void_approval', 'open', false), view('K1', 'running_late', 'open')];
    expect(requestCount({ views, rows: [] })).toBe(2);
  });
  it('the open manager requests on the device, seen ones included (opening the sheet never lowers it); each once', () => {
    const rows = [row('R1', 'discount', 'open', true), row('R2', 'petty_cash', 'open'), row('R3', 'discount', 'closed'), row('K1', 'running_late', 'open')];
    expect(requestCount({ views: [view('R1', 'discount', 'open')], rows })).toBe(2);
  });
  it('answered on the hub list → not counted even if the device still holds it open', () => {
    expect(requestCount({ views: [view('R1', 'discount', 'approved')], rows: [row('R1', 'discount', 'open')] })).toBe(0);
  });
});
