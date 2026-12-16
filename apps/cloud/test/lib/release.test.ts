import { describe, expect, it } from 'vitest';
import { parseRelease } from '../../src/lib/release';

// 09 §6.2 C-3 (T3): the RELEASE file (spec §1.5 S2) gives the health version; missing → 'dev'; broken → boot fails.
const valid = JSON.stringify({
  commit: 'abcdef0123456789abcdef0123456789abcdef01',
  sha12: 'abcdef012345',
  migrations: ['0001_platform.sql'],
});

describe('parseRelease [09 §6.2]', () => {
  it('returns sha12 for a valid file', () => {
    expect(parseRelease(valid)).toBe('abcdef012345');
  });

  it("returns 'dev' when there is no file", () => {
    expect(parseRelease(undefined)).toBe('dev');
  });

  it.each([
    ['bad JSON', '{'],
    ['no sha12', JSON.stringify({ commit: 'x', migrations: [] })],
    ['sha12 not 12 hex', JSON.stringify({ sha12: 'ABCDEF012345', commit: 'x', migrations: [] })],
    ['sha12 too short', JSON.stringify({ sha12: 'abc', commit: 'x', migrations: [] })],
    ['not an object', JSON.stringify('abcdef012345')],
  ])('throws for %s', (_name, text) => {
    expect(() => parseRelease(text)).toThrow('invalid RELEASE file');
  });
});
