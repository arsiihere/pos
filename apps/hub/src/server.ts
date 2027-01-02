/// <reference types="node" />
import { DomainError, statusOf, type ErrorCode } from '@pos/domain';
import type Database from 'better-sqlite3';
import Fastify, { type FastifyInstance, type FastifyRequest, LogController } from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import type { HubConfig } from './config/schema.js';
import type { Host } from './host/types.js';
import type { AuthGeneration } from './engine-host/auth-generation.js';
import { registerEngineHost } from './engine-host/index.js';
import { registerSlipNow } from './engine-host/kinds.js';
import { registerLineNames } from './kds/line-names.js';
import { registerOrderRules } from './sync/order-rules.js';
import type { EngineState } from '@pos/engine';
import type { StateHolder } from './engine-host/state-holder.js';
import type { Writer } from './engine-host/writer.js';
import type { Clock } from './lib/clock.js';
import type { IdGen } from './lib/ids.js';
import type { SecretGen } from './lib/secrets.js';
import { registerAlerts } from './alerts/index.js';
import { registerGuest } from './guest/index.js';
import { registerTables } from './tables/index.js';
import { registerCustomers } from './customers/index.js';
import { registerOrders } from './orders/index.js';
import { registerDeliveryCommands } from './delivery/commands/index.js';
import { registerDeliveryBoardFrames } from './delivery/board-frames.js';
import { registerDeliveryDayClose } from './delivery/day-close.js';
import { registerDoorPhotos } from './delivery/door-photos.js';
import { PhoneTrips } from './delivery/phone-trips.js';
import { registerDeliveryBoardQuery } from './delivery/queries/board.js';
import { registerRiderLiveQuery } from './delivery/queries/rider-live.js';
import { registerRiderTrailQueries } from './delivery/queries/rider-trail.js';
import { RiderPositions } from './delivery/track/live.js';
import { registerRiderTrack } from './delivery/track/route.js';
import { registerDoorPaymentsQuery } from './delivery/queries/door-payments.js';
import { registerMyTripsQuery } from './delivery/queries/my-trips.js';
import { registerRiderCashQuery } from './delivery/queries/rider-cash.js';
import { registerKds } from './kds/index.js';
import { registerPrint } from './print/index.js';
import { registerVoids } from './voids/index.js';
import { registerAudit } from './audit/index.js';
import { registerBilling } from './billing/index.js';
import { registerCostInputs } from './inventory/inputs.js';
import { registerCostOnBillClose } from './inventory/sale-cost/bill-close.js';
import { registerCostOnDayClose } from './inventory/sale-cost/day-close.js';
import { registerFoodCostQueries } from './inventory/queries/food-cost.js';
import { registerOwnerViewQueries } from './owner-view/queries.js';
import { registerReceiveGoods } from './inventory/commands/receive-goods.js';
import { registerPriceReceipt } from './inventory/commands/price-receipt.js';
import { registerReceiveTransfer } from './inventory/commands/receive-transfer.js';
import { registerRecordWaste } from './inventory/commands/record-waste.js';
import { registerRecordCount } from './inventory/commands/record-count.js';
import { registerReverseInventoryEntry } from './inventory/commands/reverse-inventory-entry.js';
import { registerCloseDailySheet } from './inventory/commands/close-daily-sheet.js';
import { registerSuppliers } from './suppliers/index.js';
import { registerPurchase } from './purchase/index.js';
import { registerForms } from './forms/index.js';
import { registerInventoryDayQuery } from './inventory/queries/inventory-day.js';
import { registerReceiptsQuery } from './inventory/queries/receipts.js';
import { registerDailySheetQueries } from './inventory/queries/daily-sheets.js';
import { registerAppUpdateRoutes } from './app-update/routes.js';
import { backupService, registerBackup } from './backup/service.js';
import { registerAdminBootstrapRoutes } from './auth/admin-bootstrap.js';
import { registerAdminRoutes } from './auth/admin-session.js';
import { loadDeviceProfiles, refreshDeviceProfilesAfter } from './auth/device-profile.js';
import { registerStaffSessionRoutes } from './auth/staff-session.js';
import { registerStationSessionRoutes } from './auth/station-session.js';
import { attachRouteGuards, swapDirectory, type RouteGroup } from './auth/guards.js';
import { registerPairPage } from './auth/pair-page.js';
import { registerPairRequestRoutes } from './auth/pair-requests.js';
import { registerHubConsoleRoute } from './auth/hub-console.js'; // 00 v1.21 HP-2
import { hostRefusedPage, notFoundPage, registerDeepLinks, wantsHtmlPage } from './admin/deep-links.js'; // 00 v1.21 HP-4
import { registerAddPrecookedStock } from './commands/add-precooked-stock.js';
import { registerApprovePairingRequest } from './commands/approve-pairing-request.js';
import { registerClearPinLockout } from './commands/clear-pin-lockout.js';
import { registerCloseBusinessDay } from './commands/close-business-day.js';
import { registerForceLogoutSession } from './commands/force-logout-session.js';
import { registerOpenBusinessDay } from './commands/open-business-day.js';
import { registerRevokeDevice } from './commands/revoke-device.js';
import { registerSetDeviceProfile } from './commands/set-device-profile.js';
import { registerSetItemAvailability } from './commands/set-item-availability.js';
import { registerSetPrecookedStock } from './commands/set-precooked-stock.js';
import { registerSetStationCapacity } from './commands/set-station-capacity.js';
import { registerSetStationPause } from './commands/set-station-pause.js';
import { registerCommandRoutes } from './commands/route.js';
import { hubTime } from './lib/hub-time.js';
import {
  ADMIN_KITCHEN_SCREENS_DIST_DIR,
  ADMIN_CUSTOMERS_DIST_DIR,
  ADMIN_TABLE_CARDS_DIST_DIR,
  ADMIN_FISCAL_DIST_DIR,
  ADMIN_FOOD_COST_DIST_DIR,
  ADMIN_OWNER_DIST_DIR,
  ADMIN_PRINTERS_DIST_DIR,
  CLIENT_DIST_DIR,
  KDS_DIST_DIR,
  registerClientDist,
  STAFF_CSP,
  STAFF_DIST_DIR,
} from './lib/client-dist.js';
import { registerAdminPage } from './admin/routes.js';
import { Semaphore } from './lib/semaphore.js';
import { registerMapRoutes } from './map/routes.js';
import { registerUiAssets } from './lib/ui-assets.js';
import { registerBranchConfigQuery } from './queries/branch-config.js';
import { registerConfigStatusQuery } from './queries/config-status.js';
import { registerDevicesQuery } from './queries/devices.js';
import { registerAdminSessionQuery } from './queries/admin-session.js';
import { registerQueryRoutes } from './queries/registry.js';
import { registerSessionQuery } from './queries/session.js';
import { registerActivityQuery } from './queries/activity.js';
import { registerSessionsQuery } from './queries/sessions.js';
import { registerStationsQuery } from './queries/stations.js';
import { registerStationsLiveQuery } from './queries/stations-live.js';
import { registerLockoutsQuery } from './queries/lockouts.js';
import { registerStaffQuery } from './queries/staff.js';
import { registerStaffRosterQuery } from './queries/staff-roster.js';
import { registerStockQuery } from './queries/stock.js';
import type { ProjectionRegistry } from './projections/registry.js';
import { httpConfigClient, type ConfigClient } from './sync/config-client.js';
import { noteClockSample } from './lifecycle/host-lifecycle.js';
import { registerHubAddress } from './lifecycle/hub-address.js';
import { registerKeyCard } from './backup/key-card.js';
import { registerRestoreConfirm } from './restore/confirm.js';
import { bindRestoreFollowUps, createRestoreFollowUps } from './restore/follow-ups.js';
import { httpOwnerSyncClient, type OwnerSyncClient } from './owner-view/cloud-client.js';
import { bindOwnerSync, createOwnerSync, registerOwnerSyncRoutes } from './owner-view/sync.js';
import { httpRelayClient } from './rider-relay/client.js';
import { bindRelayWorker, createRelayWorker } from './rider-relay/worker.js';
import { bindOwnerWorker, createOwnerWorker } from './owner-view/worker.js';
import { bindConfigPoller, createConfigPoller } from './sync/config-poller.js';
// §6.22: registers the station validator at module load, before the server listens.
import './sync/station-validator.js';
// §4.5: the restaurant event audiences, registered at module load.
import './ws/restaurant-audiences.js';
// 03a §6.4: the station-config event audiences, registered at module load.
import { registerEngineCatchUp } from './ws/engine-audiences.js';
import { registerRestaurantCatchUp } from './ws/restaurant-catch-up.js';
import { registerWs } from './ws/server.js';

