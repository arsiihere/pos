import type { FastifyInstance, FastifyRequest } from 'fastify';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type pg from 'pg';
import { CLIENT_DIST_DIR, registerClientDist } from './lib/client-dist.js';
import type { CloudEnv } from './lib/env.js';
import type { Clock } from './lib/clock.js';
import type { IdGen } from './lib/ids.js';
import type { SecretGen } from './lib/secrets.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerJwt } from './plugins/jwt.js';
import { registerOwnerCredentials } from './plugins/owner-credentials.js';
import { registerBillingSettingsRoutes } from './modules/billing-settings/routes.js';
import { registerConfigSyncRoutes } from './modules/config-sync/routes.js';
import { registerFormRoutes } from './modules/forms/routes.js';
import { registerHealthRoutes } from './modules/health/routes.js';
import { registerHubRegistrationRoutes } from './modules/hub-registration/routes.js';
import { registerInventoryRoutes } from './modules/inventory/routes.js';
import { registerMenuPhotoRoutes } from './modules/menu-photos/routes.js';
import { registerRulesRoutes } from './modules/rules/routes.js';
import { registerTableQrRoutes } from './modules/table-qr/routes.js';
import { registerTypePriceRoutes } from './modules/type-prices/routes.js';
import { registerDeliverySettingsRoutes } from './modules/delivery-settings/routes.js';
import { registerDeliveryPriceRoutes } from './modules/delivery-prices/routes.js';
import { registerStockOrderingRoutes } from './modules/stock-ordering/routes.js';
import { registerStockMoneyRoutes } from './modules/stock-money/routes.js';
import { registerStockShortageRoutes } from './modules/stock-shortage/routes.js';
import { registerSupplierRoutes } from './modules/suppliers/routes.js';
import { registerMealPeopleRoutes } from './modules/meal-people/routes.js';
import { registerMenuVariantRoutes } from './modules/menu-variants/routes.js';
import { registerOwnerAuthRoutes } from './modules/owner-auth/routes.js';
import { registerOwnerDaysIngest } from './modules/owner-view/ingest.js';
import { registerOwnerViewReads } from './modules/owner-view/reads.js';
import { registerOwnerSyncReset } from './modules/owner-view/reset.js';
import { registerRecipeRoutes } from './modules/recipes/routes.js';
import { RelayMailbox } from './modules/rider-relay/mailbox.js';
import { registerRiderRelayRoutes } from './modules/rider-relay/routes.js';
import { registerRestaurantRoutes } from './modules/restaurant/routes.js';
import { registerStaffRolesRoutes } from './modules/staff-roles/routes.js';
import { registerTenantScope } from './plugins/tenant-scope.js';

const SECRET_HEADERS = ['authorization'] as const;

const SECRET_FIELDS = [
  'pin',
  'password',
  'registration_code',
  'refresh_token',
  'access_token',
  'branch_api_key',
  'current_password', // 01b §7.2
  'new_password',
] as const;

const HEADER_REDACT = new Set<string>(SECRET_HEADERS);

// Test-only seams (R6); production never sets them.
export interface CloudTestHooks {
  handlerStart?(route: string): void; // first line of a handler: tests reset pgCounter here (R9)
  afterTargetLock?(route: string): Promise<void>; // task 34
  afterReferenceLock?(route: string): Promise<void>; // task 34
  beforeBump?(): Promise<void>; // task 19
  beforeItemLock?(attempt: number): Promise<void>; // 01c task 13: §6.5 after the group locks, before the item lock (#120)
  beforePrune?(): Promise<void>; // task 15 (#122)
  afterTenantLock?(): Promise<void>; // 01b task 21: directoryWrite, right after tenants … FOR NO KEY UPDATE (#85)
  guardRead?(): Promise<void>; // 01b task 35: a rejection makes the JWT guard's owner-row read fail (#107)
  onVersionCompare?(entity: 'staff' | 'role' | 'responsibility', id: string, version: string): void; // 01b task 30 (#104)
  afterOwnerRowLock?(path: 'login' | 'refresh' | 'change' | 'reset'): Promise<void>; // 01b task 42: right after each owner-row lock (#74)
  afterStockItemLock?(route: string): Promise<void>; // 08a §10.3 (N-5, AD-1): right after the stock-item lock of the §6.3 PATCH and the §6.5–§6.7 POSTs
  afterRecipeLock?(route: string): Promise<void>; // 08b §6.4 / §10.4 (m-14): right after the recipe lock (kind 0.5) of the §6.4 draft save
  afterPublishLock?(route: string): Promise<void>; // 08b §6.5 / §6.6 (B-1, N-2): right after the publish lock (kind 0) of a publish or a restore
}

