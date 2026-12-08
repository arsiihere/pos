import { describe, expect, it } from 'vitest';
import { billCodeOf, parseBillCode } from './bill-code.js';

describe('[05 v1.0.41 DB-14] bill code', () => {
  it('dine-in = S + the last 8 of the seating id; key bill = K + the last 8 of the root order id', () => {
    expect(billCodeOf({ seating_id: '01JBF3Q90A1B2C3D4E5F6G7H8M' })).toBe('POSB:S5F6G7H8M');
    expect(billCodeOf({ order_id: '01JBF3Q90A1B2C3D4E5F6G7H8K' })).toBe('POSB:K5F6G7H8K');
  });
  it('upper-cases short ids', () => {
    expect(billCodeOf({ seating_id: 'seat1' })).toBe('POSB:SSEAT1');
  });
  it('parses a scanned code: prefix optional, case-insensitive, trimmed', () => {
    expect(parseBillCode(' posb:sf6g7h8m\n')).toEqual({ kind: 'seating', suffix: 'F6G7H8M' });
    expect(parseBillCode('KF6G7H8K')).toEqual({ kind: 'key', suffix: 'F6G7H8K' });
  });
  it('refuses a malformed code', () => {
    expect(parseBillCode('')).toBeNull();
    expect(parseBillCode('POSB:')).toBeNull();
    expect(parseBillCode('POSB:X12345678')).toBeNull();
    expect(parseBillCode('POSB:S123456789')).toBeNull();
    expect(parseBillCode('POSB:S12 34')).toBeNull();
  });
});
