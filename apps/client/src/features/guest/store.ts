// 02q §8.1: what the phone keeps. Private mode or blocked storage: the page works, it only forgets on a reload.

import { hubNow } from './api';
import type { Lang } from './text';

const memory = new Map<string, string>();
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
function write(key: string, value: string | null): void {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // memory has it
  }
}
/** K-4: a paid visit whose bill can still be read */
export interface OldBill {
  token: string;
  table: string;
  /** when to ask the hub whether it still shows it (V-3); by the hub's clock */
  look_at?: number;
}
const MAX_OLD = 5;
let onBills: () => void = () => undefined;
const writeBills = (bills: OldBill[]) => {
  write('qr:bills', JSON.stringify(bills));
  onBills();
};
const tables = (): Array<[token: string, name: string]> => {
  try {
    const kept = JSON.parse(read('qr:tables') ?? '[]') as Array<[string, string]>;
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
};
export const store = {
  oldBills: (): OldBill[] => {
    try {
      const kept = JSON.parse(read('qr:bills') ?? '[]') as OldBill[];
      return Array.isArray(kept) ? kept.filter((b) => typeof b?.token === 'string' && typeof b.table === 'string') : [];
    } catch {
      return [];
    }
  },
  keepBill: ({ token, table, look_at }: { token: string } & Partial<OldBill>) => {
    const old = store.oldBills();
    const at = table ?? tables().find(([t]) => t === token)?.[1] ?? old.find((x) => x.token === token)?.table ?? '';
    writeBills([{ token, table: at, look_at: look_at ?? hubNow() + 10 * 60_000 }, ...old.filter((x) => x.token !== token)].slice(0, MAX_OLD));
  },
  lookAgain: (token: string, look_at: number) => writeBills(store.oldBills().map((x) => (x.token === token ? { ...x, look_at } : x))),
  /** the page shows them on every screen, whenever one is kept */
  watchBills: (on: () => void) => {
    onBills = on;
    return () => void (onBills = () => undefined);
  },
  /** the hub no longer shows it */
  dropBill: (token: string) => writeBills(store.oldBills().filter((x) => x.token !== token)),
  /** QA P8-4: each visit's own table: two tabs of one phone may sit at two */
  setTable: (token: string, name: string) => {
    const all = tables();
    if (all.find(([t]) => t === token)?.[1] !== name) write('qr:tables', JSON.stringify([[token, name], ...all.filter(([t]) => t !== token)].slice(0, 2 * MAX_OLD)));
  },
  token: () => read('qr:token'),
  setToken: (token: string | null) => write('qr:token', token),
  /** the token of a join that has no answer yet; kept until one comes */
  nextToken: (): string => {
    const kept = read('qr:next');
    if (kept !== null) return kept;
    const made = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    write('qr:next', made);
    return made;
  },
  joined: (token: string) => {
    write('qr:token', token);
    write('qr:next', null);
  },
  /** another tab may have moved on to a new visit: its token stays */
  dead: (token: string) => {
    if (read('qr:token') === token) write('qr:token', null);
  },
  /** G-2: what this visit said no to; another visit's is forgotten */
  refused: (token: string): string[] => {
    const [of, ...ids] = (read('qr:no') ?? '').split(' ');
    return of === token ? ids : [];
  },
  refuse: (token: string, item_id: string) => write('qr:no', [token, ...store.refused(token), item_id].join(' ')),
  name: () => read('qr:name') ?? '',
  setName: (name: string) => write('qr:name', name),
  lang: (): Lang => {
    const kept = read('qr:lang');
    return kept === 'en' || kept === 'ur' ? kept : navigator.language.toLowerCase().startsWith('ur') ? 'ur' : 'en';
  },
  setLang: (lang: Lang) => write('qr:lang', lang),
  forget: () => memory.clear(),
};
