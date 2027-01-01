// ⚠️ 12r v0.9 RL-3: the seal between a rider's phone and the hub. The phone's side is Seal.kt; both read
// test/rider-relay/seal-vectors.json. Keys and opened texts are never logged (12r §7).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const NONCE = 12;
const TAG = 16;

/** What a message is bound to. An answer has the msg_id of its question, direction `down`. */
export interface SealContext {
  device_id: string;
  key_id: string;
  direction: 'up' | 'down';
  msg_id: string;
}

function aad(c: SealContext): Buffer {
  const parts = [c.device_id, c.key_id, c.direction, c.msg_id];
  // else two different contexts could give one text
  if (parts.some((x) => x.includes('|'))) throw new Error('seal: an id contains the separator');
  return Buffer.from(['12r1', ...parts].join('|'), 'utf8');
}

/** nonce (12, fresh and random) ‖ ciphertext ‖ tag (16). `key` = 32 bytes. */
export function seal(key: Buffer, context: SealContext, plain: string | Buffer): Buffer {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv(ALGORITHM, key, nonce, { authTagLength: TAG }).setAAD(aad(context));
  return Buffer.concat([nonce, cipher.update(typeof plain === 'string' ? Buffer.from(plain, 'utf8') : plain), cipher.final(), cipher.getAuthTag()]);
}

/** null on any failure, and never why: the caller drops the message and counts it. */
export function open(key: Buffer, context: SealContext, sealed: Buffer): Buffer | null {
  if (sealed.length < NONCE + TAG) return null;
  try {
    const decipher = createDecipheriv(ALGORITHM, key, sealed.subarray(0, NONCE), { authTagLength: TAG }).setAAD(aad(context));
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG));
    return Buffer.concat([decipher.update(sealed.subarray(NONCE, sealed.length - TAG)), decipher.final()]);
  } catch {
    return null;
  }
}
