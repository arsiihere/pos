import { describe, expect, it } from 'vitest';
import { isPrintableText } from './printable';

describe('[12 v1.5 DR-10] isPrintableText', () => {
  it('ASCII letters, digits, space and the listed marks pass; Urdu, emoji, tab and other marks fail', () => {
    for (const ok of ['House 12, Street 4', 'Flat #3-B / Block (C)', "Ahmed's \"gate\": 2; near mosque.", '']) expect(isPrintableText(ok), ok).toBe(true);
    for (const bad of ['گلبرگ', 'House 12 گلبرگ', 'Café', 'gate\t2', 'price @ 5', 'House 1 🙂', 'a_b']) expect(isPrintableText(bad), bad).toBe(false);
  });
});
