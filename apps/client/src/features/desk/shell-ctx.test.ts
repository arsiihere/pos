import { describe, expect, it } from 'vitest';
import { shiftSubOf } from './shell-ctx';

// 02b v1.0.37 SH-3 (build-shots A-13): the context slot's shift line — "Shift since {t} · drawer" from the own shift,
// "No shift open" only when the hub says there is none (404 SHIFT_NOT_FOUND); a read that fails (offline, 5xx) keeps
// the last known line.

const PKT = 5 * 3_600_000;
const opened = Date.UTC(2026, 10, 28, 7, 51); // 12:51 PM PKT

describe('[02b v1.0.37 SH-3] shift line of the context slot', () => {
  it('an open shift: "Shift since 12:51 PM · drawer"', () => {
    expect(shiftSubOf(null, { ok: true, data: { opened_at: opened } }, PKT)).toBe('Shift since 12:51 PM · drawer');
  });

  it('SHIFT_NOT_FOUND: "No shift open"', () => {
    expect(shiftSubOf('Shift since 12:51 PM · drawer', { ok: false, error: { kind: 'api', status: 404, code: 'SHIFT_NOT_FOUND', details: {} } }, PKT)).toBe('No shift open');
  });

  it('offline (A-13) or a failed read: the last known line stays; none known yet → nothing claimed', () => {
    const last = 'Shift since 12:51 PM · drawer';
    expect(shiftSubOf(last, { ok: false, error: { kind: 'network' } }, PKT)).toBe(last);
    expect(shiftSubOf(last, { ok: false, error: { kind: 'api', status: 500, code: 'INTERNAL', details: {} } }, PKT)).toBe(last);
    expect(shiftSubOf(null, { ok: false, error: { kind: 'network' } }, PKT)).toBeNull();
  });
});
