import { fork, type ChildProcess } from 'node:child_process';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, rmSync, statfsSync, writeFileSync, writeSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { connect, createServer as createTcp, type Socket } from 'node:net';
import { cpus, networkInterfaces, totalmem, version } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { folderProblem, portProblem } from './guards';
import { startHub } from './hub';
import { judge, p95, type Bigs, type Half, type HubNumbers, type PhoneNumbers, type StaffNumbers } from './measure';
import { htmlPage, textPage, type Result } from './page';
import { addressOf, MOST_PHONES, runPhones, type Control } from './phones';
import { Rush, RUSH_ORDERS, rushText, type Slice } from './rush';
import { Staff } from './staff';
import { now, sleep, type Logins, type Ports } from './util';

// 02q T-20a, T-20 (plan 13c): the load proof. One command starts a hub of its own, staff and 200 phones, measures 20 minutes
// without the phones and 20 with them, and stops what it started. Then the same once more on a new hub, with the largest cart
// only three times. It leaves one page with both; the verdict is the first run's. docs/runbooks/qr-load.md

const HERE = dirname(fileURLToPath(import.meta.url));
const LOCAL = '127.0.0.1';
const say = (s: string): void => void process.stdout.write(`${new Date().toTimeString().slice(0, 8)}  ${s}\n`);
class Stop extends Error {}
/** a promise that a stopped test leaves behind */
const none = (): undefined => undefined;

// ------------------------------------------------------------------------------------------- the three workers, each a process

type Job =
  | { role: 'hub'; folder: string; ports: Ports; rush?: boolean }
  | { role: 'staff'; port: number; logins: Logins; orders: number; rush?: boolean }
  | { role: 'phones'; control: string; run: number };

async function worker(role: string): Promise<void> {
  // the window was closed: nothing stays behind
  process.on('disconnect', () => process.exit(0));
  process.on('SIGINT', none);
  const reply = (m: object): void => void process.send!(m);
  const calls: Record<string, () => unknown> = {};
  process.on('message', (m: { job?: Job; ask?: string }) => {
    void (async () => {
      if (m.ask !== undefined) {
        reply({ is: m.ask, value: (await calls[m.ask]?.()) ?? null });
        if (m.ask === 'stop') setTimeout(() => process.exit(0), 200);
        return;
      }
      const job = m.job!;
      if (job.role === 'hub') {
        const h = await startHub(job.folder, job.ports, job.rush);
        Object.assign(calls, { reset: h.reset, read: h.read, stop: h.stop });
        reply({ is: 'ready', value: { logins: h.logins, sqlite: h.sqlite } });
      } else if (job.role === 'staff') {
        const s = new (job.rush === true ? Rush : Staff)(job.port, job.logins, job.orders);
        await s.start();
        Object.assign(calls, { read: () => s.take(), stop: () => s.stop() });
        reply({ is: 'ready', value: null });
      } else {
        await phonesOver(job.control, 10 * 60_000, job.run);
        reply({ is: 'ready', value: null });
      }
    })().catch((e: Error) => reply({ is: 'failed', value: `${role}: ${e.message}` }));
  });
  await new Promise(() => undefined);
}

