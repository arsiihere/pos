import { randomBytes } from 'node:crypto';

export const now = (): number => Number(process.hrtime.bigint()) / 1e6;
export const sleep = (ms: number): Promise<void> => new Promise((ok) => void setTimeout(ok, ms));
export const newId = (): string => randomBytes(12).toString('hex');
export const count = (r: Record<string, number>, key: string): void => void (r[key] = (r[key] ?? 0) + 1);
/** round 2 decimals: the numbers travel between the processes */
export const round = (n: number): number => Math.round(n * 100) / 100;

/** Runs `f` every `ms` for `forMs`; one that is late does not wait for the one before. `f` gets the time since the start. */
export async function every(ms: number, forMs: number, f: (at: number) => void): Promise<void> {
  const start = now();
  for (let i = 0; i * ms < forMs; i += 1) {
    await sleep(Math.max(0, start + i * ms - now()));
    f(i * ms);
  }
  await sleep(Math.max(0, start + forMs - now()));
}

export interface Ports {
  staff: number;
  door: number;
  control: number;
  relay: number;
}
export interface Login {
  device_id: string;
  token: string;
  session: string;
  staff_id: string | null;
}
export interface Logins {
  waiters: Login[];
  cashier: Login;
  pass: Login;
  stations: Array<Login & { station_id: string }>;
}
