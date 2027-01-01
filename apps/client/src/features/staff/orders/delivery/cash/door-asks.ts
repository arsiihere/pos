import { useSyncExternalStore } from 'react';

// 12r v0.12 §3.7a second round (QA R-25): the returns this device asked a manager for, until their answer is seen. The device
// keeps the request id and the person who asked, nothing else: no name, no number, no amount. What the answer says is read from
// the hub (`PrintDoorReturnSlip`). `tab` + `at` = the page that handles the answer, so two pages do not both print.

const KEY = 'pos-door-asks';
/** a page that says nothing for this long is gone; a page in the background is woken once a minute */
export const CLAIM_MS = 90_000;

interface Kept {
  alert_id: string;
  staff_id: string;
  tab?: string;
  at?: number;
}
export interface Said {
  alert_id: string;
  staff_id: string;
  tone: 'ok' | 'warn';
  text: string;
  slip: 'printed' | 'none' | null;
}
export interface Waiting {
  alert_id: string;
  staff_id: string;
  label: string;
  waiting_for: string[];
}
/** what only this page knows, and forgets with a reload: which payment it is about, and the customer's name */
export interface About {
  id: string | null;
  title: string | null;
  customer: string | null;
  /** what she typed for a payment nobody recorded: the list has no row of it yet */
  minor?: number | null;
}

let memory: Kept[] = []; // where the page may not store
let tab = String(Math.random());
let said: Said[] = [];
let waiting: Waiting[] = [];
let lists = 0;
const about = new Map<string, About>();
const listeners = new Set<() => void>();
let view = { said, waiting, lists };
function changed(): void {
  view = { said, waiting, lists };
  for (const l of [...listeners]) l();
}

function read(): Kept[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x: Partial<Kept> | null): x is Kept => typeof x?.alert_id === 'string' && typeof x.staff_id === 'string') : [];
  } catch {
    return memory;
  }
}
function write(all: Kept[]): void {
  memory = all;
  try {
    if (all.length === 0) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // no storage on this page: the answer is still heard until a reload
  }
}

export const doorAsks = {
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  view: () => view,
  of: (staff_id: string): string[] => read().flatMap((x) => (x.staff_id === staff_id ? [x.alert_id] : [])),
  add(w: Waiting, of: About): void {
    // QA R-23: the no to the ask before this one is over; a yes stays, its cash is out
    const over = new Set(said.filter((x) => x.tone !== 'ok' && of.id !== null && about.get(x.alert_id)?.id === of.id).map((x) => x.alert_id));
    write([...read().filter((x) => x.alert_id !== w.alert_id && !over.has(x.alert_id)), { alert_id: w.alert_id, staff_id: w.staff_id }]);
    about.set(w.alert_id, of);
    waiting = [...waiting.filter((x) => x.alert_id !== w.alert_id), w];
    said = said.filter((x) => !over.has(x.alert_id));
    changed();
  },
  about: (alert_id: string): About | undefined => about.get(alert_id),
  /** taken back, or she tapped OK */
  forget(alert_id: string): void {
    write(read().filter((x) => x.alert_id !== alert_id));
    said = said.filter((x) => x.alert_id !== alert_id);
    waiting = waiting.filter((x) => x.alert_id !== alert_id);
    changed();
  },
  /** her open requests, as the hub has them now */
  waits(staff_id: string, now: Waiting[]): void {
    waiting = [...waiting.filter((x) => x.staff_id !== staff_id), ...now];
    changed();
  },
  /** this page handles the answer; false = another open page does, or it is over */
  claim(alert_id: string): boolean {
    const all = read();
    const mine = all.find((x) => x.alert_id === alert_id);
    if (mine === undefined || (mine.tab !== undefined && mine.tab !== tab && Date.now() - (mine.at ?? 0) < CLAIM_MS)) return false;
    write(all.map((x) => (x === mine ? { ...x, tab, at: Date.now() } : x)));
    return true;
  },
  /** one request, or all of this page (it closes) */
  release(alert_id?: string): void {
    write(read().map((x) => (x.tab === tab && (alert_id === undefined || x.alert_id === alert_id) ? { alert_id: x.alert_id, staff_id: x.staff_id } : x)));
  },
  say(s: Said): void {
    said = [s, ...said.filter((x) => x.alert_id !== s.alert_id)];
    waiting = waiting.filter((x) => x.alert_id !== s.alert_id);
    changed();
  },
  /** the list is open: it shows the answers itself, and needs her open requests */
  listOpen(): () => void {
    lists += 1;
    changed();
    return () => {
      lists -= 1;
      changed();
    };
  },
  /** another page of this device changed what is kept */
  changed,
  /** a page that was just loaded (tests) */
  reload(): void {
    [tab, said, waiting, lists] = [String(Math.random()), [], [], 0];
    about.clear();
    doorAsks.busy.clear();
    changed();
  },
  /** answers this page is reading now */
  busy: new Set<string>(),
  KEY,
};

export const useDoorAsks = () => useSyncExternalStore(doorAsks.subscribe, doorAsks.view);
