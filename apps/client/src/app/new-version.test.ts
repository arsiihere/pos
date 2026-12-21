import { afterEach, describe, expect, it } from 'vitest';
import { createVersionWatch, dialogOpen, isReloadFirst, markBusy, newVersionAction, readHubBuild, reloadFirstError, anyBusy, SAFE_POLL_MS, VERSION_CHECK_MS } from './new-version';

// ⚠️ 12 v1.6 (QA, owner D-18 2026-12-21; QA R3-22): a page on an old build reloads onto the new one at a safe moment

function fakeTimers() {
  let now = 0;
  let seq = 0;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  return {
    setTimeout: (fn: () => void, ms: number) => {
      seq += 1;
      jobs.set(seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout: (h: unknown) => void jobs.delete(h as number),
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (next === undefined) break;
        jobs.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = end;
    },
    pending: () => jobs.size,
  };
}

const flush = async (n = 4) => {
  for (let i = 0; i < n; i += 1) await Promise.resolve();
};

describe('[12 v1.6 D-18] newVersionAction', () => {
  it('differs + safe → reload; differs + busy → banner; same → nothing', () => {
    expect(newVersionAction({ pageBuild: 'aaa', hubBuild: 'bbb', safe: true })).toBe('reload');
    expect(newVersionAction({ pageBuild: 'aaa', hubBuild: 'bbb', safe: false })).toBe('banner');
    expect(newVersionAction({ pageBuild: 'aaa', hubBuild: 'aaa', safe: true })).toBe('none');
  });
  it('null, absent or empty on either side → nothing', () => {
    expect(newVersionAction({ pageBuild: null, hubBuild: 'bbb', safe: true })).toBe('none');
    expect(newVersionAction({ pageBuild: 'aaa', hubBuild: undefined, safe: true })).toBe('none');
    expect(newVersionAction({ pageBuild: 'aaa', hubBuild: '', safe: false })).toBe('none');
    expect(newVersionAction({ pageBuild: '', hubBuild: 'bbb', safe: true })).toBe('none');
  });
});

describe('[12 v1.6 D-18] the safe moment', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    markBusy('cart', false);
  });
  it('an open dialog, alert dialog, aria-modal or <dialog open> is not safe', () => {
    expect(dialogOpen()).toBe(false);
    for (const html of ['<div role="dialog"></div>', '<div role="alertdialog"></div>', '<div aria-modal="true"></div>', '<dialog open></dialog>']) {
      document.body.innerHTML = html;
      expect(dialogOpen(), html).toBe(true);
    }
    document.body.innerHTML = '<dialog></dialog>';
    expect(dialogOpen()).toBe(false);
  });
  it('a busy mark (the order screen\'s cart with lines) holds until it is cleared', () => {
    expect(anyBusy()).toBe(false);
    markBusy('cart', true);
    expect(anyBusy()).toBe(true);
    markBusy('cart', false);
    expect(anyBusy()).toBe(false);
  });
});

describe('[12 v1.6 D-18] the device-side refusal', () => {
  it('CLIENT_RELOAD_REQUIRED, local, status 0 — never a hub answer', () => {
    const e = reloadFirstError();
    expect(e).toEqual({ kind: 'api', status: 0, code: 'CLIENT_RELOAD_REQUIRED', details: { local: true } });
    expect(isReloadFirst(e)).toBe(true);
    expect(isReloadFirst({ kind: 'api', status: 409, code: 'CLIENT_RELOAD_REQUIRED', details: {} })).toBe(false);
    expect(isReloadFirst({ kind: 'network' })).toBe(false);
  });
});

describe('[12 v1.6 D-18] readHubBuild', () => {
  it('the non-guest /health staff_build; anything else → null', async () => {
    const ok = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });
    expect(await readHubBuild(ok({ data: { status: 'ready', staff_build: 'abc' } }))).toBe('abc');
    expect(await readHubBuild(ok({ data: { status: 'ready' } }))).toBeNull();
    expect(await readHubBuild(ok({ data: { status: 'ready', staff_build: 7 } }))).toBeNull();
    expect(await readHubBuild(async () => new Response('x', { status: 503 }))).toBeNull();
    expect(await readHubBuild(async () => Promise.reject(new Error('down')))).toBeNull();
  });
});

