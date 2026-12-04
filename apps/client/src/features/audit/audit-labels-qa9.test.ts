import { describe, expect, it } from 'vitest';
import { differenceText, entryReasonText } from './labels';

// ⚠️ 05 v1.0.62 QA9-3 (R9-3, regression of R8-3): a signed-off cash difference reads Extra / Short, the amount, the
// reason and the note wherever it is listed after the answer — the activity log and the phone's Money trail, ONE helper.
describe('[05 v1.0.62 QA9-3 R9-3] differenceText — the one text of a signed-off difference', () => {
  it('Extra Rs 62 · Don’t know · the note; Short Rs 10 · Wrong change given; an older hub (no difference) as before', () => {
    expect(differenceText({ variance_minor: 6_200, reason_code: 'unknown', note_text: 'Recounted twice, still over' })).toBe('Extra Rs 62 · Don’t know · Recounted twice, still over');
    expect(differenceText({ variance_minor: -1_000, reason_code: 'change', note_text: null })).toBe('Short Rs 10 · Wrong change given');
    expect(differenceText({ variance_minor: -1_000, reason_code: null, note_text: null })).toBe('Short Rs 10');
  });
  it('the activity log\'s sign-off row reads it (was "approved" only)', () => {
    expect(entryReasonText({ action: 'shift_variance_signed_off', reason: null, note_text: null, difference: { variance_minor: 6_200, reason_code: 'unknown', note_text: 'Recounted' } })).toBe('Extra Rs 62 · Don’t know · Recounted');
    expect(entryReasonText({ action: 'shift_variance_signed_off', reason: null, note_text: null })).toBeNull();
  });
});