export interface CloudDeps {
  pool: pg.Pool;
  env: CloudEnv;
  clock: Clock;
  ids: IdGen;
  secrets: SecretGen;
  release: string; // 09 §6.2 C-3: the RELEASE sha12, 'dev' without a file
  logStream?: NodeJS.WritableStream;
  testHooks?: CloudTestHooks;
}

// 09 §6.1 C-1 / §1.5 S3: behind Caddy the app listens on loopback and the peer is always 127.0.0.1, so the
// client IP (owner-login limiter) comes from X-Forwarded-For. Trusted only when HOST is loopback.
function isLoopback(host: string | undefined): boolean {
  return host === '127.0.0.1' || host === '::1';
}

export function buildCloudServer(deps: CloudDeps): FastifyInstance {
  const app = Fastify({
    trustProxy: isLoopback(deps.env.HOST) ? 'loopback' : false,
    logger: {
      level: 'info',
      ...(deps.logStream !== undefined ? { stream: deps.logStream } : {}),
      redact: {
        paths: SECRET_FIELDS.flatMap((name) => [name, `*.${name}`, `*.*.${name}`]),
        censor: '[Redacted]',
      },
      serializers: {
        req(req: FastifyRequest) {
          return {
            method: req.method,
            url: req.url,
            headers: redactHeaders(req.headers),
          };
        },
      },
    },
    genReqId: () => deps.ids.next(),
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);
  registerJwt(app, deps.env.JWT_SECRET, deps.clock);
  registerOwnerCredentials(app, deps.pool);
  const relay = new RelayMailbox(deps.clock); // 12r RL-5: this process's memory only
  registerTenantScope(app, { pool: deps.pool, relay, ...(deps.testHooks !== undefined ? { testHooks: deps.testHooks } : {}) });
  registerHubRegistrationRoutes(app, deps);
  registerOwnerAuthRoutes(app, deps);
  registerHealthRoutes(app, deps);
  registerRestaurantRoutes(app, deps);
  registerConfigSyncRoutes(app, deps);
  registerStaffRolesRoutes(app, deps);
  registerMenuVariantRoutes(app, deps);
  registerInventoryRoutes(app, deps); // 08a §6.4–§6.7
  registerDeliveryPriceRoutes(app, deps); // 08 v1.4.9 §3.7
  registerStockShortageRoutes(app, deps); // 16 v0.2 K-9
  registerFormRoutes(app, deps); // 17 v0.4 §6
  registerStockMoneyRoutes(app, deps); // 15 v0.4 O-47
  registerRecipeRoutes(app, deps); // 08b §6
  registerMealPeopleRoutes(app, deps); // 08c §6.8 (C11a)
  registerSupplierRoutes(app, deps); // 14 v0.3 §3.8
  registerStockOrderingRoutes(app, deps); // 15 v0.3 O-1, O-3
  registerBillingSettingsRoutes(app, deps); // 05 row A-1 (4)
  registerMenuPhotoRoutes(app, deps); // 02q §5.4
  registerTableQrRoutes(app, deps); // 02q §6.6
  registerTypePriceRoutes(app, deps); // 20 §4
  registerRulesRoutes(app, deps); // 23 v0.2 §3
  registerDeliverySettingsRoutes(app, deps); // ⚠️ 12 v1.3 row A-1 (01a v2.21)
  registerOwnerDaysIngest(app, deps); // 07 §6.2, §7.3: its own plugin scope
  registerOwnerSyncReset(app, deps); // 07 §6.2: the default scope (C-14)
  registerOwnerViewReads(app, deps); // 07 §6.3: owner reads (JWT)
  registerRiderRelayRoutes(app, { relay }); // 12r §6.12
  // §7.1, S21: the built owner pages, static and without tenant scope.
  registerClientDist(app, { prefix: '/owner/', dir: CLIENT_DIST_DIR, routeConfig: { tenantScope: 'none' } });
  return app;
}

function redactHeaders(headers: FastifyRequest['headers']): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(headers)) {
    copy[name] = HEADER_REDACT.has(name) ? '[Redacted]' : value;
  }
  return copy;
}
