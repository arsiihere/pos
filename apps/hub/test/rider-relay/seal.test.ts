import { createCipheriv, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { open, seal, type SealContext } from '../../src/rider-relay/seal.js';

// ⚠️ 12r v0.9 RL-3 (R24, the pure part). The same vectors are read by the phone's Seal.kt.
interface Vector { name: string; key_hex: string; nonce_hex: string; device_id: string; key_id: string; direction: 'up' | 'down'; msg_id: string; aad: string; plaintext: string; sealed_hex: string }
const { vectors } = JSON.parse(readFileSync(new URL('./seal-vectors.json', import.meta.url), 'utf8')) as { vectors: Vector[] };

const key = randomBytes(32);
const ctx: SealContext = { device_id: 'DEV1', key_id: 'K1', direction: 'up', msg_id: 'M1' };
const text = '{"call":"my-trips","note":"گھنٹی نہ بجائیں"}';

describe('[12r RL-3] the shared vectors', () => {
  it.each(vectors)('$name', (v) => {
    const sealed = Buffer.from(v.sealed_hex, 'hex');
    expect(sealed.subarray(0, 12).toString('hex')).toBe(v.nonce_hex);
    expect(open(Buffer.from(v.key_hex, 'hex'), v, sealed)?.toString('utf8')).toBe(v.plaintext);
    // the parts of the file agree with each other
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(v.key_hex, 'hex'), Buffer.from(v.nonce_hex, 'hex')).setAAD(Buffer.from(v.aad, 'utf8'));
    expect(Buffer.concat([Buffer.from(v.nonce_hex, 'hex'), cipher.update(v.plaintext, 'utf8'), cipher.final(), cipher.getAuthTag()]).equals(sealed)).toBe(true);
  });

  it('have an empty body, Urdu text and both directions', () => {
    expect(vectors.some((v) => v.plaintext === '')).toBe(true);
    expect(vectors.some((v) => /[\u0600-\u06ff]/.test(v.plaintext))).toBe(true);
    expect(new Set(vectors.map((v) => v.direction)).size).toBe(2);
  });
});

describe('[12r RL-3, R24] seal and open', () => {
  it('what was sealed opens; 28 bytes longer than the text', () => {
    const sealed = seal(key, ctx, text);
    expect(open(key, ctx, sealed)?.toString('utf8')).toBe(text);
    expect(sealed.length).toBe(Buffer.byteLength(text) + 28);
    expect(open(key, ctx, seal(key, ctx, ''))).toEqual(Buffer.alloc(0));
  });

  it('any changed byte: null', () => {
    const sealed = seal(key, ctx, text);
    for (let k = 0; k < sealed.length; k++) {
      const changed = Buffer.from(sealed);
      changed[k]! ^= 1;
      expect(open(key, ctx, changed)).toBeNull();
    }
  });

  it('another key, device, key id, message, or an up sent back as down: null', () => {
    const sealed = seal(key, ctx, text);
    expect(open(randomBytes(32), ctx, sealed)).toBeNull();
    for (const other of [{ device_id: 'DEV2' }, { key_id: 'K2' }, { msg_id: 'M2' }, { direction: 'down' as const }]) expect(open(key, { ...ctx, ...other }, sealed)).toBeNull();
  });

  it('cut short at any place, longer, or empty: null', () => {
    const sealed = seal(key, ctx, text);
    for (let n = 0; n < sealed.length; n++) expect(open(key, ctx, sealed.subarray(0, n))).toBeNull();
    expect(open(key, ctx, Buffer.concat([sealed, Buffer.alloc(1)]))).toBeNull();
  });

  it('a key of the wrong length: open says null, seal refuses', () => {
    expect(open(randomBytes(16), ctx, seal(key, ctx, text))).toBeNull();
    expect(() => seal(randomBytes(16), ctx, text)).toThrow();
  });

  it('an id with the separator cannot pass for two others', () => {
    expect(() => seal(key, { ...ctx, device_id: 'DEV1|K1', key_id: 'x' }, text)).toThrow();
    // 'DEV1' + 'K1|up' would bind the same text as 'DEV1|K1' + 'up'
    const sealed = seal(key, { ...ctx, key_id: 'B' }, text);
    expect(open(key, { ...ctx, device_id: 'DEV1|B' }, sealed)).toBeNull();
  });

  it('10,000 nonces, none twice', () => {
    const nonces = new Set<string>();
    for (let k = 0; k < 10_000; k++) nonces.add(seal(key, ctx, '').subarray(0, 12).toString('hex'));
    expect(nonces.size).toBe(10_000);
  });
});
