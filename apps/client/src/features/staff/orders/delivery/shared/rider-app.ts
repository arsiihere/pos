import { useContext, useSyncExternalStore } from 'react';
import { ShellContext, type Shell } from '../../../shell/hooks';
import type { RiderCash } from '../cash/model';

// ⚠️ 12r v0.12 §3.1a SW-3, SW-4 (12-Q71): with the rider app off the counter's screens are 12 v1.7's. What was open when it
// went off keeps its own screen until it is done.

type Snapshot = ReturnType<Shell['config']['snapshot']>;

export const riderAppOn = (snapshot: Snapshot): boolean => snapshot?.delivery?.rider_app_enabled === true;

/** a door payment, a bag nobody answered, extra cash named for an order: the settle that knows them finishes them (the hub's `plain`) */
export const openFromApp = (r: Partial<Pick<RiderCash, 'came_back'>> & { deliveries: ReadonlyArray<Partial<RiderCash['deliveries'][number]>> }): boolean =>
  r.deliveries.some((d) => (d.door_payments?.length ?? 0) > 0 || (d.extra_minor ?? 0) > 0) || (r.came_back ?? []).some((c) => c.bag === 'waiting');

const never = () => () => {};

/** the switch as it stands now: a flip redraws the screen */
export const useRiderAppOf = (config: Shell['config'] | undefined): boolean => useSyncExternalStore(config?.subscribe ?? never, () => riderAppOn(config?.snapshot() ?? null));

/** outside the staff shell: off */
export const useRiderApp = (): boolean => useRiderAppOf(useContext(ShellContext)?.config);
