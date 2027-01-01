import { z } from 'zod';

// 12r v0.9 §3.11, §6.12: the wire of the online relay, phone ↔ cloud mailbox ↔ hub. `sealed` is opened only by the
// phone and the hub (RL-3); the cloud reads the fields around it.

/** RL-6: 64 KB a message. The phone's whole call, one message at most, stays under it. */
export const RELAY_MESSAGE_LIMIT = 65_536;
/** §6.12: at most 50 messages an ask, so at most 50 answers at the next one. */
export const RELAY_HUB_BATCH = 50;

/** RL-6: one waiting call of each kind: a tap (#3, #4, #16), `my-trips`, a track upload. */
export const RelaySlot = z.enum(['tap', 'trips', 'track']);
export type RelaySlot = z.infer<typeof RelaySlot>;

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/); // never '|', the separator of the seal's bound text
const Sealed = z.string().max(RELAY_MESSAGE_LIMIT).regex(/^[A-Za-z0-9+/]+={0,2}$/); // base64

export const RelayUp = z.object({ slot: RelaySlot, msg_id: Id, key_id: Id, sealed: Sealed }).strict();
export type RelayUp = z.infer<typeof RelayUp>;

const SealedAnswer = z.object({ msg_id: Id, key_id: Id, sealed: Sealed }).strict();
/** RL-3: the hub does not know the key; unsealed, no content. */
const UnknownKey = z.object({ msg_id: Id, error: z.literal('unknown_key') }).strict();
export type RelayDown = z.infer<typeof SealedAnswer> | z.infer<typeof UnknownKey>;

export const RelayPhoneRequest = z.object({ up: RelayUp.optional(), ack: z.array(Id) }).strict();
export interface RelayPhoneAnswer {
  down: RelayDown[];
}

export const RelayDevice = z.object({ device_id: Id, token_hash: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
export type RelayDevice = z.infer<typeof RelayDevice>;

export const RelayHubRequest = z
  .object({
    ack: z.array(z.object({ device_id: Id, msg_id: Id }).strict()),
    down: z.array(z.union([SealedAnswer.extend({ device_id: Id }), UnknownKey.extend({ device_id: Id })])).max(RELAY_HUB_BATCH),
    /** RL-4: the full list (sha256 hex of each token), at the first ask, after a change and on `need_devices`. */
    devices: z.array(RelayDevice).optional(),
  })
  .strict();
export type RelayHubRequest = z.infer<typeof RelayHubRequest>;
export const RelayHubResponse = z.object({
  data: z.object({ up: z.array(RelayUp.extend({ device_id: Id })).max(RELAY_HUB_BATCH), need_devices: z.boolean() }),
});
export type RelayHubAnswer = z.infer<typeof RelayHubResponse>['data'];
