import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  aPresenceSet,
  aRequestAnswered,
  anAlertClosed,
  anAlertRaised,
  anAttemptSent,
} from '../testing/index';
import {
  AlertDetailsBase,
  AlertDetailsBaseV2,
  AlertDetailsBaseV3,
  AlertDetailsBaseV4,
  AlertLockSchema,
  AlertStepTargetSchema,
  AlertTargetSchema,
  AlertInboxRow,
  AlertLinkTargetSchema,
  AlertsCatchUpPart,
  AlertViewSchema,
  AnswerRequestPayload,
  REQUEST_OUTCOMES,
  MarkAlertsSeenPayload,
  MyRequestsResponse,
  RequestsToAnswerResponse,
  SendTestAlertPayload,
  SetPresencePayload,
} from './alerts';
import { parseEvent } from './codecs';
import './index';
import { payloadSchema } from './registry';
import { WsAlertsOpenRow, WsServerMessage } from './ws';

const ALERT_EVENTS = [
  ['AlertRaised', 'hub'],
  ['AttemptSent', 'hub'],
  ['EscalationStepped', 'hub'],
  ['StepSkipped', 'hub'],
  ['RequestAnswered', 'hub'],
  ['RequestWithdrawn', 'hub'],
  ['RequestSeen', 'hub'],
  ['AlertClosed', 'hub'],
  ['AlertDelivered', 'audit'],
  ['AlertSeen', 'audit'],
  ['RequestPinFailed', 'audit'],
  ['PresenceSet', 'staff'],
] as const;

const fixture = (type: string): Record<string, unknown> & { payload: Record<string, unknown> } => {
  const dir = fileURLToPath(new URL('../fixtures/', import.meta.url));
  return JSON.parse(readFileSync(join(dir, `${type}.v1.json`), 'utf8')) as Record<string, unknown> & {
    payload: Record<string, unknown>;
  };
};

const ULID = '01J00000000000000000000010';