const SECRET_HEADERS = [
  'authorization',
  'x-session-token',
  'x-admin-session',
  'x-admin-bootstrap',
  'x-poll-secret',
] as const;

const SECRET_FIELDS = [
  'pin',
  'password',
  'pairing_token',
  'registration_code',
  'refresh_token',
  'device_token',
  'session_token',
  'admin_session_token',
  'branch_api_key',
  'access_token',
  'backup_encryption_key',
  'bootstrap_token',
  'poll_secret',
  'delivery_token',
] as const;

export const REDACT_PATHS: string[] = [
  ...SECRET_HEADERS.map((name) => `req.headers["${name}"]`),
  ...SECRET_FIELDS.flatMap((name) => [name, `*.${name}`, `*.*.${name}`, `*.*.*.${name}`]),
];

const HEADER_REDACT = new Set<string>(SECRET_HEADERS);

export interface HubDeps {
  config: HubConfig;
  db: Database.Database;
  readDb: Database.Database;
  /** 07 §7.1 R6: a second read-only connection, used only by owner builds (so a build never holds readDb). */
  ownerReadDb: Database.Database;
  clock: Clock;
  ids: IdGen;
  secrets: SecretGen;
  writer: Writer;
  state: StateHolder<EngineState>;
  projections: ProjectionRegistry;
  authGeneration: AuthGeneration;
  ownIPv4: string[];
  /** 10 A1: every OS-specific behaviour (tests: FakeHost, A3) */
  host: Host;
  /** 10 A25: the running hub's config file, for Change settings' A9a write (boot sets it) */
  configPath?: string;
  /** 10 A9d: the running build's manifest `min_client_version`; absent in dev */
  manifestMinClientVersion?: string;
  logStream?: NodeJS.WritableStream;
  configClient?: ConfigClient;
  /** 07 §6.2: the cloud owner sync client (tests inject a fake). */
  ownerSyncClient?: OwnerSyncClient;
  /**
   * ⚠️ 12 v1.4 build gate (§11 task 7b); ⚠️ 12 v1.6 task 10: **flipped** — absent = on, so delivery is decided by the
   * branch's `delivery.enabled` alone; a hub (or a test) may still pass `() => false` to refuse `409 DELIVERY_DISABLED`.
   */
  deliveryBillingReady?: () => boolean;
  testHooks?: {
    betweenGuardAndWriter?: () => Promise<void>;
    betweenVerifyAndWriter?: () => Promise<void>;
    // 01d §3.5 (m11): between a tick's `due` and its writer.run (alerts/tick.ts)
    betweenDueAndRun?: (name: string) => Promise<void>;
  };
}

