import { DomainError } from '@pos/domain';
import { RELAY_HUB_BATCH, RELAY_MESSAGE_LIMIT, RelayHubRequest, RelayPhoneRequest, type RelayHubAnswer, type RelayPhoneAnswer } from '@pos/events';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { RelayMailbox } from './mailbox.js';

// 12r v0.9 §6.12: the two relay calls. Both guards run in onRequest, so a stranger's body is never read. `logLevel` keeps
// the request lines of these routes out of the log (row Y-1); nothing here logs a message (§7).
// RL-8 (`rider_online_enabled`) needs no check here: with it off the hub never asks (RL-1), so there is no token list and
// every phone gets 401.

const SWEEP_MS = 60_000;
/** 50 full answers, and Fastify's default 1 MiB for the acks and the token list. */
const HUB_BODY_LIMIT = RELAY_HUB_BATCH * RELAY_MESSAGE_LIMIT + 1_048_576;

export function registerRiderRelayRoutes(app: FastifyInstance, deps: { relay: RelayMailbox }): void {
  const { relay } = deps;
  const typed = app.withTypeProvider<ZodTypeProvider>();
  typed.post(
    '/v1/rider-relay/phone',
    {
      config: { tenantScope: 'relay-token', tenantGuardHook: 'onRequest' },
      bodyLimit: RELAY_MESSAGE_LIMIT,
      logLevel: 'warn',
      schema: { body: RelayPhoneRequest },
    },
    async (request): Promise<{ data: RelayPhoneAnswer }> => {
      if (request.relayPhone === undefined) throw new DomainError('RELAY_TOKEN_INVALID');
      return { data: { down: relay.phoneCall(request.relayPhone, request.body) } };
    },
  );
  typed.post(
    '/v1/rider-relay/hub',
    {
      config: { tenantScope: 'branch-key', tenantGuardHook: 'onRequest' },
      bodyLimit: HUB_BODY_LIMIT,
      logLevel: 'warn',
      schema: { body: RelayHubRequest },
    },
    async (request): Promise<{ data: RelayHubAnswer }> => {
      if (request.tenant === undefined) throw new DomainError('BRANCH_API_KEY_INVALID');
      return { data: relay.hubCall(request.tenant.tenantId, request.tenant.branchIds[0]!, request.body) };
    },
  );

  const timer = setInterval(() => relay.sweep(), SWEEP_MS);
  timer.unref?.();
  app.addHook('onClose', async () => clearInterval(timer));
}