describe('[12 v1.6 D-18] createVersionWatch', () => {
  function setup(o: { pageBuild: string | null | 'first'; hub: { build: string | null }; safe: { v: boolean } }) {
    const timers = fakeTimers();
    let reloads = 0;
    let changes = 0;
    const reads: number[] = [];
    const w = createVersionWatch({
      pageBuild: o.pageBuild,
      readHubBuild: async () => {
        reads.push(1);
        return o.hub.build;
      },
      safe: () => o.safe.v,
      reload: () => void (reloads += 1),
      timers,
    });
    w.subscribe(() => void (changes += 1));
    const stop = w.start();
    return { stop, w, timers, reloads: () => reloads, changes: () => changes, reads };
  }

  it('same build: nothing, the slow check every 10 min', async () => {
    const s = setup({ pageBuild: 'OLD', hub: { build: 'OLD' }, safe: { v: true } });
    await s.w.check();
    expect(s.w.stale()).toBe(false);
    s.timers.advance(VERSION_CHECK_MS);
    await flush();
    expect(s.reads).toHaveLength(2);
    expect(s.reloads()).toBe(0);
    s.stop();
  });

  it('new build at a safe moment → reloads itself once', async () => {
    const s = setup({ pageBuild: 'OLD', hub: { build: 'NEW' }, safe: { v: true } });
    await s.w.check();
    expect(s.w.stale()).toBe(true);
    expect(s.reloads()).toBe(1);
    await s.w.check();
    expect(s.reloads()).toBe(1);
  });

  it('new build while busy → stale (the banner), then reloads at the first safe moment (checked every 2 s)', async () => {
    const safe = { v: false };
    const s = setup({ pageBuild: 'OLD', hub: { build: 'NEW' }, safe });
    await s.w.check();
    expect(s.w.stale()).toBe(true);
    expect(s.changes()).toBe(1);
    expect(s.reloads()).toBe(0);
    s.timers.advance(SAFE_POLL_MS * 3);
    expect(s.reloads()).toBe(0);
    safe.v = true;
    s.timers.advance(SAFE_POLL_MS);
    expect(s.reloads()).toBe(1);
    s.timers.advance(SAFE_POLL_MS * 3);
    expect(s.reloads()).toBe(1);
  });

  it('reloadNow (the banner\'s Reload) reloads whatever the moment', async () => {
    const s = setup({ pageBuild: 'OLD', hub: { build: 'NEW' }, safe: { v: false } });
    await s.w.check();
    s.w.reloadNow();
    expect(s.reloads()).toBe(1);
  });

  it('KDS ("first"): the first build read after load is its own; a later different one is new', async () => {
    const hub = { build: 'OLD' as string | null };
    const s = setup({ pageBuild: 'first', hub, safe: { v: true } });
    await s.w.check();
    expect(s.w.stale()).toBe(false);
    await s.w.check();
    expect(s.w.stale()).toBe(false);
    hub.build = 'NEW';
    await s.w.check();
    expect(s.w.stale()).toBe(true);
    expect(s.reloads()).toBe(1);
  });

  it('KDS ("first"): a hub with no build first → no baseline yet; the first real one becomes it', async () => {
    const hub = { build: null as string | null };
    const s = setup({ pageBuild: 'first', hub, safe: { v: true } });
    await s.w.check();
    hub.build = 'NEW';
    await s.w.check();
    expect(s.w.stale()).toBe(false);
    expect(s.reloads()).toBe(0);
  });

  it('no build on the page → never reads the hub', async () => {
    const s = setup({ pageBuild: null, hub: { build: 'NEW' }, safe: { v: true } });
    await s.w.check();
    s.timers.advance(VERSION_CHECK_MS * 2);
    await flush();
    expect(s.reads).toHaveLength(0);
    expect(s.timers.pending()).toBe(0);
  });

  it('stopped → no reload from a late answer, no timers left; started again (StrictMode) → it carries on', async () => {
    const safe = { v: false };
    const s = setup({ pageBuild: 'OLD', hub: { build: 'NEW' }, safe });
    await s.w.check();
    s.stop();
    safe.v = true;
    s.timers.advance(SAFE_POLL_MS * 5);
    expect(s.reloads()).toBe(0);
    expect(s.timers.pending()).toBe(0);
    await s.w.check();
    expect(s.reloads()).toBe(0);
    const again = s.w.start();
    s.timers.advance(SAFE_POLL_MS);
    expect(s.reloads()).toBe(1);
    again();
  });
});
