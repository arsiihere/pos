// ⚠️ 12 v1.3 row D-1 (01d v1.3.44), AU-1 (04 v1.0.12); §10 test 51; §11 task 1d: the two delivery request kinds in 05's
// request-kind shape, their applies (the permit events), AnswerRequest.decision_values, the manager list and the
// audit request pairs. Raised here directly (the raising commands are tasks 8 and 10).
import { MANAGER_REQUEST_KINDS } from '@pos/domain';
import { afterEach, describe, expect, it } from 'vitest';
import { APPROVAL_TIER_STEPS, kindOf } from '../../src/alerts/kinds';
import { alerts, type RaiseInput } from '../../src/alerts/raise';
import { currentDirectory } from '../../src/auth/guards';
import type { CommandCtx } from '../../src/commands/registry';
import type { TestHub } from '../helpers/test-hub';
import { post, signIn, startBilling, STAFF, type Who } from '../billing/fixtures';
import { PIN } from '../voids/fixtures';

let hub: TestHub;
afterEach(async () => {
  await hub?.close();
});

function raiseAs(who: Who, input: RaiseInput): string {
  return hub.deps.writer.run((tx) => {
    const ctx = {
      tx,
      state: tx.state,
      clock: tx.clock,
      ids: tx.ids,
      secrets: hub.deps.secrets,
      actor: { kind: 'staff', staffId: who.staffId, stationId: null, sessionId: who.sessionId, deviceId: who.deviceId },
      permission: null,
      branch: { tenantId: 'tenant-a', branchId: 'branch-1' },
      directory: currentDirectory(hub.app),
      config: hub.deps.config,
    } as unknown as CommandCtx;
    const r = alerts.raise(ctx, input);
    tx.append(r.events);
    return r.alert_id;
  }).result;
}
const events = (type: string) =>
  (hub.deps.db.prepare('SELECT stream_type, stream_id, payload FROM events WHERE event_type = ? ORDER BY seq').all(type) as Array<{ stream_type: string; stream_id: string; payload: string }>).map((r) => ({
    stream_type: r.stream_type,
    stream_id: r.stream_id,
    payload: JSON.parse(r.payload) as Record<string, unknown>,
  }));
const answer = (who: Who, alert_id: string, decision: 'approve' | 'reject', extra: Record<string, unknown> = {}) =>
  post(hub, who, 'answer-request', 'AnswerRequest', { alert_id, decision, method: 'pin', pin: PIN.b, ...extra }); // the manager's PIN (voids fixtures)

const RIDER_SHORT: RaiseInput = {
  kind: 'rider_short',
  target: { kind: 'answerers' },
  display: { kind_label_key: 'alert.rider_short.lock' },
  requester_staff_id: STAFF.cashier,
  request: {},
  subject: { stream_type: 'shift', stream_id: 'SH1' },
  values: { rider_staff_id: 'S_RIDER', requester_id: STAFF.cashier, shift_id: 'SH1', attempt_id: 'AT1', order_ids: ['O1', 'O2'], trip_ids: ['TR1'], given_minor: 150_000, should_minor: 160_000, short_minor: 10_000, short_reason_code: 'lost_change' },
  details: { identifier: 'Imran', amount: 10_000, counted_minor: 150_000, expected_minor: 160_000, reason: 'lost_change' },
  dedupe_key: 'rider_short:AT1',
} as unknown as RaiseInput;
const BLACKLISTED_COD: RaiseInput = {
  kind: 'blacklisted_cod',
  target: { kind: 'answerers' },
  display: { kind_label_key: 'alert.blacklisted_cod.lock' },
  requester_staff_id: STAFF.cashier,
  request: {},
  subject: { stream_type: 'customer', stream_id: 'C1' },
  values: { customer_id: 'C1', requester_id: STAFF.cashier },
  details: { identifier: 'R•••', quantity: 2, reason: 'fake_order' },
  dedupe_key: 'blacklisted_cod:C1',
} as unknown as RaiseInput;

