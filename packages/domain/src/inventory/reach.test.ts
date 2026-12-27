import { describe, expect, it } from 'vitest';
import { countTime, linkChanged, touches, type Reach } from './reach';

// 08 v1.4.6 Part D §3.4 E3-3, E3-6, E3-7 (pure): tests 52, 53, 55.

const uses = (...usage: string[]): Reach => ({ usage, partial: [] });

describe('[08 E3-3] touches', () => {
  it('[08 #51] usage, partial, or all; else not', () => {
    const r: Reach = { usage: ['meat'], partial: ['oil'] };
    expect(['meat', 'oil', 'salt'].map((x) => touches(r, x))).toEqual([true, true, false]);
    expect(touches({ usage: [], partial: [], all: true }, 'salt')).toBe(true);
  });
});

describe('[08 E3-6] linkChanged', () => {
  const run = (previous: Record<string, Reach>, tonight: Record<string, Reach>, day: Record<string, (Reach | null)[]> = {}) =>
    [...linkChanged({ a_item_ids: ['meat', 'oil', 'salt'], previous: new Map(Object.entries(previous)), tonight: new Map(Object.entries(tonight)), day: new Map(Object.entries(day)) })].sort();

  it('[08 #53] the same everywhere → none; published, archived, swapped → the items on either side', () => {
    expect(run({ sauce: uses('meat') }, { sauce: uses('meat') }, { sauce: [uses('meat')] })).toEqual([]);
    expect(run({}, { sauce: uses('meat') }, { sauce: [] })).toEqual(['meat']);
    expect(run({ sauce: uses('meat', 'oil') }, {}, { sauce: [] })).toEqual(['meat', 'oil']);
    expect(run({ sauce: uses('meat', 'salt') }, { sauce: uses('oil', 'salt') })).toEqual(['meat', 'oil']);
  });

  it('[08 #52, #53] a change and back during the day still shows at the counts; count-only at a count uses nothing; two prepared items never cancel out', () => {
    expect(run({ sauce: uses('meat') }, { sauce: uses('meat') }, { sauce: [uses('oil'), uses('meat')] })).toEqual(['meat', 'oil']);
    expect(run({ sauce: uses('meat') }, { sauce: uses('meat') }, { sauce: [null] })).toEqual(['meat']);
    expect(run({ a: uses('meat') }, { b: uses('meat') })).toEqual(['meat']);
  });

  it('[08 #53] only `usage` is asked: an item that was only incomplete there did not enter the closing', () => {
    expect(run({ sauce: { usage: [], partial: ['oil'] } }, { sauce: uses('oil') })).toEqual(['oil']);
    expect(run({ sauce: { usage: [], partial: ['oil'] } }, { sauce: { usage: [], partial: ['oil'] } })).toEqual([]);
  });
});

describe('[08 E3-7] countTime', () => {
  const c = (qty: number, seq: number) => ({ qty, seq });
  it('[08 #55] the last count; the leftover action keeps the first time, also repeated; a waste corrected later (as first booked) too', () => {
    expect(countTime([], [])).toBeNull();
    expect(countTime([c(8, 10)], [])).toBe(10);
    expect(countTime([c(8, 10), c(7, 20)], [])).toBe(20); // a recount
    expect(countTime([c(8, 10), c(5, 20)], [c(3, 15)])).toBe(10);
    expect(countTime([c(8, 10), c(5, 20), c(0, 30)], [c(3, 15), c(5, 25)])).toBe(10);
  });
  it('[08 #55] a count that does not add up, or a waste outside the two counts, is a new count; the next leftover follows the new one', () => {
    expect(countTime([c(8, 10), c(6, 20)], [c(3, 15)])).toBe(20);
    expect(countTime([c(8, 10), c(5, 20)], [c(3, 5)])).toBe(20);
    expect(countTime([c(8, 10), c(8, 20)], [])).toBe(20); // the same number again without a waste: counted again
    expect(countTime([c(8, 10), c(6, 20), c(4, 30)], [c(3, 15), c(2, 25)])).toBe(20);
  });
});
