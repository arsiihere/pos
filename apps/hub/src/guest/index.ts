import { GUEST_ACTOR_ID } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { deviceProfile } from '../auth/device-profile.js';
import { currentDirectory } from '../auth/guards.js';
import type { HubDeps } from '../server.js';
import { registerCatchUp } from '../ws/catch-up.js';
import { loadDrawer } from '../print/picture.js';
import { httpConfigClient } from '../sync/config-client.js';
import { wsHubFor } from '../ws/server.js';
import './kinds.js';
import { registerCloseGuestCall } from './commands/close-call.js';
import { registerPhoneCommands } from './commands/phones.js';
import { registerTableCodeCommands } from './commands/table-codes.js';
import { buildGuestDoor } from './listener.js';
import { registerGuestQueries } from './queries.js';
import { registerTableCardsQuery } from './table-cards.js';
import { GuestService } from './service.js';
import { registerVisitFolds } from './visit-folds.js';

// 02q wiring. On the staff's server: the commands of §6.4 and the folds of V-9a, always. The guest door itself is a
// server of its own (§6.1), started by boot only where the installer has set it up.

const guests = new WeakMap<FastifyInstance, { service: GuestService; door: FastifyInstance | null }>();
export const guestServiceOf = (app: FastifyInstance): GuestService => guests.get(app)!.service;

export function registerGuest(app: FastifyInstance, deps: HubDeps): void {
  registerTableCodeCommands(app);
  registerCloseGuestCall(app);
  registerPhoneCommands(app, { removed: (visit_id) => guests.get(app)?.service.changed(visit_id) });
  const folds = registerVisitFolds(deps.writer, deps.db, (line) => app.log.error(line, 'guest visits: a fold failed'));
  const cloud = () => deps.configClient ?? httpConfigClient(deps.config.cloud_base_url, deps.config.provisioned?.branch_api_key ?? '');
  const service = new GuestService(deps, folds, app.log, () => currentDirectory(app).forSession({ staff_id: GUEST_ACTOR_ID, device_id: GUEST_ACTOR_ID, kind: GUEST_ACTOR_ID }, deviceProfile), (sha256) => cloud().fetchMedia?.(sha256) ?? Promise.resolve(null));
  registerGuestQueries(app, service);
  registerTableCardsQuery(app, deps.config.guest);
  service.onFloor((tables) => {
    const ws = wsHubFor(app);
    const staff = ws.connectedSessions().filter((c) => c.kind === 'staff').map((c) => c.sessionId);
    if (staff.length > 0) ws.sendToSessions(staff, { type: 'guests', tables });
  });
  const leaveCatchUp = registerCatchUp({ part: 'guests', appliesTo: (socket) => socket.kind === 'staff', build: () => (guests.get(app)?.door ? service.floor() : []) /* no door: nobody chooses, and nothing ends old visits */ });
  const guest: { service: GuestService; door: FastifyInstance | null } = { service, door: null };
  guests.set(app, guest);
  app.addHook('onClose', async () => {
    leaveCatchUp();
    service.stop();
    await guest.door?.close();
  });
}

/** §6.1: only with `guest.enabled` and an address this machine has. Null = no guest door, with the reason in the log. */
export async function startGuestDoor(app: FastifyInstance, deps: HubDeps): Promise<FastifyInstance | null> {
  const guest = deps.config.guest;
  if (guest?.enabled !== true) return null;
  if (!deps.ownIPv4.includes(guest.address)) {
    app.log.error({ guest_address: guest.address }, 'guest door: this machine does not have that address; it stays closed');
    return null;
  }
  const { service } = guests.get(app)!;
  const door = buildGuestDoor({ service, clock: deps.clock, ids: deps.ids, host: guest.port === 80 ? guest.address : `${guest.address}:${guest.port}`, log: app.log });
  try {
    await door.listen({ host: guest.address, port: guest.port });
  } catch (err) {
    // the restaurant works without it
    app.log.error({ err }, 'guest door: cannot listen; it stays closed');
    await door.close();
    return null;
  }
  try {
    loadDrawer();
  } catch (err) {
    // only the PDF needs it, and says so itself
    app.log.error({ err }, 'guest door: the PDF drawer does not load');
  }
  service.start();
  guests.get(app)!.door = door; // closed with the staff's server
  return door;
}