describe('01d alert events', () => {
  it('[01d §4.2] a fixture per event parses, on its stream type, at schema_version 1', () => {
    for (const [type, stream] of ALERT_EVENTS) {
      const parsed = parseEvent(fixture(type));
      expect(parsed.event_type, type).toBe(type);
      expect(parsed.stream_type, type).toBe(stream);
      // 01d v1.1.2 D-2, v1.2.2 D-2 (03b), v1.2.5 D-3 (04): AlertRaised's latest is v4 (its v1 fixture upcasts); every other alert event is v1.
      // ⚠️ Changed by 05 (row D-1, G-16): latest AlertRaised is v5; 01d v1.3.7 §5.4: v6.
      expect(parsed.schema_version, type).toBe(type === 'AlertRaised' ? 13 : 1); // ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 13 v1.0 row D-1: v10; 01d v1.3.7 §5.4: v6; 01d v1.3.13 DN-4: v7; 01d v1.3.14 DN-7: v8; 01d v1.3.15 DN-8: v9; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    }
  });

  it('[01d v1.1.2 D-1] AlertDetailsBase takes optional minutes_late (int >= 0) and lines [{ name, quantity >= 1, state }]', () => {
    const line = { name: 'Karahi', quantity: 1, state: 'cooking' };
    expect(AlertDetailsBase.safeParse({ minutes_late: 0, lines: [line] }).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ minutes_late: 7, lines: [] }).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ minutes_late: -1 }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ minutes_late: 1.5 }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ lines: [{ ...line, quantity: 0 }] }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ lines: [{ ...line, name: '' }] }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ lines: [{ ...line, state: '' }] }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ lines: [{ name: 'Karahi', state: 'cooking' }] }).success).toBe(false);
    // the four fields and their limits are unchanged
    expect(AlertDetailsBase.safeParse({ item: 'Mutton platter', quantity: 1, amount: 480_000, reason: 'x'.repeat(200) }).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ reason: 'x'.repeat(201) }).success).toBe(false);
  });

  it('[01d v1.1.2 D-2, F D46] AlertRaised v2 carries the widened details; v1 keeps its shape; v1 upcasts to v2 with the payload unchanged', () => {
    const details = { minutes_late: 4, lines: [{ name: 'Karahi', quantity: 2, state: 'cooking' }] };
    const base = fixture('AlertRaised').payload;
    const v2 = payloadSchema('AlertRaised', 2).parse({ ...base, details }) as { details: unknown };
    expect(v2.details).toEqual(details);
    const v1 = payloadSchema('AlertRaised', 1).parse({ ...base, details }) as { details: unknown };
    expect(v1.details).toEqual({});
    const stored = fixture('AlertRaised');
    const upcast = parseEvent(stored);
    expect(upcast.schema_version).toBe(13); // 04 D-3: latest was v4; 05 D-1 (G-16): v5; 01d v1.3.7 §5.4: v6; 01d v1.3.13 DN-4: v7; 01d v1.3.14 DN-7: v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(upcast.payload).toEqual(stored.payload);
    const withDetails = parseEvent({ ...stored, payload: { ...stored.payload, details: { item: 'Mutton platter', quantity: 1 } } });
    expect(withDetails.payload.details).toEqual({ item: 'Mutton platter', quantity: 1 });
  });

  it('[01d §4.2] the builders parse', () => {
    for (const build of [anAlertRaised, anAttemptSent, aRequestAnswered, anAlertClosed, aPresenceSet]) {
      expect(() => parseEvent(build())).not.toThrow();
    }
    expect(aPresenceSet().stream_type).toBe('staff');
    expect(anAlertClosed({ payload: { reason: 'expired' } }).payload.reason).toBe('expired');
  });

  it('[01d §4.2] RequestPinFailed carries no pin and refuses one', () => {
    const schema = payloadSchema('RequestPinFailed', 1);
    const payload = fixture('RequestPinFailed').payload;
    expect(payload).not.toHaveProperty('pin');
    expect(schema.safeParse(payload).success).toBe(true);
    expect(schema.safeParse({ ...payload, pin: '1234' }).success).toBe(false);
    expect(schema.safeParse({ ...payload, matched: true }).success).toBe(false);
    expect(schema.safeParse({ ...payload, method: 'session' }).success).toBe(false);
    expect(schema.safeParse({ ...payload, outcome: 'answer_failed', error_code: 'REQUEST_NOT_PENDING' }).success).toBe(
      true,
    );
  });

  it('[01d §4.2] AlertRaised.request.approver_role_ids is an array', () => {
    const schema = payloadSchema('AlertRaised', 1);
    const base = fixture('AlertRaised').payload;
    const request = {
      answers: ['approve', 'reject'],
      right_mode: 'approval',
      base_permission: 'void-item',
      range_permission: 'approve-void',
      approver_role_ids: ['R1', 'R2'],
      receiver_staff_id: null,
      needs_pin: 'always',
    };
    expect(schema.safeParse({ ...base, request }).success).toBe(true);
    expect(schema.safeParse({ ...base, request: { ...request, approver_role_ids: 'R1' } }).success).toBe(false);
    const withoutRoles = Object.fromEntries(Object.entries(request).filter(([key]) => key !== 'approver_role_ids'));
    expect(withoutRoles).not.toHaveProperty('approver_role_ids');
    expect(schema.safeParse({ ...base, request: withoutRoles }).success).toBe(false);
    expect(schema.safeParse({ ...base, request: { ...request, needs_pin: 'sometimes' } }).success).toBe(false);
    expect(schema.safeParse({ ...base, hidden_from: { session_id: 'SE', device_id: 'D' } }).success).toBe(true);
  });

  it('[01d §4.2] AlertClosed reasons are the owner reasons plus expired', () => {
    const schema = payloadSchema('AlertClosed', 1);
    const base = fixture('AlertClosed').payload;
    for (const reason of ['done', 'obsolete', 'overridden', 'undone', 'expired']) {
      expect(schema.safeParse({ ...base, reason }).success, reason).toBe(true);
    }
    for (const reason of ['answered', 'withdrawn']) {
      expect(schema.safeParse({ ...base, reason }).success, reason).toBe(false);
    }
  });

  it('[01d §4.2] StepSkipped reason is superseded or shortcut', () => {
    const schema = payloadSchema('StepSkipped', 1);
    expect(schema.safeParse({ alert_id: ULID, step: 0, reason: 'shortcut' }).success).toBe(true);
    expect(schema.safeParse({ alert_id: ULID, step: 0, reason: 'late' }).success).toBe(false);
  });
});