class Child {
  private readonly heard = new Map<string, (v: unknown) => void>();
  private no: (e: Error) => void = none;
  readonly process: ChildProcess;
  /** ends the test when the process fails by itself */
  readonly failed: Promise<never>;
  private expected = false;
  constructor(readonly role: Job['role'], env: NodeJS.ProcessEnv) {
    this.process = fork(fileURLToPath(import.meta.url), ['--worker', role], { env, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    this.failed = new Promise((_, no) => (this.no = no));
    this.failed.catch(none);
    this.process.on('message', (m: { is: string; value: unknown }) => (m.is === 'failed' ? this.no(new Stop(String(m.value))) : this.heard.get(m.is)?.(m.value)));
    this.process.on('exit', (code) => {
      if (!this.expected) this.no(new Stop(`${role} ended by itself (${code})`));
    });
  }
  private wait<T>(is: string): Promise<T> {
    return Promise.race([new Promise<T>((ok) => this.heard.set(is, ok as (v: unknown) => void)), this.failed]);
  }
  start<T>(job: Job): Promise<T> {
    const w = this.wait<T>('ready');
    this.process.send({ job });
    return w;
  }
  ask<T>(what: 'reset' | 'read' | 'stop'): Promise<T> {
    const w = this.wait<T>(what);
    this.process.send({ ask: what });
    return w;
  }
  async end(): Promise<void> {
    if (this.process.exitCode !== null) return;
    this.expected = true;
    const gone = new Promise((ok) => this.process.once('exit', ok));
    if (this.role !== 'phones') await Promise.race([this.ask('stop').then(() => gone, none), sleep(20_000)]);
    this.process.kill();
  }
}

// ------------------------------------------------------------------------------------------- the phones' side

/** The phones ask the test's own small page what to do, from the same PC or from another. */
async function phonesOver(control: string, patienceMs: number, run = 1): Promise<void> {
  const base = new URL(control);
  const ask = async (path: string, body?: unknown): Promise<{ run: number; bigs: Bigs; phase: string; phones: number; minutes: number; door: { host: string; port: number }; relay: number | null } | null> => {
    const r = await fetch(new URL(path, base), body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }).catch(() => null);
    return r?.ok === true ? ((await r.json()) as never) : null;
  };
  const until = now() + patienceMs;
  let plan = await ask('/plan');
  // between the two runs nobody answers, or still the run before
  while (plan === null || plan.run < run) {
    if (now() > until) throw new Stop(`Nobody answers at ${control}. Is the test running on the other computer?`);
    await sleep(1000);
    plan = await ask('/plan');
  }
  const c: Control = {
    async waitFor(phase) {
      for (let silent = 0; ; await sleep(300)) {
        const p = await ask('/plan');
        silent = p === null ? silent + 1 : 0;
        if (silent > 30) throw new Stop('The test on the other computer has ended.');
        if (p?.phase === phase) return;
      }
    },
    joined: async () => void (await ask('/joined', {})),
    async numbers(n) {
      if ((await ask('/numbers', n)) === null) throw new Stop('The numbers of the phones could not be given to the test.');
    },
  };
  await runPhones({ door: plan.door, relay: plan.relay === null ? null : { host: base.hostname, port: plan.relay } }, plan.phones, plan.minutes, plan.bigs, c, say);
}

interface Desk {
  phase: 'staff' | 'join' | 'measure';
  joined: Promise<void>;
  numbers: Promise<PhoneNumbers>;
  close(): void;
}
/** what the phones ask, and for a second computer the relay: one address of this PC per phone */
async function openDesk(ports: Ports, run: number, bigs: Bigs, phones: number, minutes: number, second: boolean): Promise<Desk> {
  let ok1: () => void = none;
  let ok2: (n: PhoneNumbers) => void = none;
  const desk: Desk = { phase: 'staff', joined: new Promise((r) => (ok1 = r)), numbers: new Promise((r) => (ok2 = r)), close: none };
  const http = createHttp((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d: Buffer) => parts.push(d)).on('end', () => {
      if (req.method === 'POST' && req.url === '/joined') ok1();
      if (req.method === 'POST' && req.url === '/numbers') ok2(JSON.parse(Buffer.concat(parts).toString()) as PhoneNumbers);
      res.setHeader('content-type', 'application/json').end(JSON.stringify({ run, bigs, phase: desk.phase, phones, minutes, door: { host: LOCAL, port: ports.door }, relay: second ? ports.relay : null }));
    });
  });
  const open = new Set<Socket>();
  const relay = createTcp((from) => {
    open.add(from);
    from.on('error', none).on('close', () => open.delete(from));
    from.once('readable', () => {
      const first = (from.read() as Buffer | null) ?? Buffer.alloc(0);
      const end = first.indexOf(10);
      const i = Number(/^PHONE (\d{1,3})$/.exec(first.toString('latin1', 0, Math.max(0, end)))?.[1] ?? NaN);
      if (!(i < phones)) return void from.destroy();
      const to = connect({ host: LOCAL, port: ports.door, localAddress: addressOf(i) });
      to.on('error', () => from.destroy());
      from.on('error', () => to.destroy());
      if (first.length > end + 1) to.write(first.subarray(end + 1));
      from.pipe(to).pipe(from);
    });
  });
  const host = second ? '0.0.0.0' : LOCAL;
  await new Promise<void>((ok) => http.listen(ports.control, host, ok));
  if (second) await new Promise<void>((ok) => relay.listen(ports.relay, host, ok));
  desk.close = () => {
    http.close();
    http.closeAllConnections();
    relay.close();
    for (const s of open) s.destroy();
  };
  return desk;
}

