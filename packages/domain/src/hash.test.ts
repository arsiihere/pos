import { describe, expect, it } from 'vitest';
import * as root from './index';
import { canonicalJson, ownerDayHash, sha256hex } from './hash';

describe('hash', () => {
  it('[01a S27] canonicalJson sorts keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }, 1], c: null } })).toBe('{"a":{"c":null,"d":[3,{"y":2,"z":1},1]},"b":1}');
    expect(canonicalJson([2, 1, 'x'])).toBe('[2,1,"x"]');
    expect(canonicalJson('s')).toBe('"s"');
  });

  it('[01a S27] canonicalJson throws on undefined as a value, in an array and at the top level', () => {
    expect(() => canonicalJson({ a: 1, b: undefined })).toThrow('canonicalJson: undefined');
    expect(() => canonicalJson({ a: { b: [1, undefined] } })).toThrow('canonicalJson: undefined');
    expect(() => canonicalJson([undefined])).toThrow('canonicalJson: undefined');
    expect(() => canonicalJson(undefined)).toThrow('canonicalJson: undefined');
  });

  it('[01a S27] canonicalJson throws on a function, symbol or bigint at any depth', () => {
    expect(() => canonicalJson({ a: () => 1 })).toThrow('canonicalJson: function');
    expect(() => canonicalJson([Symbol('s')])).toThrow('canonicalJson: symbol');
    expect(() => canonicalJson({ a: { b: 1n } })).toThrow('canonicalJson: bigint');
    expect(() => canonicalJson(() => 1)).toThrow('canonicalJson: function');
  });

  it("[01a S27] sha256hex('abc')", () => {
    expect(sha256hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('[01a S27] @pos/domain root does not export canonicalJson', () => {
    expect('canonicalJson' in root).toBe(false);
    expect('sha256hex' in root).toBe(false);
  });
});

// 07 v0.9.1 §5.1, §5.3, T12: doc_hash = sha256hex(canonicalJson(doc)); figures only (the envelope carries generation,
// built_seq and as_of), stable under key order.
describe('[07 T12] ownerDayHash', () => {
  const doc = { schema_version: 1, meta: { business_day_id: 'D1', closed: true }, sums: { money: { sales_minor: 95_000, bills: 4 } }, live: null };
  it('is sha256hex(canonicalJson(doc)) and ignores key order', () => {
    expect(ownerDayHash(doc as never)).toBe(sha256hex(canonicalJson(doc)));
    const reordered = { live: null, sums: { money: { bills: 4, sales_minor: 95_000 } }, meta: { closed: true, business_day_id: 'D1' }, schema_version: 1 };
    expect(ownerDayHash(reordered as never)).toBe(ownerDayHash(doc as never));
    expect(ownerDayHash(doc as never)).toMatch(/^[0-9a-f]{64}$/);
  });
  it('changes with a figure, and only then', () => {
    expect(ownerDayHash(structuredClone(doc) as never)).toBe(ownerDayHash(doc as never));
    expect(ownerDayHash({ ...doc, sums: { money: { sales_minor: 95_001, bills: 4 } } } as never)).not.toBe(ownerDayHash(doc as never));
  });
});
