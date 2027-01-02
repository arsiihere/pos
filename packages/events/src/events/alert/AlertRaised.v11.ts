import { z } from 'zod';
import { AlertDetailsBaseV7 } from '../../alerts.js';
import { defineEvent } from '../../registry.js';
import { AlertRaisedPayloadV10 } from './AlertRaised.v10.js';

// ⚠️ Changed by 12 v1.5 (row DR-13, 01d v1.3.45; F D46): `details` over the widened AlertDetailsBase (+ entries, the
// newest 2 open blacklist entries for 12's blacklisted_cod and blacklist_request cards). v8 – v10 keep their stored
// shape (the frozen AlertDetailsBaseV6); the permission list stays v10's. The upcaster v10 -> v11 is the identity: no
// v10 payload has `entries`.
export const AlertRaisedPayloadV11 = AlertRaisedPayloadV10.extend({
  details: AlertDetailsBaseV7.nullable(), // ⚠️ 03b v1.0.55 KR4-5: the frozen V7 (v11, v12 keep their stored shape, F D46)
});
export type AlertRaisedPayloadV11 = z.infer<typeof AlertRaisedPayloadV11>;

export const AlertRaisedV11 = defineEvent({
  eventType: 'AlertRaised',
  version: 11,
  payload: AlertRaisedPayloadV11,
  upcastFromPrevious: (prev) => prev as AlertRaisedPayloadV11,
});