// ------------------------------------------------------------------------------------------- the test

/** Does this PC let every phone have an address of its own? */
const addressesWork = (phones: number): Promise<boolean> =>
  new Promise((ok) => {
    const s = createTcp((c) => {
      const from = c.remoteAddress;
      c.destroy();
      s.close();
      ok(from === addressOf(phones - 1));
    });
    s.listen(0, LOCAL, () => {
      connect({ host: LOCAL, port: (s.address() as { port: number }).port, localAddress: addressOf(phones - 1) }).on('error', () => (s.close(), ok(false)));
    });
  });

/** one safe write of 4 KB, as SQLite does at every commit: p95 of 100 */
function diskWrite(folder: string): number {
  const path = join(folder, 'disk-test');
  const fd = openSync(path, 'w');
  const times: number[] = [];
  for (let i = 0; i < 100; i += 1) {
    const at = now();
    writeSync(fd, Buffer.alloc(4096, i), 0, 4096, i * 4096);
    fsyncSync(fd);
    times.push(now() - at);
  }
  closeSync(fd);
  rmSync(path);
  return p95(times)!;
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({
    options: { folder: { type: 'string' }, port: { type: 'string', default: '18080' }, minutes: { type: 'string', default: '20' }, phones: { type: 'string', default: '200' }, orders: { type: 'string' }, rush: { type: 'string' }, 'phones-only': { type: 'string' }, 'second-computer': { type: 'boolean', default: false } },
  });
  if (v['phones-only'] !== undefined) {
    say('This computer is only the phones. Leave this window open.');
    for (const run of [1, 2]) await phonesOver(v['phones-only'], 10 * 60_000, run);
    return say('Done. The result is on the other computer.');
  }
  const minutes = Number(v.minutes);
  const rush = v.rush === undefined ? null : Number(v.rush);
  const orders = Number(v.orders ?? (rush === null ? 200 : RUSH_ORDERS));
  const many = Number(v.phones);
  const port = Number(v.port);
  if (rush !== null && !(Number.isInteger(rush) && rush >= 3 && rush <= 240)) throw new Stop('--rush: 3 to 240 minutes.');
  if (!(Number.isInteger(minutes) && minutes >= 2 && minutes <= 60)) throw new Stop('--minutes: 2 to 60.');
  if (!(Number.isInteger(many) && many >= 100 && many <= MOST_PHONES)) throw new Stop(`--phones: 100 to ${MOST_PHONES}.`);
  if (!(orders >= 1 && orders <= 2000)) throw new Stop('--orders: 1 to 2000 an hour.');
  if (!(Number.isInteger(port) && port >= 1024 && port <= 65_000)) throw new Stop('--port: 1024 to 65000.');
  const ports: Ports = { staff: port, door: port + 1, control: port + 2, relay: port + 3 };
  const second = v['second-computer'];
  const stamp = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
  const folder = resolve(v.folder ?? join(HERE, `run-${stamp}`));

  for (const problem of [folderProblem(folder), ...(await Promise.all(Object.values(ports).map(portProblem)))]) if (problem !== null) throw new Stop(problem);
  if (!(await addressesWork(many))) throw new Stop('This PC does not give each phone an address of its own (127.1.x.y), so nothing can be measured here. Nothing was started.');
  mkdirSync(folder, { recursive: true });
  const disk = statfsSync(folder);
  if (disk.type === 0x01021994) throw new Stop('That folder is in memory, not on the disk. Choose a folder on the real disk.');
  if (disk.bavail * disk.bsize < 2 * 1024 ** 3) throw new Stop('Less than 2 GB are free on that disk.');
  const disk_write_p95_ms = diskWrite(folder);

  const build = (() => {
    try {
      return (JSON.parse(readFileSync(join(HERE, 'manifest.json'), 'utf8')) as { commit: string }).commit.slice(0, 12);
    } catch {
      return 'unknown';
    }
  })();
  const stopped = new Promise<never>((_, no) => process.on('SIGINT', () => no(new Stop('Stopped by you.'))));
  stopped.catch(none);

  /** staff only, the whole time in slices of three minutes (rush.ts) */
  const rushRun = async (many_minutes: number): Promise<void> => {
    const own = join(folder, 'hub');
    const env = { ...process.env, POS_HUB_HOME: own, POS_HUB_CONFIG: join(own, 'config.json') };
    mkdirSync(own);
    const hub = new Child('hub', env);
    const staff = new Child('staff', env);
    const slices: Slice[] = [];
    try {
      const { logins } = await hub.start<{ logins: Logins }>({ role: 'hub', folder: own, ports, rush: true });
      await Promise.race([stopped, staff.start({ role: 'staff', port: ports.staff, logins, orders, rush: true })]);
      await hub.ask('reset');
      say(`A rush without phones, ${many_minutes} minutes, ${orders} orders an hour ...`);
      const from = now();
      for (let minute = 3; minute <= many_minutes; minute += 3) {
        await Promise.race([stopped, sleep(from + minute * 60_000 - now()), staff.failed, hub.failed]);
        const [h, s] = await Promise.all([hub.ask<HubNumbers>('read'), staff.ask<StaffNumbers>('read')]);
        await hub.ask('reset');
        slices.push({ minute, hub: h, staff: s });
        // kept at once: it may be stopped
        writeFileSync(join(folder, 'rush.json'), JSON.stringify(slices));
        writeFileSync(join(folder, 'rush.txt'), rushText(slices, build, orders));
      }
      say(`The result: ${join(folder, 'rush.txt')}`);
    } finally {
      say("Stopping the test's own programs ...");
      await staff.end();
      await hub.end();
    }
  };

  /** one run on a hub of its own: without the phones, then with them; whatever it started is stopped at its end */
  const oneRun = async (run: 1 | 2, bigs: Bigs): Promise<Result> => {
    const own = join(folder, run === 1 ? 'hub' : 'hub-2');
    // the workers see nothing of a hub that is installed here
    const env = { ...process.env, POS_HUB_HOME: own, POS_HUB_CONFIG: join(own, 'config.json') };
    mkdirSync(own);
    const kids: Child[] = [];
    let desk: Desk | null = null;
    const child = (role: Job['role']): Child => {
      const c = new Child(role, env);
      kids.push(c);
      return c;
    };
    try {
      return await Promise.race([stopped, (async () => {
        say(`Run ${run} of 2: the largest cart ${run === 1 ? 'about each minute' : 'only at the start, in the middle and at the end'}.`);
        say("Starting the test's own hub with a demo restaurant ...");
        const hub = child('hub');
        const { logins, sqlite } = await hub.start<{ logins: Logins; sqlite: string }>({ role: 'hub', folder: own, ports });
        desk = await openDesk(ports, run, bigs, many, minutes, second);
        if (second && run === 1) {
          say('On the second computer, start now (one of these addresses is this PC in your network):');
          for (const a of Object.values(networkInterfaces()).flat()) if (a?.family === 'IPv4' && !a.internal) say(`    --phones-only http://${a.address}:${ports.control}`);
        }
        const phones = second ? null : child('phones');
        const phonesFailed = phones?.start({ role: 'phones', control: `http://${LOCAL}:${ports.control}`, run }).then(() => new Promise<never>(none)) ?? new Promise<never>(none);
        phonesFailed.catch(none);
        const staff = child('staff');
        await staff.start({ role: 'staff', port: ports.staff, logins, orders });
        say('Warming up, 1 minute ...');
        await Promise.race([sleep(minutes === 2 ? 20_000 : 60_000), staff.failed, hub.failed]);

        const half = async (during: Promise<unknown>): Promise<Half> => {
          const [{ long: before }] = await Promise.all([hub.ask<HubNumbers>('reset'), staff.ask('read')]);
          await Promise.race([during, staff.failed, hub.failed, phonesFailed]);
          // reset, not read: what comes after this half is counted from here on
          const [h, s] = await Promise.all([hub.ask<HubNumbers>('reset'), staff.ask<StaffNumbers>('read')]);
          return { hub: h, staff: s, before };
        };
        say(`Part 1 of 2: ${minutes} minutes without phones ...`);
        const without = await half(sleep(minutes * 60_000));
        desk.phase = 'join';
        say(second ? 'Waiting for the phones of the second computer (at most 10 minutes) ...' : 'The phones come in ...');
        if ((await Promise.race([desk.joined.then(() => true), sleep(10 * 60_000).then(() => false), staff.failed, hub.failed, phonesFailed])) === false) throw new Stop('The phones did not come.');
        say(`Part 2 of 2: ${minutes} minutes with ${many} phones ...`);
        const { numbers } = desk;
        let n: PhoneNumbers | null = null;
        const withPhones = await half((desk.phase = 'measure', Promise.race([numbers.then((x) => (n = x)), sleep((minutes + 2) * 60_000)])));
        const judged = judge(without, withPhones, n);
        say(`${judged.verdict}. ${judged.reasons.join(' ')}`);
        return { judged, without, with: withPhones, phones: n, minutes, orders_an_hour: orders, disk_write_p95_ms, sqlite, build, system: `${version()}, ${cpus().length} processors (${cpus()[0]?.model.trim() ?? '?'}), ${(totalmem() / 1024 ** 3).toFixed(0)} GB memory`, phones_from: second ? ('a second computer' as const) : ('this PC' as const) };
      })()]);
    } finally {
      say("Stopping the test's own programs ...");
      for (const role of ['phones', 'staff', 'hub'] as const) await kids.find((k) => k.role === role)?.end();
      (desk as Desk | null)?.close();
    }
  };
  const save = (runs: readonly [Result, Result?]): void => {
    writeFileSync(join(folder, 'result.html'), htmlPage(runs));
    writeFileSync(join(folder, 'result.txt'), textPage(runs));
    writeFileSync(join(folder, 'numbers.json'), JSON.stringify(runs));
  };

  say(`Test folder: ${folder}`);
  if (rush !== null) return rushRun(rush);
  const first = await oneRun(1, 'each minute');
  // kept at once: the second run may be stopped
  save([first]);
  save([first, await oneRun(2, 'three')]);
  say(`The verdict is the first run's: ${first.judged.verdict}.`);
  say(`The result: ${join(folder, 'result.html')}`);
}

const role = process.argv[2] === '--worker' ? process.argv[3]! : null;
if (role !== null) await worker(role);
else
  await main().then(
    () => process.exit(0),
    (e: Error) => {
      process.stderr.write(`\n${e instanceof Stop || (e as { code?: string }).code?.startsWith('ERR_PARSE_ARGS') === true ? e.message : (e.stack ?? e.message)}\n`);
      process.exit(1);
    },
  );
