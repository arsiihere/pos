import type { HubResult } from '../../../../../api/hub-admin';
import type { SendOutcome } from '../../send/send';
import type { SubmitOrderPayload, SubmitResult } from '../../contracts';

// ⚠️ 12 v1.6 (QA) R3-10 (owner 2026-12-21: no offline delivery; 12 Q-1 (l): the hub refuses a queued delivery on
// replay): a delivery's Send goes to the hub directly, never into the device queue. No answer (a network error or a
// timeout) → asked again once by the SAME command id and payload (DN-B51; a committed first send answers its stored
// 2xx), then `no_answer`: the screen says "Not sent" and keeps the cart and these ids for its next Send.

export type DeliverySendOutcome = Extract<SendOutcome, { kind: 'sent' | 'day_not_open' | 'refused' }> | { kind: 'no_answer' };

export async function sendDeliveryDirect(
  submit: (payload: SubmitOrderPayload, opts: { commandId: string }) => Promise<HubResult<SubmitResult>>,
  payload: SubmitOrderPayload,
  commandId: string,
  onUnsure?: () => void,
): Promise<DeliverySendOutcome> {
  const once = () => submit(payload, { commandId }).catch((): HubResult<SubmitResult> => ({ ok: false, error: { kind: 'network' } }));
  let answer = await once();
  if (!answer.ok && answer.error.kind !== 'api') {
    onUnsure?.();
    answer = await once();
  }
  if (answer.ok) return { kind: 'sent', result: answer.data };
  if (answer.error.kind !== 'api') return { kind: 'no_answer' };
  const error = answer.error;
  if (error.code === 'BUSINESS_DAY_NOT_OPEN') return { kind: 'day_not_open' };
  // our own order is already in (the first answer was lost): sent (result undefined: the screen refetches)
  if (error.code === 'ORDER_ITEM_ID_IN_USE' && error.details['order_id'] === payload.order_id) return { kind: 'sent', result: undefined };
  return { kind: 'refused', error };
}