export interface BuildHubOptions {
  // Test harness only: boot() never sets it, so the production entry cannot register TestNoop & co.
  testCommands?: boolean;
}

// 05b H-1: the staff build each server loaded at start, read by boot's /health (as publisherFor reads the publisher).
const staffBuilds = new WeakMap<FastifyInstance, string | null>();
export function staffBuildFor(app: FastifyInstance): string | null {
  return staffBuilds.get(app) ?? null;
}

export function buildHubServer(deps: HubDeps, options: BuildHubOptions = {}): FastifyInstance {
  const app = Fastify({
    // 02b §6.14 / AD-26: eta-preview drafts ride in the GET query string; Node default 16 KB gives 431.
    http: { maxHeaderSize: 65_536 },
    logger: {
      level: 'info',
      stream: deps.logStream,
      redact: {
        paths: REDACT_PATHS.filter((path) => !path.startsWith('req.headers')),
        censor: '[Redacted]',
      },
      serializers: {
        req(req: FastifyRequest) {
          return {
            method: req.method,
            url: redactQueryToken(req.url),
            headers: redactHeaders(req.headers),
          };
        },
      },
    },
    genReqId: () => deps.ids.next(),
    logController: new LogController({ requestIdLogLabel: 'request_id' }),
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  installHubErrors(app);

  attachRouteGuards(app, {
    config: deps.config,
    ownIPv4: deps.ownIPv4,
    manifestMinClientVersion: deps.manifestMinClientVersion,
    db: deps.db,
    writer: deps.writer,
    clock: deps.clock,
    authGeneration: deps.authGeneration,
  });
  // 05a §4.2: the deviceProfile map, built here (after boot's catch-up) and rebuilt after device commits
  loadDeviceProfiles(deps.db);
  deps.writer.addAfterCommit(refreshDeviceProfilesAfter(deps.db));
  registerSlipNow(deps); // ⚠️ 03b v1.0.55 KR4-5: an open "Running late" reads its dish from the live state
  const stopOrderRules = registerOrderRules(app.log); // 23 v0.2 E-7, E-13
  app.addHook('onClose', async () => stopOrderRules());
  registerLineNames(deps); // ⚠️ 03b v1.0.55 KR4-6: before the hooks that read a name
  registerCommandRoutes(app, deps, options.testCommands === true);
  registerApprovePairingRequest(app, deps);
  registerAdminPage(app, deps);
  registerRevokeDevice(app);
  registerSetDeviceProfile(app, deps);
  registerForceLogoutSession(app);
  registerClearPinLockout(app);
  registerOpenBusinessDay(app);
  registerCloseBusinessDay(app);
  registerSetPrecookedStock(app);
  registerAddPrecookedStock(app);
  registerSetItemAvailability(app);
  registerSetStationCapacity(app);
  registerSetStationPause(app);
  registerPairPage(app);
  registerPairRequestRoutes(app, deps);
  registerHubConsoleRoute(app, deps); // 05a v1.0.14 HA-6
  registerDeepLinks(app); // 00 v1.21 HP-4
  registerQueryRoutes(app, deps);
  registerHubAddress(app, deps); // 10 A25: Change settings → hub address (query + command)
  registerKeyCard(app, deps); // 10 A23: print-key-card (direct LAN send, 03c P-1) + ConfirmKeyCard
  registerDevicesQuery(app);
  registerAdminSessionQuery(app); // 00 v1.21 HP-6
  registerSessionsQuery(app);
  registerStationsQuery(app);
  registerLockoutsQuery(app);
  registerStaffQuery(app);
  registerStaffRosterQuery(app, deps.clock);
  registerStockQuery(app, deps.clock);
  registerConfigStatusQuery(app, deps.config);
  registerBranchConfigQuery(app, deps.clock);
  registerStationsLiveQuery(app, deps.writer);
  // The catch-up parts read this server's clock; a closed server removes them.
  const stopCatchUp = registerRestaurantCatchUp(deps.clock);
  app.addHook('onClose', async () => stopCatchUp());
  const stopEngineCatchUp = registerEngineCatchUp(deps.clock);
  app.addHook('onClose', async () => stopEngineCatchUp());
  registerSessionQuery(app);
  registerActivityQuery(app); // ⚠️ 00 v1.14 M101 (owner 2026-11-28 Q8)
  const semaphores = {
    pin: new Semaphore(deps.config.auth.argon2_concurrency),
    admin: new Semaphore(deps.config.auth.admin_argon2_concurrency),
  };
  registerAdminRoutes(app, deps, semaphores);
  registerAdminBootstrapRoutes(app, deps, semaphores.admin);
  registerStaffSessionRoutes(app, deps, semaphores.pin);
  registerStationSessionRoutes(app, deps);
  registerWs(app, deps);
  registerAppUpdateRoutes(app, deps);
  registerAlerts(app, deps);
  registerTables(app, deps);
  registerGuest(app, deps); // 02q §3.2, §6.4
  registerOrders(app, deps);
  registerDeliveryCommands(app); // ⚠️ 12 v1.4 §6.1: the delivery commands
  registerDeliveryBoardQuery(app); // ⚠️ 12 v1.4 Q1 (task 8)
  const phones = new PhoneTrips(deps.clock.branchNow()); // 12r v0.10 RC-5: Q3 fills it, Q2 reads it
  registerRiderCashQuery(app, phones); // ⚠️ 12 v1.4 Q2 (task 10)
  registerMyTripsQuery(app, phones); // 12r v0.9 Q3
  registerDoorPhotos(app, deps); // 12r v0.10 §6.5: the picture of a door payment
  registerDoorPaymentsQuery(app); // 12r v0.10 §6.7a
  const positions = new RiderPositions(deps.readDb); // 12r v0.10 §3.10, §6.9 – §6.11: where the riders are and were
  registerRiderTrack(app, deps, positions);
  registerRiderLiveQuery(app, positions);
  registerRiderTrailQueries(app);
  registerDeliveryBoardFrames(app, deps); // ⚠️ 12 v1.4 §3.11 D3-M16: delivery_board_changed
  registerDeliveryDayClose(); // ⚠️ 12 v1.4 (03c P-1 (c)): unprinted rider slips cancelled at day close
  registerCustomers(app); // ⚠️ 13 v1.1 §6
  // 03b / 03c (G-7): each module's wiring entry; their lanes fill kds/lanes/*.ts and print/lanes/*.ts.
  registerKds(app, deps);
  registerPrint(app, deps);
  registerVoids(app, deps); // 04 §6.6
  registerAudit(app, deps); // 04 §6.6
  registerBilling(app, deps); // 05 §6.30
  registerCostInputs(app, deps); // 08 Part C C8: the module-08 CostInputs memo, warmed after each config apply
  registerCostOnBillClose(app); // 08 Part C §6.1 (05 Q-1, Q-2): the bill-close appender, after registerBilling; logger bound here (AD-17)
  registerCostOnDayClose(app); // 08 Part C §6.2, C3 (01a A-3, 08c AD-2): the day-close appender, after 05's (registerBilling)
  registerFoodCostQueries(app); // 08 Part C §6.5, §6.6 (00 H-1): GET /admin/queries/food-cost-days, food-cost-day
  registerOwnerViewQueries(app); // 07 §6.1: owner-days, owner-home, owner-sales, owner-leaks, owner-sync-status
  registerPriceReceipt(app); // 08 v1.4.8 E5-5
  registerReceiveGoods(app); registerReceiveTransfer(app); registerRecordWaste(app); // 08 Part D §6.1–§6.3 (08d h3): the moves
  registerRecordCount(app); // 08 Part D §6.4 RecordCount (08d h4)
  registerReverseInventoryEntry(app); // 08 Part D §6.5 ReverseInventoryEntry (08d h5)
  registerCloseDailySheet(app); // 08 Part D §6.7 CloseDailySheet (08d c1)
  registerInventoryDayQuery(app); // 08 Part D §6.6 day view (08d h6)
  registerReceiptsQuery(app); // 08 v1.4.8 E5-10
  registerSuppliers(app); // 14 v0.3
  registerPurchase(app, deps); // 15 v0.3
  registerForms(app); // 17 v0.4
  registerDailySheetQueries(app); // 08 Part D §6.8, §6.9 GET /queries/daily-sheets, daily-sheet (08d c2)
  registerUiAssets(app);
  // §7.1: the built /admin/stock page; no credentials, like 00's admin pages (M79).
  registerClientDist(app, { prefix: '/admin/stock/', dir: CLIENT_DIST_DIR, routeConfig: { group: 'admin-page' } });
  // 01d task 41: the staff entry, the same way. Its commands need the envelope ids, which no device route
  // returns, and its 12-hour times the hub clock (S47), so index.html carries them (proposed AD).
  const pageMeta = (): Record<string, string> | null => {
    const provisioned = deps.config.provisioned;
    if (provisioned === undefined) return null;
    const time = hubTime(deps.clock);
    return {
      'pos-tenant-id': provisioned.tenant_id,
      'pos-branch-id': provisioned.branch_id,
      'pos-branch-name': provisioned.branch_name,
      'pos-hub-now-ms': String(time.now_ms),
      'pos-hub-utc-offset-ms': String(time.utc_offset_ms),
    };
  };
  // 05b H-1 (M-13, O-17): /staff/ alone adds the build it loaded at start, so a tablet sees a new release.
  // ⚠️ 00 HPA v1.15 §8.2 (SW-1): and its kiosk service worker, filled with that build's files.
  let staffBuild: string | null = null;
  const staffMeta = (): Record<string, string> | null => {
    const meta = pageMeta();
    return meta === null || staffBuild === null ? meta : { ...meta, 'pos-staff-build': staffBuild };
  };
  registerMapRoutes(app, deps); // 12r v0.10 MP-1: /staff/map/city.pmtiles
  staffBuild = registerClientDist(app, { prefix: '/staff/', dir: STAFF_DIST_DIR, routeConfig: { group: 'admin-page' }, indexMeta: staffMeta, serviceWorker: 'sw.js', csp: STAFF_CSP }).indexSha256;
  staffBuilds.set(app, staffBuild);
  // 00 v1.9.2 §8.2 (Q-42): the 03b KDS entry, with the same page meta; it signs in as its station itself (M53).
  registerClientDist(app, { prefix: '/kds/', dir: KDS_DIST_DIR, routeConfig: { group: 'admin-page' }, indexMeta: pageMeta });
  // 00 v1.9.2 §8.2 (Q-43): the 03b / 03c admin entries, like /admin/stock/ (no meta, no credentials).
  registerClientDist(app, { prefix: '/admin/kitchen-screens/', dir: ADMIN_KITCHEN_SCREENS_DIST_DIR, routeConfig: { group: 'admin-page' } });
  registerClientDist(app, { prefix: '/admin/printers/', dir: ADMIN_PRINTERS_DIST_DIR, routeConfig: { group: 'admin-page' } });
  registerClientDist(app, { prefix: '/admin/fiscal/', dir: ADMIN_FISCAL_DIST_DIR, routeConfig: { group: 'admin-page' } });
  // 08c (00 row H-1): the Food cost page
  registerClientDist(app, { prefix: '/admin/food-cost/', dir: ADMIN_FOOD_COST_DIST_DIR, routeConfig: { group: 'admin-page' } });
  // 07 §8: the Owner view page
  registerClientDist(app, { prefix: '/admin/owner/', dir: ADMIN_OWNER_DIST_DIR, routeConfig: { group: 'admin-page' } });
  // ⚠️ 13 v1.1 row H-2 (00 HPA): the hub admin Backfill customers page
  registerClientDist(app, { prefix: '/admin/customers/backfill/', dir: ADMIN_CUSTOMERS_DIST_DIR, routeConfig: { group: 'admin-page' } });
  registerClientDist(app, { prefix: '/admin/table-cards/', dir: ADMIN_TABLE_CARDS_DIST_DIR, routeConfig: { group: 'admin-page' } }); // 02q R12-3
  installCors(app, deps.config.cors_origins);
  bindConfigPoller(
    app,
    createConfigPoller({
      config: deps.config,
      db: deps.db,
      writer: deps.writer,
      clock: deps.clock,
      client:
        deps.configClient ??
        // 10 A31: each poll's `Date` header / TLS date error feeds the clock watch
        httpConfigClient(deps.config.cloud_base_url, deps.config.provisioned?.branch_api_key ?? '', undefined, { onSample: noteClockSample }),
      setDirectory: (d) => {
        swapDirectory(app, d);
      },
      log: app.log,
    }),
  );
  // 07 §6.2: the owner sync (FIFO mutex + cloud client) and its reset route
  const ownerHttp = httpOwnerSyncClient(deps.config.cloud_base_url, deps.config.provisioned?.branch_api_key ?? '');
  const ownerSyncOf = createOwnerSync({ writer: deps.writer, clock: deps.clock, client: () => deps.ownerSyncClient ?? ownerHttp });
  bindOwnerSync(app, ownerSyncOf);
  // 07 §7.2: the owner worker (its 60 s timer starts at boot step 6, sync/boot-steps.ts)
  registerBackup(app, deps); // 10 A19–A22b: ledger, day-close hook, GET /backup/status; started at boot step 8
  bindOwnerWorker(
    app,
    createOwnerWorker({ db: deps.db, ownerReadDb: deps.ownerReadDb, clock: deps.clock, state: deps.state, sync: ownerSyncOf, log: app.log, lastBackupAt: () => backupService(app).lastBackupAt() }),
  );
  registerOwnerSyncRoutes(app);
  // 12r v0.10 RL-1: the riders' relay worker (its loop starts at boot step 6, sync/boot-steps.ts)
  bindRelayWorker(
    app,
    createRelayWorker({
      app,
      db: deps.db,
      clock: deps.clock,
      port: deps.config.http_port,
      client: httpRelayClient(deps.config.cloud_base_url, deps.config.provisioned?.branch_api_key ?? ''),
      log: app.log,
    }),
  );
  registerRestoreConfirm(app, deps); // 10 A24e: ConfirmRestore + the Confirm screen's facts
  // 10 A24e2: the follow-ups after a restore (07's reset, a backup pair), started at boot step 8
  bindRestoreFollowUps(
    app,
    createRestoreFollowUps({
      db: deps.db,
      branchId: deps.config.provisioned?.branch_id ?? 'branch-unset',
      reset: (actorId) => ownerSyncOf.reset({ reason: 'admin', actor_id: actorId, device_id: 'hub' }),
      backup: () => backupService(app).runNow(),
      log: app.log,
    }),
  );
  registerEngineHost(app, deps);
  return app;
}

const CORS_GROUPS = new Set<RouteGroup>(['device', 'device-session', 'pair', 'pair-request']);
const CORS_HEADERS = 'Authorization, X-Session-Token, X-Client-Version, X-Poll-Secret, Content-Type, X-Queued-At';
const CORS_METHODS = 'GET, POST';

function installCors(app: FastifyInstance, origins: readonly string[]): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.method !== 'OPTIONS' || !isCorsPath(request.url)) return;
    const origin = allowedOrigin(request, origins);
    if (origin === undefined) return;
    void reply.header('Access-Control-Allow-Origin', origin);
    void reply.header('Vary', 'Origin');
    void reply.header('Access-Control-Allow-Headers', CORS_HEADERS);
    void reply.header('Access-Control-Allow-Methods', CORS_METHODS);
    return reply.status(200).send({ data: {} });
  });

  app.addHook('onSend', async (request, reply) => {
    const group = request.routeOptions.config.group;
    if (group === undefined || !CORS_GROUPS.has(group)) return;
    const origin = allowedOrigin(request, origins);
    if (origin === undefined) return;
    void reply.header('Access-Control-Allow-Origin', origin);
    void reply.header('Vary', 'Origin');
  });
}

