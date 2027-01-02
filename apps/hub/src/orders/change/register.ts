import { DomainError } from '@pos/domain';
import type { EngineState } from '@pos/engine';
import type { FastifyInstance } from 'fastify';
import { currentDirectory } from '../../auth/guards.js';
import { deviceProfile } from '../../auth/device-profile.js';
import { defineCommand, type CommandCtx } from '../../commands/registry.js';
import { commandRegistry } from '../../commands/route.js';
import { requireDeviceSession } from '../../queries/registry.js';
import type { HubDeps } from '../../server.js';
import { ChangeBody, ChangeOrderPayload } from './body.js';
import { changeOrder, previewChange } from './change.js';

/** free text never reaches the stored hash of the command (12 §6.1, as SubmitOrder) */
const TEXTS = ['to.delivery.customer_name', 'to.delivery.address_text', 'to.delivery.landmark', 'to.delivery.note'];

/** 21 §4: `ChangeOrder` and `POST /queries/order-change-preview`, a POST because names and addresses stand in its body. */
export function registerOrderChange(app: FastifyInstance, deps: HubDeps): void {
  const ready = () => deps.deliveryBillingReady?.() ?? true;
  commandRegistry(app).register(
    defineCommand({
      commandType: 'ChangeOrder',
      payloadSchema: ChangeOrderPayload,
      sessionKind: 'device',
      permission: 'change-order',
      queueable: false,
      hashOmit: TEXTS,
      handle(ctx, { seen, ...body }) {
        return { events: [], result: changeOrder(ctx, body, seen, ready) };
      },
    }),
  );

  app.post('/queries/order-change-preview', { config: { group: 'device' } }, async (request) => {
    requireDeviceSession(request, deps, false);
    const session = request.session!;
    const directory = currentDirectory(app).forSession(session, deviceProfile);
    const permission = session.staff_id === null ? null : directory.resolve(session.staff_id, 'change-order');
    if (permission?.grant !== 'allowed') throw new DomainError('PERMISSION_DENIED', { permission: 'change-order', grant: permission?.grant ?? 'not_granted' });
    const body = ChangeBody.safeParse(request.body);
    // never the received value: the body may hold a phone or an address
    if (!body.success) throw new DomainError('VALIDATION_FAILED', { issues: body.error.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.code })) });
    const provisioned = deps.config.provisioned;
    if (provisioned === undefined) throw new DomainError('HUB_NOT_PROVISIONED');
    const { result } = deps.writer.run((tx) => {
      const ctx: CommandCtx = {
        tx,
        state: tx.state as Readonly<EngineState>,
        clock: deps.clock,
        ids: deps.ids,
        secrets: deps.secrets,
        actor: { kind: session.kind, staffId: session.staff_id, stationId: session.station_id, sessionId: session.session_id, deviceId: request.device!.device_id, deviceType: request.device!.device_type },
        permission,
        branch: { tenantId: provisioned.tenant_id, branchId: provisioned.branch_id },
        directory,
        config: deps.config,
        queuedAt: null,
      };
      return previewChange(ctx, body.data, ready);
    });
    return { data: result };
  });
}
