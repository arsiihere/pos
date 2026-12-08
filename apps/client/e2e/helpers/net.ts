import type { BrowserContext, Request, Route, WebSocketRoute } from '@playwright/test';

// ⚠️ 00 v1.16 §8.7 (QA14 NET, task 0): the network test helper for e2e — a flaky restaurant Wi-Fi on one device (one
// browser context: every tab of it, and a tab closed and opened again keeps its IndexedDB). Install it BEFORE the first
// page loads (the hub socket is routed through it from the start):
//
//   const net = await netOf(context);
//   const slow = await net.slow('/queries/bill?', 4_000, { times: 1 }); // the next bill read waits 4 s before it leaves
//   await net.dropReply('/commands/submit-order');                     // the hub runs it; the reply never comes back
//   const hold = await net.hang('/queries/shift');                     // held until hold.release() (a stuck tunnel)
//   await net.staleLate('/queries/table-map', 3_000);                  // read now, delivered 3 s later (a stale reply)
//   await net.cut(); … await net.restore();                            // the device off the network (HTTP + socket)
//   net.counts();                                                      // requests per path since install / reset()
//
// A rule matches a request whose URL contains `match` (a string) or passes `match` (a predicate); the first rule with
// times left wins, the others pass through untouched. `times` defaults to every request until the rule is removed.

export type Match = string | ((url: URL, request: Request) => boolean);

export interface Rule {
  /** stop applying the rule (a held request is let go: `hang` delivers what it holds) */
  remove(): Promise<void>;
  /** how many requests the rule took */
  hits(): number;
}

export interface HeldRule extends Rule {
  /** deliver every held reply now (and stop holding new ones) */
  release(): Promise<void>;
  /** how many requests are held right now */
  held(): number;
}

export interface Net {
  /** the request waits `ms` before it leaves for the hub (a slow link) */
  slow(match: Match, ms: number, o?: { times?: number }): Promise<Rule>;
  /** the request reaches the hub (it runs), the reply is lost on the way back */
  dropReply(match: Match, o?: { times?: number }): Promise<Rule>;
  /** the request is held (never sent) until `release()` — then it goes to the hub and its reply comes back */
  hang(match: Match, o?: { times?: number }): Promise<HeldRule>;
  /** the hub answers at once; the reply reaches the page `ms` later (an older answer landing after a newer one) */
  staleLate(match: Match, ms: number, o?: { times?: number }): Promise<Rule>;
  /** the device leaves the network: every request fails, the hub socket closes and cannot reopen */
  cut(): Promise<void>;
  /** back on the network (the page's own reconnect opens the socket again) */
  restore(): Promise<void>;
  isCut(): boolean;
  /** requests per path (no query string) since install or the last reset(); `/ws` counts socket opens */
  counts(): Record<string, number>;
  /** start counting again */
  resetCounts(): void;
  /** live hub sockets (routed) */
  sockets(): number;
  dispose(): Promise<void>;
}

type Kind = 'slow' | 'drop' | 'hang' | 'late';

interface Entry {
  kind: Kind;
  match: Match;
  ms: number;
  left: number;
  hits: number;
  on: boolean;
  held: Array<() => Promise<void>>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const matches = (m: Match, request: Request): boolean => {
  const url = new URL(request.url());
  return typeof m === 'string' ? url.pathname.includes(m) || (url.pathname + url.search).includes(m) : m(url, request);
};

/** a route already handled (the page aborted it, the context closed) throws: nothing more to do */
const quietly = async (fn: () => Promise<unknown>): Promise<void> => {
  try {
    await fn();
  } catch {
    /* the request is gone */
  }
};

export async function netOf(context: BrowserContext): Promise<Net> {
  const rules: Entry[] = [];
  const sockets = new Set<WebSocketRoute>();
  const counted = new Map<string, number>();
  let cut = false;

  const count = (path: string) => counted.set(path, (counted.get(path) ?? 0) + 1);

  const handler = async (route: Route, request: Request): Promise<void> => {
    const url = new URL(request.url());
    count(url.pathname);
    if (cut) return quietly(() => route.abort('internetdisconnected'));
    const rule = rules.find((r) => r.on && r.left > 0 && matches(r.match, request));
    if (rule === undefined) return quietly(() => route.fallback());
    rule.left -= 1;
    rule.hits += 1;
    switch (rule.kind) {
      case 'slow':
        await sleep(rule.ms);
        if (cut) return quietly(() => route.abort('internetdisconnected'));
        return quietly(() => route.fallback());
      case 'drop':
        // the hub gets it and answers; the page never sees the answer
        await quietly(() => route.fetch());
        return quietly(() => route.abort('connectionreset'));
      case 'late': {
        let response: Awaited<ReturnType<Route['fetch']>>;
        try {
          response = await route.fetch();
        } catch {
          return quietly(() => route.abort('connectionreset'));
        }
        await sleep(rule.ms);
        return quietly(() => route.fulfill({ response }));
      }
      case 'hang':
        await new Promise<void>((resolve) => {
          rule.held.push(async () => {
            await quietly(() => route.fallback());
            resolve();
          });
        });
        return;
    }
  };
  await context.route('**/*', handler);

  // the hub socket (`/ws`) through the helper, so a cut closes it and keeps it closed
  const wsHandler = (ws: WebSocketRoute): void => {
    count('/ws');
    if (cut) {
      void quietly(() => ws.close({ code: 4000, reason: 'net cut' }));
      return;
    }
    ws.connectToServer();
    sockets.add(ws);
    ws.onClose(() => void sockets.delete(ws));
  };
  await context.routeWebSocket(/\/ws$/, wsHandler);

  const add = (kind: Kind, match: Match, ms: number, times: number | undefined): Entry => {
    const e: Entry = { kind, match, ms, left: times ?? Number.POSITIVE_INFINITY, hits: 0, on: true, held: [] };
    rules.push(e);
    return e;
  };
  const letGo = async (e: Entry) => {
    const held = e.held.splice(0);
    await Promise.all(held.map((go) => go()));
  };
  const ruleOf = (e: Entry): Rule => ({
    async remove() {
      e.on = false;
      await letGo(e);
    },
    hits: () => e.hits,
  });

  return {
    slow: async (match, ms, o = {}) => ruleOf(add('slow', match, ms, o.times)),
    dropReply: async (match, o = {}) => ruleOf(add('drop', match, 0, o.times)),
    staleLate: async (match, ms, o = {}) => ruleOf(add('late', match, ms, o.times)),
    async hang(match, o = {}) {
      const e = add('hang', match, 0, o.times);
      return {
        ...ruleOf(e),
        async release() {
          e.on = false;
          await letGo(e);
        },
        held: () => e.held.length,
      };
    },
    async cut() {
      cut = true;
      // a closing code that is not final for the page (00 §6.21 4401/4403/4409/4426 are): it reconnects with backoff
      await Promise.all([...sockets].map((ws) => quietly(() => ws.close({ code: 4000, reason: 'net cut' }))));
      sockets.clear();
    },
    async restore() {
      cut = false;
    },
    isCut: () => cut,
    counts: () => Object.fromEntries([...counted.entries()].sort(([a], [b]) => (a < b ? -1 : 1))),
    resetCounts: () => counted.clear(),
    sockets: () => sockets.size,
    async dispose() {
      for (const r of rules) {
        r.on = false;
        await letGo(r);
      }
      await quietly(() => context.unroute('**/*', handler));
    },
  };
}
