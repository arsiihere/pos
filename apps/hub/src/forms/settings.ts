// 17 v0.4 C-7, C-10: the forms in the branch's settings, each read by itself: a broken one never stops the others, the
// settings, or a day from starting.
import type { Form, FormWhen } from '@pos/domain';
import { DayFormsTakenPayload, FormSchema, StoredForm } from '@pos/events';
import type { FastifyBaseLogger } from 'fastify';

/** a form that could not be read: `when` as far as it can be told */
interface Broken {
  form_id: string | null;
  when: FormWhen | null;
  issues: string[];
}
export interface SettingsForms {
  forms: Form[];
  broken: Broken[];
}

const read = new WeakMap<object, SettingsForms>();
/** once per settings snapshot: the same array gives the same answer */
export function settingsForms(raw: unknown): SettingsForms {
  if (raw === undefined || raw === null) return { forms: [], broken: [] };
  if (!Array.isArray(raw)) return { forms: [], broken: [{ form_id: null, when: null, issues: ['forms'] }] };
  const known = read.get(raw);
  if (known !== undefined) return known;
  const out: SettingsForms = { forms: [], broken: [] };
  for (const x of raw as unknown[]) {
    const form = FormSchema.safeParse(x);
    // against the event's own schema too: what is read here can always be stored
    const parsed = form.success ? StoredForm.safeParse(form.data) : form;
    if (parsed.success) {
      out.forms.push(parsed.data);
      continue;
    }
    const o = (typeof x === 'object' && x !== null ? x : {}) as { form_id?: unknown; when?: unknown };
    out.broken.push({
      form_id: typeof o.form_id === 'string' ? o.form_id : null,
      when: o.when === 'opening' || o.when === 'closing' || o.when === 'any' ? o.when : null,
      issues: parsed.error.issues.map((i) => i.path.join('.')),
    });
  }
  read.set(raw, out);
  return out;
}

/** The copy Start day keeps; null = no opening or closing form in the settings. Never throws. */
export function formsForDay(raw: unknown, business_day_id: string, log: Pick<FastifyBaseLogger, 'warn'>, readForms: (raw: unknown) => SettingsForms = settingsForms): DayFormsTakenPayload | null {
  try {
    const { forms, broken } = readForms(raw);
    const shared = forms.filter((f) => f.when !== 'any');
    const left = broken.filter((b) => b.when !== 'any');
    if (left.length > 0) log.warn({ forms: left.map((b) => ({ form_id: b.form_id, issues: b.issues })) }, 'forms: some could not be read at Start day');
    if (shared.length + left.length === 0) return null;
    return DayFormsTakenPayload.parse({ business_day_id, forms: shared, ...(left.length === 0 ? {} : { left_out: left.length }) });
  } catch (err) {
    log.warn({ reason: err instanceof Error ? err.name : 'unknown' }, 'forms: none could be read at Start day');
    return { business_day_id, forms: [], left_out: Math.max(1, Array.isArray(raw) ? raw.length : 1) };
  }
}
