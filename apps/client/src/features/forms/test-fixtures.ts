import type { Form, FormAnswer } from '@pos/domain';
import type { AnyFormWire, FormAnswerWire, FormsData, FormSubmissionWire, SharedFormWire } from '@pos/events';
import type { HubResult } from '../../api/hub-admin';
import type { Resolution } from '../staff/api';
import type { Shell } from '../staff/shell/hooks';
import { ALLOW, ok, OFFSET, shellFor } from '../inventory/test-fixtures';

// 17 v0.4: the invented example of the approved pictures 82 – 90 (tests and pictures).
/** ids are 8 letters (C-5) */
export const i = (name: string): string => name.padEnd(8, '0');
export const DAY = '2026-12-29';
export const pm = (h: number, m: number, date = 29): number => Date.UTC(2026, 11, date, h + 12, m) - OFFSET;
const opt = (id: string, label: string, needs_note?: true) => ({ id, label, ...(needs_note === undefined ? {} : { needs_note }) });
export const CLOSING: Form = {
  form_id: '01J0000000000000000000000C', rev: 1, name: 'Kitchen closing', when: 'closing',
  fields: [
    { type: 'tick', id: 'gas00000', label: 'Gas off', required: true },
    { type: 'tick', id: 'soap0000', label: 'Hand soap filled', required: false },
    { type: 'number', id: 'freezer0', label: 'Freezer temperature', required: true, unit: '°C', min: -2500, max: -1500 },
    { type: 'choice', id: 'clean000', label: 'Kitchen clean?', required: true, many: false, options: [opt('good0000', 'Good'), opt('fair0000', 'Fair'), opt('bad00000', 'Bad', true)] },
    { type: 'choice', id: 'off00000', label: 'Which machines are off?', required: true, many: true, options: [opt('oven0000', 'Oven'), opt('mixer000', 'Mixer'), opt('fan00000', 'Exhaust fan'), opt('dish0000', 'Dishwasher')] },
    { type: 'text', id: 'low00000', label: 'What is running low?', required: false },
    { type: 'date', id: 'gasday00', label: 'Next gas cylinder comes on', required: false },
    { type: 'time', id: 'door0000', label: 'Back door locked at', required: true },
  ],
};
export const OPENING: Form = { form_id: '01J0000000000000000000000P', rev: 1, name: 'Before we open', when: 'opening', fields: [{ type: 'tick', id: 'lights00', label: 'Lights on', required: true }] };
export const DOORS: Form = { form_id: '01J0000000000000000000000D', rev: 1, name: 'Doors and lights', when: 'closing', fields: [{ type: 'tick', id: 'doors000', label: 'Doors locked', required: true }] };
export const FREEZER: Form = {
  form_id: '01J0000000000000000000000A', rev: 1, name: 'Freezer check', when: 'any',
  fields: [
    { type: 'choice', id: 'which000', label: 'Which freezer?', required: true, many: false, options: [opt('big00000', 'Big'), opt('small000', 'Small')] },
    { type: 'number', id: 'temp0000', label: 'Temperature', required: true, unit: '°C', min: -2500, max: -1500 },
    { type: 'tick', id: 'ice00000', label: 'Too much ice inside', required: false },
  ],
};
export const answer = (field_id: string, value: FormAnswerWire['value'], name: string, at: number, over: Partial<FormAnswerWire> = {}): FormAnswerWire => ({ field_id, value, note: null, name, at, changed: null, ...over });
export const shared = (form: Form, answers: FormAnswerWire[], over: Partial<SharedFormWire> = {}): SharedFormWire => ({
  kind: 'shared', form, can_fill: true, missing: form.fields.filter((f) => f.required && !answers.some((a) => a.field_id === f.id && a.value !== null)).length, look: 0, answers, ...over,
});
export const anyTime = (sent = 0, over: Partial<AnyFormWire> = {}): AnyFormWire => ({ kind: 'any', form: FREEZER, can_fill: true, sent, last: null, ...over });
export const CLOSED_SO_FAR = [answer('gas00000', { type: 'tick' }, 'Bilal', pm(11, 31)), answer('soap0000', { type: 'tick' }, 'Hamza', pm(11, 33), { note: 'Only one bottle left.' }), answer('clean000', { type: 'choice', ids: ['good0000'] }, 'Sana', pm(11, 38)), answer('low00000', { type: 'text', text: 'Onions, tissue' }, 'Sana', pm(11, 40))];
export const day = (over: Partial<FormsData> = {}): FormsData => ({
  business_day_id: 'D29', business_date: DAY, session_no: 1, state: 'open', left_out: 0,
  forms: [shared(OPENING, [answer('lights00', { type: 'tick' }, 'Bilal', pm(1, 5))]), shared(CLOSING, CLOSED_SO_FAR), shared(DOORS, [answer('doors000', { type: 'tick' }, 'Bilal', pm(11, 30))]), anyTime(3)],
  ...over,
});
export const sub = (submission_id: string, name: string, at: number, answers: FormAnswer[] | null, over: Partial<FormSubmissionWire> = {}): FormSubmissionWire => ({ submission_id, form: FREEZER, versions: 1, name, at, changed: null, answers, ...over });
export const fill = (which: string, t: number, ice = false): FormAnswer[] => [{ field_id: 'which000', value: { type: 'choice', ids: [i(which)] } }, { field_id: 'temp0000', value: { type: 'number', n: t * 100 } }, ...(ice ? [{ field_id: 'ice00000', value: { type: 'tick' as const } }] : [])];
export const SENT = [sub('S3', 'Bilal', pm(10, 30), fill('small000', -20)), sub('S2', 'Nida', pm(5, 45), fill('big00000', -17, true), { versions: 2, changed: { name: 'Sana', at: pm(6, 5) } }), sub('S1', 'Hamza', pm(2, 10), fill('big00000', -18))];

export interface FakeForms {
  day: FormsData | null;
  subs: FormSubmissionWire[];
  /** every read is answered with this */
  failRead?: HubResult<never>;
  /** the answers to come; none left = saved. A function runs first (what the hub wrote before its answer was lost) */
  answers: (HubResult<unknown> | (() => HubResult<unknown>))[];
  sent: { name: string; payload: Record<string, unknown> }[];
}
export const fakeForms = (over: Partial<FakeForms> = {}): FakeForms => ({ day: day(), subs: [], answers: [], sent: [], ...over });
export const LOST: HubResult<never> = { ok: false, error: { kind: 'network' } };
export const no = (code: string, details: Record<string, unknown> = {}): HubResult<never> => ({ ok: false, error: { kind: 'api', status: 409, code, details } });
export function formsShell(hub: FakeForms, over: Partial<Shell> = {}, perms: Record<string, Resolution> = { 'record-waste': ALLOW }): Shell {
  const api = {
    // as the real one: the reply's `data`, checked with the schema given
    query: async (path: string, schema: { parse(v: unknown): unknown }) => {
      if (hub.failRead !== undefined) return hub.failRead;
      if (path === '/queries/forms') return ok(schema.parse(structuredClone(hub.day)));
      return ok(schema.parse(hub.day === null ? null : { business_day_id: hub.day.business_day_id, submissions: structuredClone(hub.subs) }));
    },
    command: async (name: string, payload: unknown) => {
      hub.sent.push({ name, payload: payload as Record<string, unknown> });
      const next = hub.answers.shift();
      return next === undefined ? ok({ changed: true }) : typeof next === 'function' ? next() : next;
    },
  };
  return { ...shellFor(perms), api, live: { subscribe: () => () => {} }, ...over } as unknown as Shell;
}
