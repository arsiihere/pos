// S35 f keeps node:* out of the browser code; this test reads the Urdu table from disk to walk every template
/* eslint-disable no-restricted-imports */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
/* eslint-enable no-restricted-imports */
import { afterEach, describe, expect, it } from 'vitest';
import { fill } from './en';
import { setLanguage, t } from './index';

// ⚠️ 05 v1.0.80 QA19-17 (counter part): English on the Urdu counter — "Mark T4 + T5 clean? The table becomes free." and
// "Printed on Counter printer" — and a count beside a table name read as one number: "3 served to Family 1" as
// "Family 13", 2 to T2 as "T22". The table comes first, then "·", then the count in its own isolate.

afterEach(() => setLanguage('en'));
const UR = readFileSync(join(__dirname, 'ur.ts'), 'utf8');
const FSI = '⁨';
const PDI = '⁩';

describe('[05 v1.0.80 QA19-17] the Urdu counter', () => {
  it('the clean dialog and the receipt\'s printer line are Urdu', () => {
    setLanguage('ur');
    expect(fill(t('clean.title'), { table: 'T4 + T5' })).toBe(`کیا ${FSI}T4 + T5${PDI} صاف ہو گئی؟`);
    expect(t('clean.body')).toBe('میز خالی ہو جائے گی۔');
    expect(fill(t('clean.anyway_body'), { table: 'T4' })).toBe(`پھر بھی صاف کریں؟ اس کا آرڈر اس کی سکرین پر ڈرافٹ رہے گا۔ ${FSI}T4${PDI} خالی ہو جائے گی۔`);
    expect(fill(t('billing.print.printed'), { printer: 'Counter printer' })).toBe(`${FSI}Counter printer${PDI} پر پرنٹ ہو گیا`);
  });

  it('a count never touches a table name: "Family 1 · 3 دے دیے", "T2 · 2 دے دیے"', () => {
    setLanguage('ur');
    expect(fill(t('dn.sv.done'), { n: '3', c: 'Family 1' })).toBe(`${FSI}Family 1${PDI} · ${FSI}3${PDI} دے دیے`);
    expect(fill(t('dn.sv.done'), { n: '2', c: 'T2' })).toBe(`${FSI}T2${PDI} · ${FSI}2${PDI} دے دیے`);
    expect(fill(t('dn.sv.all'), { n: '3', c: 'Family 1' })).toBe(`${FSI}Family 1${PDI} · سب ${FSI}3${PDI} دے دیے`);
    expect(fill(t('lock.released_ttl'), { n: '5', table: 'T2' })).toBe(`آپ کی میز ${FSI}T2${PDI} · ${FSI}5${PDI} منٹ کچھ نہ کرنے پر چھوٹ گئی`);
  });

  it('no Urdu template puts a count beside a table name with only a space between', () => {
    const joined: string[] = [];
    for (const m of UR.matchAll(/^\s*'([^']+)':\s*'([^']*)'/gm)) {
      if (/\{(c|table|identifier|token|code|bill|tables)\}\s*\{(n|count|qty|units|dishes)\}|\{(n|count|qty|units|dishes)\}\s*\{(c|table|identifier|token|code|bill|tables)\}/.test(m[2]!)) joined.push(m[1]!);
    }
    expect(joined).toEqual([]);
  });
});
