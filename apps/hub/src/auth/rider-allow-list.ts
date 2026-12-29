// 12r v0.9 §3.3 RP-4 (row H-2): the only routes, queries and commands a `rider` device may call. One list, read by the
// device guard (`requireDevice`), which every device and admin route passes, so a new route is closed to rider phones
// until it is named here. Each entry joins in the step that builds it (§11.1). A leaf: imports nothing of the hub.
// `/health` and `/pair/requests` have no device guard; `/ws` refuses a rider device itself (ws/server.ts).

const RIDER_ROUTES: ReadonlySet<string> = new Set([
  'POST /auth/pin',
  'POST /auth/logout',
  'GET /queries/:resource',
  'POST /commands/:name',
  'GET /app/android/latest',
  'GET /app/android/:file',
  'POST /delivery/door-payments/:id/photo',
  'POST /delivery/track',
]);

const RIDER_QUERIES: ReadonlySet<string> = new Set(['staff-roster', 'my-trips']);

const RIDER_COMMANDS: ReadonlySet<string> = new Set(['mark-delivery-delivered', 'mark-delivery-came-back', 'record-door-payment']);

export function riderMayCall(method: string, routeUrl: string | undefined, params: unknown): boolean {
  if (routeUrl === undefined || !RIDER_ROUTES.has(`${method} ${routeUrl}`)) return false;
  const named = params as { resource?: string; name?: string };
  if (routeUrl === '/queries/:resource') return RIDER_QUERIES.has(named.resource ?? '');
  if (routeUrl === '/commands/:name') return RIDER_COMMANDS.has(named.name ?? '');
  return true;
}