describe('01d wire shapes', () => {
  it('[01d §3.4] AlertTargetSchema accepts each target kind and refuses an unknown one', () => {
    const targets = [
      { kind: 'person', staff_id: 'S1' },
      { kind: 'permission', permission: 'void-item' },
      { kind: 'permission', permission: 'void-item', range_of: 'S1' },
      { kind: 'team', lead_staff_id: 'S1', depth: 'all' },
      { kind: 'answerers' },
      { kind: 'holders_informed' },
      { kind: 'managers' },
      { kind: 'requester_lead' },
      { kind: 'always_on' },
      { kind: 'point', point_id: 'P1' },
      { kind: 'table_team', table_id: 'T1' },
      { kind: 'table_team', table_id: 'T1', depth: 'owner' },
      { kind: 'zone_order_taker', table_id: 'T1' },
      { kind: 'device', device_id: 'D1' },
    ];
    for (const t of targets) expect(AlertTargetSchema.safeParse(t).success, JSON.stringify(t)).toBe(true);
    expect(AlertTargetSchema.safeParse({ kind: 'branch_scope' }).success).toBe(false);
    expect(AlertTargetSchema.safeParse({ kind: 'permission', permission: 'not-a-permission' }).success).toBe(false);
  });

  it('[01d §3.5] AlertStepTargetSchema: raised_target, step kinds and from_value targets', () => {
    for (const t of [
      'raised_target',
      { kind: 'answerers' },
      { kind: 'holders_informed' },
      { kind: 'always_on' },
      { kind: 'managers' },
      { kind: 'requester_lead' },
      { kind: 'point', from_value: 'point_id' },
      { kind: 'table_team', from_value: 'table_id' },
      { kind: 'table_team', from_value: 'table_id', depth: 'owner' },
      { kind: 'zone_order_taker', from_value: 'table_id' },
    ]) {
      expect(AlertStepTargetSchema.safeParse(t).success, JSON.stringify(t)).toBe(true);
    }
    expect(AlertStepTargetSchema.safeParse('other').success).toBe(false);
    expect(AlertStepTargetSchema.safeParse({ kind: 'person', staff_id: 'S1' }).success).toBe(false);
  });

  it('[01d §3.12] AlertDetailsBase refuses quantity 0 and a 201-char reason', () => {
    expect(AlertDetailsBase.safeParse({ item: 'Mutton platter', quantity: 1, amount: 480_000, reason: 'x' }).success).toBe(
      true,
    );
    expect(AlertDetailsBase.safeParse({}).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ quantity: 0 }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ reason: 'x'.repeat(200) }).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ reason: 'x'.repeat(201) }).success).toBe(false);
  });

  it('[01d §3.12] AlertLockSchema has no details key and strips one', () => {
    expect(Object.keys(AlertLockSchema.shape)).not.toContain('details');
    const parsed = AlertLockSchema.parse({
      kind_label_key: 'alert.void_approval.lock',
      table_code: '12',
      details: { amount: 480_000 },
    });
    expect(parsed).not.toHaveProperty('details');
  });

  it('[01d §6 batch 3] AlertViewSchema: card optional; lock never carries details', () => {
    const view = {
      alert_id: ULID,
      kind: 'void_approval',
      family: 'urgent',
      step: 1,
      escalation: false,
      set: 'answerer',
      for_staff_id: null,
      lock: { kind_label_key: 'alert.void_approval.lock', table_code: '12', point_code: null, requester_name: 'Hamza' },
      raised_at: 1_761_900_000_000,
    };
    expect(AlertViewSchema.safeParse(view).success).toBe(true);
    const withCard = {
      ...view,
      card: { kind_label_key: 'alert.void_approval.card', table_code: '12', details: { item: 'Mutton platter', quantity: 1 } },
    };
    expect(AlertViewSchema.parse(withCard).card?.details).toEqual({ item: 'Mutton platter', quantity: 1 });
    expect(AlertViewSchema.safeParse({ ...view, family: 'loud' }).success).toBe(false);
  });

  it('[01d AD-23] AlertViewSchema: the signed-in fields answers, needs_pin, silent are optional and typed', () => {
    const view = {
      alert_id: ULID,
      kind: 'void_approval',
      family: 'urgent',
      step: 1,
      escalation: false,
      set: 'answerer',
      for_staff_id: null,
      lock: { kind_label_key: 'alert.void_approval.lock', table_code: '12', point_code: null, requester_name: 'Hamza' },
      raised_at: 1_761_900_000_000,
    };
    const signedIn = { ...view, answers: ['approve', 'reject'], needs_pin: 'always', silent: false };
    expect(AlertViewSchema.parse(signedIn)).toMatchObject({ answers: ['approve', 'reject'], needs_pin: 'always', silent: false });
    expect(AlertViewSchema.safeParse({ ...view, answers: null, needs_pin: null, silent: true }).success).toBe(true);
    expect(AlertViewSchema.safeParse({ ...view, answers: ['maybe'] }).success).toBe(false);
    expect(AlertViewSchema.safeParse({ ...view, needs_pin: 'sometimes' }).success).toBe(false);
    expect(AlertViewSchema.safeParse({ ...view, silent: 'yes' }).success).toBe(false);
  });

  it('[01d AD-165] AlertViewSchema: raised_device_id is an optional signed-in field (a request\'s raising device)', () => {
    const view = {
      alert_id: ULID,
      kind: 'void_approval',
      family: 'urgent',
      step: 0,
      escalation: false,
      set: 'answerer',
      for_staff_id: null,
      lock: { kind_label_key: 'alert.void_approval.lock', table_code: '12', point_code: null, requester_name: 'Hamza' },
      raised_at: 1_761_900_000_000,
    };
    expect(AlertViewSchema.parse({ ...view, raised_device_id: 'dev-hamza' })).toMatchObject({ raised_device_id: 'dev-hamza' });
    expect(AlertViewSchema.parse(view)).not.toHaveProperty('raised_device_id');
    expect(AlertViewSchema.safeParse({ ...view, raised_device_id: '' }).success).toBe(false);
    expect(AlertViewSchema.safeParse({ ...view, raised_device_id: null }).success).toBe(false);
  });

  it('[01d AD-82] AlertViewSchema.outcome: approved, rejected, withdrawn, obsolete, overridden or null; nothing else', () => {
    const view = {
      alert_id: ULID,
      kind: 'request_result',
      family: 'info',
      step: 0,
      escalation: false,
      set: 'recipient',
      for_staff_id: null,
      lock: { kind_label_key: 'alert.request_result.lock', table_code: '12' },
      raised_at: 1_761_900_000_000,
    };
    expect(REQUEST_OUTCOMES).toEqual(['approved', 'rejected', 'withdrawn', 'obsolete', 'overridden']);
    for (const outcome of [...REQUEST_OUTCOMES, null]) expect(AlertViewSchema.safeParse({ ...view, outcome }).success).toBe(true);
    expect(AlertViewSchema.safeParse(view).success).toBe(true);
    expect(AlertViewSchema.safeParse({ ...view, outcome: 'answered' }).success).toBe(false);
  });

  it('[01d AD-22] AlertInboxRow: the view plus seen_by_me, moved_to_name, for_staff_name, state and close_reason', () => {
    const row = {
      alert_id: ULID,
      kind: 't_info',
      family: 'info',
      step: 0,
      escalation: false,
      set: 'recipient',
      for_staff_id: 'S_CASH',
      lock: { kind_label_key: 'alert.t_info.lock' },
      raised_at: 1,
      seen_by_me: false,
      moved_to_name: null,
      for_staff_name: 'Ali',
      state: 'closed',
      close_reason: 'expired',
    };
    expect(AlertInboxRow.safeParse(row).success).toBe(true);
    expect(AlertInboxRow.safeParse({ ...row, state: 'open', close_reason: null }).success).toBe(true);
    expect(AlertInboxRow.safeParse({ ...row, state: 'gone' }).success).toBe(false);
    expect(AlertInboxRow.safeParse({ ...row, close_reason: 'answered_twice' }).success).toBe(false);
    expect(AlertInboxRow.safeParse({ ...row, state: undefined }).success).toBe(false);
  });

  it('[01d §6 batch 3] AlertsCatchUpPart: { alerts: view + seen_by_me }', () => {
    const row = {
      alert_id: ULID,
      kind: 't_info',
      family: 'info',
      step: 0,
      escalation: false,
      set: 'recipient',
      for_staff_id: null,
      lock: { kind_label_key: 'alert.t_info.lock' },
      raised_at: 1,
      seen_by_me: true,
      from_business_day: null,
    };
    expect(AlertsCatchUpPart.safeParse({ alerts: [row] }).success).toBe(true);
    expect(AlertsCatchUpPart.safeParse({ alerts: [{ ...row, seen_by_me: undefined }] }).success).toBe(false);
  });

  it('[01d BF-4] catch-up and requests-to-answer rows carry raised_at and from_business_day (a YYYY-MM-DD business date or null; required)', () => {
    const view = {
      alert_id: ULID,
      kind: 't_approval',
      family: 'urgent',
      step: 2,
      escalation: true,
      set: 'answerer',
      for_staff_id: null,
      lock: { kind_label_key: 'alert.t_approval.lock' },
      raised_at: 1,
      seen_by_me: false,
    };
    for (const from of [null, '2025-10-19']) {
      expect(AlertsCatchUpPart.safeParse({ alerts: [{ ...view, from_business_day: from }] }).success).toBe(true);
      expect(RequestsToAnswerResponse.safeParse({ data: { requests: [{ ...view, can_answer: true, from_business_day: from }] } }).success).toBe(true);
    }
    for (const bad of [undefined, '19/10/2025', 20251019]) {
      expect(AlertsCatchUpPart.safeParse({ alerts: [{ ...view, from_business_day: bad }] }).success).toBe(false);
      expect(RequestsToAnswerResponse.safeParse({ data: { requests: [{ ...view, can_answer: true, from_business_day: bad }] } }).success).toBe(false);
    }
    expect(AlertsCatchUpPart.safeParse({ alerts: [{ ...view, raised_at: undefined, from_business_day: null }] }).success).toBe(false);
  });

  it('[01d §6.8] MyRequestsResponse rows: state, close_reason, decision, answerer_name, raised_at, waiting_ms, ask_in_person, lock (AD-13)', () => {
    const row = {
      alert_id: ULID,
      kind: 't_approval',
      state: 'approved',
      close_reason: 'answered',
      decision: 'approve',
      answerer_name: 'Manager',
      raised_at: 1,
      waiting_ms: 0,
      ask_in_person: false,
      lock: { kind_label_key: 'alert.t_approval.lock' },
    };
    expect(MyRequestsResponse.safeParse({ data: { requests: [row] } }).success).toBe(true);
    expect(MyRequestsResponse.safeParse({ data: { requests: [{ ...row, state: 'pending', close_reason: null, decision: null, answerer_name: null }] } }).success).toBe(true);
    expect(MyRequestsResponse.safeParse({ data: { requests: [{ ...row, state: 'open' }] } }).success).toBe(false);
    expect(MyRequestsResponse.safeParse({ data: { requests: [{ ...row, waiting_ms: -1 }] } }).success).toBe(false);
  });

  describe('[01d §6.2] AnswerRequestPayload', () => {
    const base = { alert_id: ULID, decision: 'approve' };
    const ok = (p: Record<string, unknown>) => AnswerRequestPayload.safeParse({ ...base, ...p }).success;

    it('[01d §6.2] accepts session without pin, pin with pin, in_person with answerer and pin', () => {
      expect(ok({ method: 'session' })).toBe(true);
      expect(ok({ method: 'pin', pin: '1234' })).toBe(true);
      expect(ok({ method: 'pin', pin: '123456' })).toBe(true);
      expect(ok({ method: 'in_person', answerer_staff_id: 'S2', pin: '1234' })).toBe(true);
    });

    it("[01d §6.2] pin '1234567' and '12a4' fail", () => {
      expect(ok({ method: 'pin', pin: '1234567' })).toBe(false);
      expect(ok({ method: 'pin', pin: '12a4' })).toBe(false);
      expect(ok({ method: 'pin', pin: '123' })).toBe(false);
    });

    it('[01d §6.2] in_person without answerer_staff_id fails', () => {
      expect(ok({ method: 'in_person', pin: '1234' })).toBe(false);
    });

    it('[01d §6.2] answerer_staff_id with pin or session fails', () => {
      expect(ok({ method: 'pin', pin: '1234', answerer_staff_id: 'S2' })).toBe(false);
      expect(ok({ method: 'session', answerer_staff_id: 'S2' })).toBe(false);
    });

    it('[01d §6.2] pin with session fails', () => {
      expect(ok({ method: 'session', pin: '1234' })).toBe(false);
    });

    it('[01d §6.2] pin or in_person without pin fails', () => {
      expect(ok({ method: 'pin' })).toBe(false);
      expect(ok({ method: 'in_person', answerer_staff_id: 'S2' })).toBe(false);
    });

    it('[01d §6.2] unknown decision or method fails; the issues never echo the PIN', () => {
      expect(ok({ method: 'session', decision: 'maybe' })).toBe(false);
      expect(ok({ method: 'voice' })).toBe(false);
      const result = AnswerRequestPayload.safeParse({ ...base, method: 'session', pin: '987654' });
      expect(result.success).toBe(false);
      expect(JSON.stringify(result.error?.issues)).not.toContain('987654');
    });
  });

  it('[01d §6.4] MarkAlertsSeenPayload refuses 0 and 51 ids', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `A${i}`);
    expect(MarkAlertsSeenPayload.safeParse({ alert_ids: ids(1) }).success).toBe(true);
    expect(MarkAlertsSeenPayload.safeParse({ alert_ids: ids(50) }).success).toBe(true);
    expect(MarkAlertsSeenPayload.safeParse({ alert_ids: [] }).success).toBe(false);
    expect(MarkAlertsSeenPayload.safeParse({ alert_ids: ids(51) }).success).toBe(false);
  });

  it('[01d §6.5] SendTestAlertPayload: person, team (depth default direct), device, point; nothing else', () => {
    expect(SendTestAlertPayload.parse({ target: { kind: 'team', lead_staff_id: 'S1' } }).target).toEqual({
      kind: 'team',
      lead_staff_id: 'S1',
      depth: 'direct',
    });
    for (const target of [
      { kind: 'person', staff_id: 'S1' },
      { kind: 'device', device_id: 'D1' },
      { kind: 'point', point_id: 'P1' },
    ]) {
      expect(SendTestAlertPayload.safeParse({ target }).success, target.kind).toBe(true);
    }
    expect(SendTestAlertPayload.safeParse({ target: { kind: 'managers' } }).success).toBe(false);
  });

  it('[01d §6.6] SetPresencePayload refuses 0 and 101 ids', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `S${i}`);
    expect(SetPresencePayload.safeParse({ staff_ids: ids(100), present: true }).success).toBe(true);
    expect(SetPresencePayload.safeParse({ staff_ids: ids(101), present: true }).success).toBe(false);
    expect(SetPresencePayload.safeParse({ staff_ids: [], present: true }).success).toBe(false);
    expect(SetPresencePayload.safeParse({ staff_ids: ids(1) }).success).toBe(false);
  });
});

