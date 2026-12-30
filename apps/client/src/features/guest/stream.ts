import { useEffect } from 'react';
import { GuestError, onFailed, onUnanswered, send, type Availability, type Ended, type View } from './api';

// 02q §6.2, §8.1: the live line to the hub, read with fetch (EventSource cannot send the token). Lost: 1, 2, 4, then
// every 5 s, and at once when the page is looked at again.

const WAITS = [1000, 2000, 4000, 5000];
/** the hub pings every 20 s; a phone back from sleep has a dead socket that never says so */
const SILENT_MS = 45_000;
/** a new line says the view at once; one that does not is dead too */
const OPEN_MS = 10_000;

export interface StreamEvents {
  view(view: View): void;
  availability(a: Availability): void;
  ended(e: Ended): void;
  live(live: boolean): void;
  /** the token is dead, or this visit is over: do not try again */
  over(err: GuestError): void;
}

/** One text/event-stream block at a time. */
export function blocks(onEvent: (event: string, data: unknown) => void): (text: string) => void {
  let rest = '';
  return (text) => {
    rest += text;
    for (let at = rest.indexOf('\n\n'); at >= 0; at = rest.indexOf('\n\n')) {
      const lines = rest.slice(0, at).split('\n');
      rest = rest.slice(at + 2);
      const event = lines.find((l) => l.startsWith('event: '))?.slice(7);
      const data = lines.find((l) => l.startsWith('data: '))?.slice(6);
      if (event !== undefined && data !== undefined) onEvent(event, JSON.parse(data));
    }
  };
}

export function openStream(token: string, on: StreamEvents): () => void {
  let stopped = false;
  let tries = 0;
  let current: AbortController | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let silent: ReturnType<typeof setTimeout> | undefined;
  let heard = Date.now();
  let waiting = false;

  const again = (): void => {
    if (stopped) return;
    on.live(false);
    clearTimeout(retry);
    if (waiting) return;
    retry = setTimeout(() => void run(), WAITS[Math.min(tries, WAITS.length - 1)]);
    tries += 1;
  };
  const alive = (abort: AbortController, ms = SILENT_MS): void => {
    heard = Date.now();
    clearTimeout(silent);
    silent = setTimeout(() => abort.abort(), ms);
  };
  async function run(): Promise<void> {
    clearTimeout(retry);
    waiting = false;
    current?.abort();
    const abort = new AbortController();
    current = abort;
    alive(abort, OPEN_MS);
    try {
      const res = await send('GET', '/stream', token, undefined, abort.signal);
      const reader = res.body!.getReader();
      const text = new TextDecoder();
      const feed = blocks((event, data) => {
        if (stopped || current !== abort) return;
        if (event === 'view') {
          tries = 0;
          on.live(true);
          on.view(data as View);
        } else if (event === 'replaced') {
          // this phone has the page open twice more: this one waits until somebody looks at it again
          waiting = true;
        } else if (event === 'availability') on.availability(data as Availability);
        else if (event === 'ended') {
          stop();
          on.ended(data as Ended);
        }
      });
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        alive(abort);
        feed(text.decode(value, { stream: true }));
      }
    } catch (err) {
      if (!stopped && current === abort && err instanceof GuestError && (err.code === 'GUEST_TOKEN_INVALID' || err.reason === 'ended')) {
        stop();
        on.over(err);
        return;
      }
    }
    if (current === abort) again();
  }
  const seen = (): void => {
    if (document.visibilityState === 'visible' && !stopped && (waiting || tries > 0 || Date.now() - heard > SILENT_MS / 2)) {
      tries = 0;
      void run();
    }
  };
  // QA P6-13: nothing came on the line either since that call was made: a new line, and the guest is told
  onUnanswered((asked_at) => {
    if (stopped || waiting || tries > 0 || heard >= asked_at) return;
    on.live(false);
    tries = 1;
    void run();
  });
  // ... and one that failed at once: only a new line tells a lost answer from a lost hub; it says so when it fails too
  onFailed(() => {
    if (!stopped && !waiting && tries === 0) void run();
  });
  function stop(): void {
    stopped = true;
    clearTimeout(retry);
    clearTimeout(silent);
    document.removeEventListener('visibilitychange', seen);
    current?.abort();
  }
  document.addEventListener('visibilitychange', seen);
  void run();
  return stop;
}

const BACK_MS = 3000;
/** QA P6-17: "No connection" goes by itself once there is one again. */
export function useBack(live: boolean, offline: boolean, clear: () => void): void {
  useEffect(() => {
    if (!live || !offline) return;
    const wait = setTimeout(clear, BACK_MS);
    return () => clearTimeout(wait);
    // `clear` only says how, not when
  }, [live, offline]);
}
