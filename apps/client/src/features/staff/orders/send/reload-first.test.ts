import { describe, expect, it } from 'vitest';
import { aBranchConfig } from '@pos/events/testing';
import { errorKey } from '../../../../i18n/en';
import { t } from '../../../../i18n';
import { refusalText } from './send';

// ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22 MAJOR): a Send on a page on an old build is refused on the device and
// says so — never a silent no-op, never "Not sent — something else"
describe('[12 v1.6 D-18] Send while the page is on an old build', () => {
  it('the toast says "Reload first"', () => {
    const outcome = { kind: 'refused' as const, error: { kind: 'api' as const, status: 0, code: 'CLIENT_RELOAD_REQUIRED', details: { local: true } } };
    expect(refusalText(aBranchConfig(), outcome)).toBe('Reload first — a new version is on the hub');
  });
  it('every errors.* reader (the pay panel, the desk, the KDS row) says it too', () => {
    expect(t(errorKey('CLIENT_RELOAD_REQUIRED'))).toBe('Reload first — a new version is on the hub');
  });
});