const fixtureAt = (type: string, version: number): Record<string, unknown> & { payload: Record<string, unknown> } => {
  const dir = fileURLToPath(new URL('../fixtures/', import.meta.url));
  return JSON.parse(readFileSync(join(dir, `${type}.v${version}.json`), 'utf8')) as Record<string, unknown> & {
    payload: Record<string, unknown>;
  };
};

describe('[03b §4.5 D-2] AlertDetailsBase widened, AlertRaised v3', () => {
  const four = { identifier: 'T4', station_name: 'Tandoor', printer_name: 'Kitchen 1', problem: 'paper_out' };

  it('[03b §4.5 D-2] AlertDetailsBase takes optional identifier, station_name, printer_name, problem (each <= 40)', () => {
    expect(AlertDetailsBase.safeParse(four).success).toBe(true);
    expect(AlertDetailsBase.safeParse({}).success).toBe(true);
    for (const key of Object.keys(four)) {
      expect(AlertDetailsBase.safeParse({ [key]: 'x'.repeat(40) }).success, key).toBe(true);
      expect(AlertDetailsBase.safeParse({ [key]: 'x'.repeat(41) }).success, key).toBe(false);
    }
  });

  it('[03b §4.5 D-2, F D46] AlertDetailsBaseV2 is frozen: it strips the four new fields, keeps minutes_late and lines', () => {
    const details = { ...four, minutes_late: 2, lines: [{ name: 'Karahi', quantity: 1, state: 'cooking' }] };
    expect(AlertDetailsBaseV2.parse(details)).toEqual({ minutes_late: 2, lines: details.lines });
    expect(Object.keys(AlertDetailsBaseV2.shape).sort()).toEqual(['amount', 'item', 'lines', 'minutes_late', 'quantity', 'reason']);
  });

  it('[03b §4.5 D-2] a stored v2 AlertRaised still parses to the old shape at v2', () => {
    const v2 = fixtureAt('AlertRaised', 2);
    const parsed = payloadSchema('AlertRaised', 2).parse({ ...v2.payload, details: { ...four, minutes_late: 1 } }) as { details: unknown };
    expect(parsed.details).toEqual({ minutes_late: 1 });
  });

  it('[03b §4.5 D-2] AlertRaised v3 keeps the four fields', () => {
    const base = fixtureAt('AlertRaised', 2).payload;
    const v3 = payloadSchema('AlertRaised', 3).parse({ ...base, details: four }) as { details: unknown };
    expect(v3.details).toEqual(four);
  });

  it('[03b §4.5 D-2] the upcaster v2 -> v3 is the identity (04 D-3: the chain now ends at v4)', () => {
    const stored = fixtureAt('AlertRaised', 2);
    const upcast = parseEvent(stored);
    expect(upcast.schema_version).toBe(13); // 01d v1.3.14 DN-7: latest is v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(upcast.payload).toEqual(stored.payload);
    const v3 = parseEvent(fixtureAt('AlertRaised', 3));
    expect(v3.schema_version).toBe(13); // 01d v1.3.13 DN-4; 01d v1.3.14 DN-7: v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(v3.payload).toEqual(fixtureAt('AlertRaised', 3).payload);
  });
});

