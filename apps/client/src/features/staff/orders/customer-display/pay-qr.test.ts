import { describe, expect, it } from 'vitest';
import { payQrDisplay, readDisplayMessage } from './channel';

// 05a v1.0.10 CD-1 (05 v1.0.41 DB-1): the customer display's `pay_qr` message and its builder.

const mode = { mode_id: 'ep', name: 'Easypaisa', qr: { url: '/assets/payment-qr/ep?v=abababababab', sha256: 'ab'.repeat(32) } };

describe('[05a v1.0.10 CD-1] pay_qr display message', () => {
  it('the builder carries the bill, the mode, the hub due and the QR url; a mode with no image builds none', () => {
    const msg = payQrDisplay({ bill_id: 'B1' }, mode, 504_000, 'en');
    expect(msg).toEqual({ v: 1, kind: 'pay_qr', bill_ref: { bill_id: 'B1' }, mode_id: 'ep', mode_name: 'Easypaisa', amount_minor: 504_000, qr_url: '/assets/payment-qr/ep?v=abababababab', lang: 'en' });
    expect(payQrDisplay({ bill_id: 'B1' }, { ...mode, qr: null }, 1, 'en')).toBeNull();
    expect(readDisplayMessage(msg)).toEqual(msg);
  });

  it('the reader refuses an extra key, an image off the hub route, a bad amount or bill ref', () => {
    const msg = payQrDisplay({ order_id: 'O1' }, mode, 100, 'ur')!;
    expect(readDisplayMessage({ ...msg, extra: 1 })).toBeNull();
    expect(readDisplayMessage({ ...msg, qr_url: 'https://evil.example/qr.png' })).toBeNull();
    expect(readDisplayMessage({ ...msg, qr_url: '/assets/payment-qr//evil.example' })).toBeNull();
    expect(readDisplayMessage({ ...msg, amount_minor: -1 })).toBeNull();
    expect(readDisplayMessage({ ...msg, bill_ref: { bill_id: 'B1', order_id: 'O1' } })).toBeNull();
    expect(readDisplayMessage({ ...msg, lang: 'fr' })).toBeNull();
  });
});
