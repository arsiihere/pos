// ⚠️ 05 v1.0.41 DB-1 / 05a v1.0.10 CD-2 (owner 2026-11-29 DESK-BUILD, R1): `GET /assets/payment-qr/:mode_id` — the
// owner's static QR image of an active payment mode, from the branch config's `billing` key (0 statements). Readable by
// any device of the branch (the `device` route group: a paired device token — a staff tablet, a kiosk with or without
// a person signed in, or a display): the image is the restaurant's public payment QR. Unknown / inactive mode or no
// image → 404 PAYMENT_MODE_NOT_FOUND. `?v=` (the sha256's first 12) only busts the cache; any value serves the image.
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { branchConfig } from '../sync/branch-config-holder.js';
import { qrImageOf } from './queries/desk-money.js';

const Params = z.object({ mode_id: z.string().min(1) });

/** sha256 → decoded bytes (the snapshot holds base64; an image changes only with its hash). */
const decoded = new Map<string, Buffer>();

export function registerPaymentQrAsset(app: FastifyInstance): void {
  app.get('/assets/payment-qr/:mode_id', { config: { group: 'device' } }, async (request, reply) => {
    const parsed = Params.safeParse(request.params);
    const config = branchConfig();
    const mode_id = parsed.success ? parsed.data.mode_id : '';
    const image = config === null || !parsed.success ? null : qrImageOf(config, mode_id);
    if (image === null) throw new DomainError('PAYMENT_MODE_NOT_FOUND', { mode_id });
    let bytes = decoded.get(image.sha256);
    if (bytes === undefined) {
      bytes = Buffer.from(image.data_base64, 'base64');
      if (decoded.size > 32) decoded.clear();
      decoded.set(image.sha256, bytes);
    }
    return reply.type(image.content_type).header('cache-control', 'private, max-age=86400').send(bytes);
  });
}