// 04 §4.5 D-3 (01d v1.2.5 §3.12, §4.2): today's base frozen as V3; the live base adds `disposition` (≤ 60);
// AlertRaised v4 over it with an identity upcaster v3 → v4 (F D46: a shipped version's shape never changes).
describe('[04 §4.5 D-3] AlertDetailsBase + disposition, AlertRaised v4', () => {
  const disposition = 'void.disposition.moved_partly';

  it('[04 §4.5 D-3] AlertDetailsBase takes an optional disposition string of at most 60 chars', () => {
    expect(AlertDetailsBase.parse({ disposition })).toEqual({ disposition });
    expect(AlertDetailsBase.safeParse({}).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ disposition: 'x'.repeat(60) }).success).toBe(true);
    expect(AlertDetailsBase.safeParse({ disposition: 'x'.repeat(61) }).success).toBe(false);
    expect(AlertDetailsBase.safeParse({ disposition: 1 }).success).toBe(false);
  });

  it('[04 §4.5 D-3, F D46] AlertDetailsBaseV3 is frozen: it strips disposition and keeps the 03b fields', () => {
    const v3 = { item: 'Karahi', identifier: '#12', station_name: 'Tandoor', printer_name: 'K1', problem: 'paper_out' };
    expect(AlertDetailsBaseV3.parse({ ...v3, disposition })).toEqual(v3);
    expect(Object.keys(AlertDetailsBaseV3.shape).sort()).toEqual(
      ['amount', 'identifier', 'item', 'lines', 'minutes_late', 'printer_name', 'problem', 'quantity', 'reason', 'station_name'],
    );
    // 01d v1.3.13 DN-4: the V3 + disposition shape is frozen as V4 (AlertDetailsBase adds total, percent_bp)
    expect(Object.keys(AlertDetailsBaseV4.shape).sort()).toEqual([...Object.keys(AlertDetailsBaseV3.shape), 'disposition'].sort());
  });

  it('[04 §4.5 D-3, F D46] a shipped v3 AlertRaised still parses to the V3 shape: disposition is stripped', () => {
    const v3 = fixtureAt('AlertRaised', 3);
    const parsed = payloadSchema('AlertRaised', 3).parse({ ...v3.payload, details: { identifier: '#12', disposition } }) as { details: unknown };
    expect(parsed.details).toEqual({ identifier: '#12' });
  });

  it('[04 §4.5 D-3] AlertRaised v4 keeps disposition and the 03b fields; a too-long disposition is refused', () => {
    const base = fixtureAt('AlertRaised', 3).payload;
    const details = { item: 'Naan', quantity: 2, identifier: 'T4 + T5', disposition };
    const v4 = payloadSchema('AlertRaised', 4).parse({ ...base, details }) as { details: unknown };
    expect(v4.details).toEqual(details);
    expect(payloadSchema('AlertRaised', 4).safeParse({ ...base, details: { disposition: 'x'.repeat(61) } }).success).toBe(false);
  });

  it('[04 §4.5 D-3] the upcaster v3 -> v4 is the identity; the v4 fixture is the latest', () => {
    const stored = { ...fixtureAt('AlertRaised', 3) };
    stored.payload = { ...stored.payload, details: { identifier: '#12', station_name: 'Tandoor' } };
    const upcast = parseEvent(stored);
    expect(upcast.schema_version).toBe(13); // 01d v1.3.14 DN-7: latest is v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(upcast.payload).toEqual(stored.payload);
    const v4 = parseEvent(fixtureAt('AlertRaised', 4));
    expect(v4.schema_version).toBe(13); // 01d v1.3.13 DN-4; 01d v1.3.14 DN-7: v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(v4.payload).toEqual(fixtureAt('AlertRaised', 4).payload);
  });
});

