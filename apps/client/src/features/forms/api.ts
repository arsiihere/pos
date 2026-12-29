import { FormsResponse, FormSubmissionsResponse, type AnswerFormFieldRequest, type SubmitFormRequest } from '@pos/events';
import { useMemo } from 'react';
import type { HubError, HubResult } from '../../api/hub-admin';
import { t } from '../../i18n';
import { useShell } from '../staff/shell/hooks';
import { useSupplierRead } from '../suppliers/api';

// 17 v0.4 §5: the forms' reads and commands on the device. Every press is a new command (C-24).

/** C-27 */
export const EVERY_MS = 60_000;
/** C-24: a press had no answer: read as soon as the hub answers */
export const LOST_MS = 3_000;

const inner = <T,>(r: HubResult<{ data: T | null }>): HubResult<T | null> => (r.ok ? { ok: true, data: r.data.data ?? null } : r);
export function useFormsApi() {
  const { api } = useShell();
  return useMemo(
    () => ({
      forms: async () => inner(await api.query('/queries/forms', FormsResponse)),
      submissions: async (form_id: string) => inner(await api.query(`/queries/form-submissions?form_id=${encodeURIComponent(form_id)}`, FormSubmissionsResponse)),
      answer: (p: AnswerFormFieldRequest) => api.command<{ changed: boolean }>('AnswerFormField', p),
      submit: (p: SubmitFormRequest) => api.command<{ changed: boolean }>('SubmitForm', p),
    }),
    [api],
  );
}
export type FormsApi = ReturnType<typeof useFormsApi>;

export function useForms(everyMs = EVERY_MS) {
  const api = useFormsApi();
  return useSupplierRead(api.forms, 'forms', false, everyMs);
}

export const detail = (e: HubError, key: string): unknown => (e.kind === 'api' ? e.details[key] : undefined);
export const codeOf = (e: HubError): string => (e.kind === 'api' ? e.code : e.kind);
/** the first complaint of the hub: "too_many_versions", "day_full" */
export const issueOf = (e: HubError): string | null => {
  const issues = detail(e, 'issues');
  const first: unknown = Array.isArray(issues) ? issues[0] : null;
  return typeof first === 'object' && first !== null && 'message' in first ? String(first.message) : null;
};
/** a refusal without a text of its own here */
export const otherText = (e: HubError): string =>
  e.kind === 'signed_out' ? t('inventory.err.signed_out') : codeOf(e) === 'PERMISSION_DENIED' ? t('inventory.err.permission') : t('inventory.err.generic').replace('{code}', codeOf(e));