function isCorsPath(url: string): boolean {
  const path = url.split('?')[0] ?? url;
  if (path.startsWith('/admin') || path.startsWith('/setup')) return false;
  return (
    path === '/commands' ||
    path.startsWith('/commands/') ||
    path === '/queries' ||
    path.startsWith('/queries/') ||
    path === '/auth' ||
    path.startsWith('/auth/') ||
    path === '/pair' ||
    path.startsWith('/pair/')
  );
}

function allowedOrigin(request: FastifyRequest, origins: readonly string[]): string | undefined {
  const header = request.headers.origin;
  const origin = Array.isArray(header) ? header[0] : header;
  if (origin === undefined || !origins.includes(origin)) return undefined;
  return origin;
}

export function installHubErrors(app: FastifyInstance, notFound?: (request: FastifyRequest) => void): void {
  app.setNotFoundHandler((request, reply) => {
    if (notFound !== undefined) {
      notFound(request);
      return;
    }
    // ⚠️ 00 v1.21 HP-4: a browser navigation gets the HTML not-found page, never raw JSON
    if (wantsHtmlPage(request)) return reply.status(404).type('text/html; charset=utf-8').send(notFoundPage());
    return reply.status(404).send(errorBody('ROUTE_NOT_FOUND', 'ROUTE_NOT_FOUND', {}, String(request.id)));
  });

  app.setErrorHandler((error, request, reply) => {
    const requestId = String(request.id);
    if (error instanceof DomainError) {
      if (error.code === 'ROUTE_NOT_FOUND' && wantsHtmlPage(request)) return reply.status(404).type('text/html; charset=utf-8').send(notFoundPage());
      // QA R3-27 (HP-4): a browser page refused by the Host guard gets a human page; API paths keep the JSON error
      if (error.code === 'HOST_NOT_ALLOWED' && wantsHtmlPage(request)) {
        logRefusal(request, error.code, error.details);
        return reply.status(403).type('text/html; charset=utf-8').send(hostRefusedPage());
      }
      const status = statusOf(error.code);
      if (status < 500) logRefusal(request, error.code, error.details);
      const retryAfter = retryAfterHeader(status, error.details);
      if (retryAfter !== undefined) void reply.header('Retry-After', retryAfter);
      return reply.status(status).send(errorBody(error.code, error.message, error.details, requestId));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issues = error.validation.map((issue) => ({
        path: issue.instancePath.replace(/^\//, '').replaceAll('/', '.'),
        message: issue.message ?? 'invalid',
      }));
      logRefusal(request, 'VALIDATION_FAILED', { issues });
      return reply.status(400).send(errorBody('VALIDATION_FAILED', 'VALIDATION_FAILED', { issues }, requestId));
    }
    if (statusCodeOf(error) === 404) {
      if (wantsHtmlPage(request)) return reply.status(404).type('text/html; charset=utf-8').send(notFoundPage());
      return reply.status(404).send(errorBody('ROUTE_NOT_FOUND', 'ROUTE_NOT_FOUND', {}, requestId));
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send(errorBody('INTERNAL_ERROR', 'INTERNAL_ERROR', {}, requestId));
  });
}

/**
 * QA 2026-12-20 bug 5 (00 §6.1: `request_id` on every log line; 12 v1.3 / 13 v1.0 row H-1: no typed customer text in logs): a refused request logs
 * its code and, for a validation refusal, each field path with its reason token, so the hub log says why a 4xx
 * happened. Never `details` values or the body: a field's typed text (an address, a note) stays out.
 */
const REASON_TOKEN = /^[a-z_]{1,40}$/;
function logRefusal(request: FastifyRequest, code: string, details: unknown): void {
  const issues = (details as { issues?: unknown } | undefined)?.issues;
  const paths = Array.isArray(issues)
    ? issues.flatMap((i) => {
        const { path, message } = (i ?? {}) as { path?: unknown; message?: unknown };
        if (typeof path !== 'string') return [];
        return [typeof message === 'string' && REASON_TOKEN.test(message) ? `${path}:${message}` : path];
      })
    : undefined;
  request.log.info(paths === undefined ? { code } : { code, paths }, 'request refused');
}

function statusCodeOf(error: unknown): number | undefined {
  if (typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number') {
    return error.statusCode;
  }
  return undefined;
}

// ⚠️ Changed by 13 v1.0 (row H-1, HPA v1.23): a typed phone or search text (`phone`, `q`) never reaches the request log.
function redactQueryToken(url: string): string {
  // ⚠️ Changed by 12 v1.3 (row H-1): + draft (a delivery draft's address text in a query)
  return url.replace(/([?&](?:t|device_token|session_token|phone|q|draft)=)[^&]*/g, '$1[Redacted]');
}

function redactHeaders(headers: FastifyRequest['headers']): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(headers)) {
    copy[name] = HEADER_REDACT.has(name) ? '[Redacted]' : value;
  }
  return copy;
}

function retryAfterHeader(status: number, details: Record<string, unknown>): string | undefined {
  if (status !== 429 && status !== 503) return undefined;
  const ms = details.retry_after_ms;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return undefined;
  return String(Math.ceil(ms / 1000));
}

function errorBody(code: ErrorCode, message: string, details: Record<string, unknown>, requestId: string) {
  return { error: { code, message, details, request_id: requestId } };
}