// ⚠️ Changed by 05 (row D-1; P0.G G-16; F D46), 01d v1.3.4 §3.3 rule 6: `request.right_mode` gains `holders`
// in AlertRaised v5; v4's shape never changes (it still refuses `holders`); identity upcaster v4 → v5.
describe('[05 P0.G G-16] AlertRaised v5: request.right_mode holders', () => {
  const holders = {
    answers: ['approve', 'reject'],
    right_mode: 'holders',
    base_permission: 'close-shift-for-others',
    range_permission: null,
    approver_role_ids: [],
    receiver_staff_id: null,
    needs_pin: 'always',
  };
  const approval = { ...holders, right_mode: 'approval', base_permission: 'void-item', range_permission: 'approve-void', approver_role_ids: ['R_MGR'] };

  it('[05 P0.G G-16] v5 parses the holders shape; v4 (shipped) refuses it; an unknown mode is refused at v5', () => {
    const base = fixtureAt('AlertRaised', 4).payload;
    const v5 = payloadSchema('AlertRaised', 5).parse({ ...base, request: holders }) as { request: unknown };
    expect(v5.request).toEqual(holders);
    expect(payloadSchema('AlertRaised', 4).safeParse({ ...base, request: holders }).success).toBe(false);
    expect(payloadSchema('AlertRaised', 5).safeParse({ ...base, request: { ...holders, right_mode: 'anyone' } }).success).toBe(false);
  });

  it('[05 P0.G G-16, F D46] a stored v4 payload (approval request, details) upcasts to v5 unchanged; the v5 fixture is the latest', () => {
    const stored = { ...fixtureAt('AlertRaised', 4) };
    stored.payload = { ...stored.payload, details: { item: 'Naan', disposition: 'void.disposition.moved' }, request: approval };
    const upcast = parseEvent(stored);
    expect(upcast.schema_version).toBe(13); // 01d v1.3.14 DN-7: latest is v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(upcast.payload).toEqual(stored.payload);
    const v5 = parseEvent(fixtureAt('AlertRaised', 5));
    expect(v5.schema_version).toBe(13); // 01d v1.3.13 DN-4; 01d v1.3.14 DN-7: v8; 01d v1.3.15 DN-8: v9; ⚠️ 13 v1.0 row D-1: v10; ⚠️ 12 v1.5 row DR-13 (01d v1.3.45): v11; ⚠️ 05 v1.0.103 FB-13: v12; ⚠️ 03b v1.0.55 KR4-5: v13
    expect(v5.payload).toEqual(fixtureAt('AlertRaised', 5).payload);
  });
});

