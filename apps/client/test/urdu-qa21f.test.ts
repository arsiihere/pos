import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../src/i18n/en';
import { ur } from '../src/i18n/ur';

// ⚠️ 05 v1.0.83 QA21-F4 (QA21 follow-up 4): the remove dialog's QA21-9 text has Urdu that says the same — free and
// without approval only before the kitchen starts AND before the ticket prints, a void after that — and every Urdu
// string added in QA21 is listed for the owner's native check (docs/reviews/urdu-review-qa21.md).
describe('[05 v1.0.83 QA21-F4] QA21 Urdu', () => {
  it('remove.sub: the ticket (پرچی) and "after that it is a void" (ووئڈ), never the old "before the kitchen" only', () => {
    expect(en['remove.sub']).toContain('ticket prints');
    expect(ur['remove.sub']).toContain('پرچی');
    expect(ur['remove.sub']).toContain('ووئڈ');
    expect(ur['remove.sub']).not.toBe('صرف کچن شروع ہونے سے پہلے۔ مفت، منظوری نہیں۔');
  });

  it('the review export lists every Urdu key this follow-up added, with its English and Urdu', () => {
    const md = readFileSync(resolve(__dirname, '../../../docs/reviews/urdu-review-qa21.md'), 'utf8');
    for (const k of ['remove.sub', 'audit.range.business', 'audit.range.prev_business', 'alerts.today_business'] as const) {
      expect(md).toContain(`| \`${k}\` | ${en[k]} | ${ur[k]} |`);
    }
    expect(md).toContain('| `today.closed` |');
  });
});
