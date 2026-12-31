import { describe, expect, it } from 'vitest';
import { DESK_STRINGS } from '../features/desk/strings.gen';
import { setLanguage } from './index';
import { shareWords } from './line-qty';
import { ur } from './ur';

// 08e, QA P9-51 (Urdu, words QA read wrongly) and P9-50 (English left): the last ones.
const UR = ur as Record<string, string | undefined>;
const desk = (k: string) => (DESK_STRINGS as unknown as Record<string, readonly [string, string]>)[k]![1];

describe('[QA P9-51, P9-50] the last odd words', () => {
  it('"tomorrow" is the next day, never کل, which is yesterday too', () => {
    for (const k of ['close.unbilled_ok', 'close.fix.carry', 'close.carry_t']) {
      expect(desk(k), k).toContain('اگلے دن');
      expect(desk(k), k).not.toMatch(/(^|\s)کل(\s|$)/);
    }
  });
  it('a list read some time ago says so; a credit note is no credit; a void has one word', () => {
    expect(UR['billing.list.as_of']).toBe('{time} کا حال');
    expect(UR['billing.report.credits']).toBe('کریڈٹ نوٹ · {count}');
    expect(UR['billing.blocks.void_pending']).toContain('ووئڈ');
  });
  it('the Pass with nothing to give says it in Urdu', () => {
    expect(UR['kds.nothing_to_pull']).toBe('ابھی دینے کو کوئی کام نہیں');
  });
  it('a share of a dish has no English "of"', () => {
    const bare = (x: string) => shareWords(x).replace(/[\u2066-\u2069\u200e\u200f]/g, '');
    setLanguage('ur');
    try {
      expect(bare('½ of 1 × Naan')).toBe('1 × Naan کا ½');
      expect(bare('1/8 of 1 × Seekh, Share of 2 × Raita')).toBe('1 × Seekh کا 1/8، 2 × Raita کا ایک حصہ');
      expect(shareWords('2 × Leg of lamb')).toBe('2 × Leg of lamb');
    } finally {
      setLanguage('en');
    }
    expect(shareWords('½ of 1 × Naan')).toBe('½ of 1 × Naan');
  });
});