describe('[01d v1.3 §5.4] AlertLinkTargetSchema and the view `target` (§3.13.1, M2)', () => {
  const view = {
    alert_id: ULID,
    kind: 'void_approval',
    family: 'urgent',
    step: 0,
    escalation: false,
    set: 'answerer',
    for_staff_id: null,
    lock: { kind_label_key: 'alert.void_approval.lock', table_code: '12' },
    raised_at: 1_761_900_000_000,
  };
  const members = [
    { type: 'order_line', order_id: 'O1', order_item_id: 'L1' },
    { type: 'order', order_id: 'O1' },
    { type: 'table', table_id: 'T5', seating_id: 'S5' },
    { type: 'zone_item', zone_id: 'Z1', item_id: 'I1' },
  ] as const;

  it('[01d §5.4] each of the four members parses, and each is strict (an extra key is refused)', () => {
    for (const m of members) {
      expect(AlertLinkTargetSchema.parse(m)).toEqual(m);
      expect(AlertLinkTargetSchema.safeParse({ ...m, amount: 500 }).success).toBe(false);
    }
  });

  it('[01d §5.4] ids are non-empty strings (AD-11); a missing id or an unknown type is refused by the strict schema', () => {
    expect(AlertLinkTargetSchema.safeParse({ type: 'order', order_id: '' }).success).toBe(false);
    expect(AlertLinkTargetSchema.safeParse({ type: 'order_line', order_id: 'O1' }).success).toBe(false);
    expect(AlertLinkTargetSchema.safeParse({ type: 'table', table_id: 'T5' }).success).toBe(false);
    expect(AlertLinkTargetSchema.safeParse({ type: 'station', station_id: 'K1' }).success).toBe(false);
    expect(AlertLinkTargetSchema.safeParse(null).success).toBe(false);
  });

  it('[01d §5.4] on the view: a valid target is kept, null stays null, absent stays absent (a v1.2.5 hub)', () => {
    for (const m of members) expect(AlertViewSchema.parse({ ...view, target: m }).target).toEqual(m);
    expect(AlertViewSchema.parse({ ...view, target: null }).target).toBeNull();
    const absent = AlertViewSchema.parse(view);
    expect(absent.target).toBeUndefined();
    expect(absent).not.toHaveProperty('target');
  });

  it('[01d §5.4] on the view: an unknown type or a malformed target reads as null, and the row still parses (M2)', () => {
    for (const bad of [
      { type: 'station', station_id: 'K1' },
      { type: 'order' },
      { type: 'order', order_id: 'O1', extra: 1 },
      'order:O1',
      42,
    ]) {
      const r = AlertViewSchema.safeParse({ ...view, target: bad });
      expect(r.success).toBe(true);
      expect(r.success && r.data.target).toBeNull();
    }
  });

  it('[01d §5.4] every view row inherits it: inbox, catch-up, requests-to-answer, alerts_open; MyRequestRow does not', () => {
    const target = { type: 'order_line', order_id: 'O1', order_item_id: 'L1' };
    const bad = { type: 'station', station_id: 'K1' };
    const inbox = {
      ...view,
      seen_by_me: false,
      moved_to_name: null,
      for_staff_name: null,
      state: 'open',
      close_reason: null,
    };
    expect(AlertInboxRow.parse({ ...inbox, target }).target).toEqual(target);
    expect(AlertInboxRow.parse({ ...inbox, target: bad }).target).toBeNull();
    const catchUp = { ...view, seen_by_me: false, from_business_day: null };
    expect(AlertsCatchUpPart.parse({ alerts: [{ ...catchUp, target }] }).alerts[0]?.target).toEqual(target);
    expect(AlertsCatchUpPart.parse({ alerts: [{ ...catchUp, target: bad }] }).alerts[0]?.target).toBeNull();
    const toAnswer = { ...view, can_answer: true, seen_by_me: false, from_business_day: null };
    const answered = RequestsToAnswerResponse.safeParse({ data: { requests: [{ ...toAnswer, target }] } });
    expect(answered.success).toBe(true);
    expect(answered.success && answered.data.data.requests[0]?.target).toEqual(target);
    // alerts_open is strict and lock-only (AD-81), but `target` is lock-safe (ids only), so it is allowed
    expect(WsAlertsOpenRow.parse({ ...view, target }).target).toEqual(target);
    expect(WsAlertsOpenRow.parse({ ...view, target: bad }).target).toBeNull();
    expect(WsAlertsOpenRow.safeParse({ ...view, target, card: { kind_label_key: 'k', details: null } }).success).toBe(false);
    expect(WsAlertsOpenRow.safeParse({ ...view, target, answers: ['approve'] }).success).toBe(false);
    // MyRequestRow keeps `lock` only: the requester's waiting card is not a notification (§3.13.1)
    const myRow = {
      alert_id: ULID,
      kind: 'void_approval',
      state: 'pending',
      close_reason: null,
      decision: null,
      answerer_name: null,
      raised_at: 0,
      waiting_ms: 0,
      ask_in_person: false,
      lock: { kind_label_key: 'alert.void_approval.lock' },
    };
    const mine = MyRequestsResponse.parse({ data: { requests: [{ ...myRow, target }] } });
    expect(mine.data.requests[0]).not.toHaveProperty('target');
  });

  it('[01d #70 (d)/(e)] a WsServerMessage alert frame with an unknown or malformed target is kept with target null; one with none parses', () => {
    for (const bad of [{ type: 'station', station_id: 'K1' }, { type: 'zone_item', zone_id: 'Z1' }]) {
      const r = WsServerMessage.safeParse({ type: 'alert', alert: { ...view, target: bad } });
      expect(r.success).toBe(true);
      expect(r.success && r.data.type === 'alert' && r.data.alert.target).toBeNull();
    }
    const old = WsServerMessage.safeParse({ type: 'alert', alert: view });
    expect(old.success).toBe(true);
    expect(old.success && old.data.type === 'alert' && old.data.alert.target).toBeUndefined();
    const open = WsServerMessage.safeParse({
      type: 'alerts_open',
      alerts: [{ ...view, target: { type: 'station', station_id: 'K1' } }],
      binding_route_until: null,
    });
    expect(open.success).toBe(true);
    expect(open.success && open.data.type === 'alerts_open' && open.data.alerts[0]?.target).toBeNull();
  });
});