describe('[12 row D-1] the delivery request kinds', () => {
  it('definitions: 05 shape, holders of blacklist-customer / close-shift-for-others, PIN always, answered elsewhere; both in MANAGER_REQUEST_KINDS', () => {
    for (const [name, subject, permission] of [
      ['blacklisted_cod', 'customer', 'blacklist-customer'],
      ['rider_short', 'shift', 'close-shift-for-others'],
    ] as const) {
      const kind = kindOf(name)!;
      expect(kind, name).toMatchObject({ kind: name, family: 'urgent', subject, closes_on: 'owner', lead_fallback: false, silent: false, labels: { card: `alert.${name}.card`, lock: `alert.${name}.lock` } });
      expect(kind.steps, name).toBe(APPROVAL_TIER_STEPS);
      expect(kind.request, name).toMatchObject({ answers: ['approve', 'reject'], right: { mode: 'holders', permission }, needs_pin: 'always', answer_elsewhere: true });
      expect(MANAGER_REQUEST_KINDS, name).toContain(name);
      // values: ids, codes and amounts only — a text key is dropped
      const values = (name === 'rider_short' ? RIDER_SHORT : BLACKLISTED_COD).values!;
      expect(kind.values_schema.safeParse({ ...values, note: 'x' }).success, name).toBe(false); // strict
    }
  });

  it('[12 #51] rider_short: approve without decision_values → 400; approve with it → RiderShortApproved (delivery stream, the alert id, book_as_owed); audited as a money request pair', async () => {
    hub = await startBilling();
    const cashier = signIn(hub, STAFF.cashier);
    const manager = signIn(hub, STAFF.manager);
    const alert_id = raiseAs(cashier, RIDER_SHORT);
    const missing = await answer(manager, alert_id, 'approve');
    expect(missing.status, JSON.stringify(missing.error)).toBe(400);
    expect(JSON.stringify(missing.error)).toContain('decision_values');
    const ok = await answer(manager, alert_id, 'approve', { decision_values: { book_as_owed: true } });
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect(events('RiderShortApproved')).toEqual([
      {
        stream_type: 'delivery',
        stream_id: alert_id,
        payload: { alert_id, rider_staff_id: 'S_RIDER', requester_id: STAFF.cashier, shift_id: 'SH1', order_ids: ['O1', 'O2'], trip_ids: ['TR1'], given_minor: 150_000, should_minor: 160_000, short_minor: 10_000, book_as_owed: true, business_date: hub.deps.db.prepare('SELECT business_date FROM billing_day').pluck().get() },
      },
    ]);
    expect((events('RequestAnswered').at(-1)!.payload as { decision_values?: unknown }).decision_values).toEqual({ book_as_owed: true });
    const actions = hub.deps.db.prepare("SELECT action FROM audit_entries WHERE action LIKE 'money_request_%' ORDER BY seq").pluck().all();
    expect(actions).toEqual(['money_request_raised', 'money_request_answered']);
  });

  it('[12 #51] a rider_short reject needs no decision_values and settles nothing', async () => {
    hub = await startBilling();
    const alert_id = raiseAs(signIn(hub, STAFF.cashier), RIDER_SHORT);
    const r = await answer(signIn(hub, STAFF.manager), alert_id, 'reject');
    expect(r.status, JSON.stringify(r.error)).toBe(200);
    expect(events('RiderShortApproved')).toEqual([]);
  });

  it('[12 #51] decision_values on another kind → 400; blacklisted_cod approve → BlacklistedCodApproved; audited as its own pair', async () => {
    hub = await startBilling();
    const cashier = signIn(hub, STAFF.cashier);
    const manager = signIn(hub, STAFF.manager);
    const alert_id = raiseAs(cashier, BLACKLISTED_COD);
    const wrong = await answer(manager, alert_id, 'approve', { decision_values: { book_as_owed: false } });
    expect(wrong.status).toBe(400);
    expect(JSON.stringify(wrong.error)).toContain('decision_values');
    const ok = await answer(manager, alert_id, 'approve');
    expect(ok.status, JSON.stringify(ok.error)).toBe(200);
    expect(events('BlacklistedCodApproved')).toEqual([
      { stream_type: 'delivery', stream_id: alert_id, payload: { alert_id, customer_id: 'C1', requester_id: STAFF.cashier, business_date: hub.deps.db.prepare('SELECT business_date FROM billing_day').pluck().get() } },
    ]);
    expect(hub.deps.db.prepare("SELECT action FROM audit_entries WHERE action LIKE 'blacklisted_cod_%' ORDER BY seq").pluck().all()).toEqual(['blacklisted_cod_requested', 'blacklisted_cod_answered']);
  });
});

