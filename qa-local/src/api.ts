/// <reference types="node" />
import { systemClock } from '../../apps/cloud/src/lib/clock';
import { ulidGen } from '../../apps/cloud/src/lib/ids';
import { PORTS, wallNow } from './env';

// QA-only: thin clients for the two real APIs the kit drives — the cloud owner API (what the owner app calls) and the
// hub's command / query / admin routes (what the staff app and hub admin call), with the 00 §6.3 envelope.

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | undefined,
    readonly details: unknown,
  ) {
    super(message);
  }
}

let seq = 0;
const commandId = (): string => `qa-${process.pid}-${wallNow().toString(36)}-${++seq}`;
const kebab = (type: string): string => type.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

// ------------------------------------------------------------------------------------------------ cloud owner API
export class Cloud {
  readonly base = `http://127.0.0.1:${PORTS.cloud}`;
  private token = '';
  private readonly ids = ulidGen(systemClock());

  async login(email: string, password: string): Promise<void> {
    const res = await fetch(`${this.base}/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) });
    const json = (await res.json()) as { data?: { access_token: string } };
    if (json.data === undefined) throw new Error(`owner login failed (${res.status})`);
    this.token = json.data.access_token;
  }

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.token}` };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (method === 'POST') headers['idempotency-key'] = this.ids.next();
    const res = await fetch(`${this.base}${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const json = (await res.json()) as { data?: T; error?: { code?: string; details?: unknown } };
    if (!res.ok || json.data === undefined) throw new ApiError(`${method} ${path} → ${res.status} ${JSON.stringify(json.error)}`, res.status, json.error?.code, json.error?.details);
    return json.data;
  }
}

// ------------------------------------------------------------------------------------------------ hub
export interface HubCtx {
  base: string;
  tenant_id: string;
  branch_id: string;
}

interface Envelope {
  status: number;
  body: { data?: { result?: Record<string, unknown> } & Record<string, unknown>; error?: { code: string; message?: string; details?: unknown } };
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<Envelope> {
  for (let attempt = 0; ; attempt += 1) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    const text = await res.text();
    const parsed = (text === '' ? {} : JSON.parse(text)) as Envelope['body'];
    // 00-F05: the hub is busy → one quiet retry
    if (res.status === 503 && attempt < 3) {
      await new Promise((r) => setTimeout(r, 500));
      continue;
    }
    return { status: res.status, body: parsed };
  }
}

function envelope(ctx: HubCtx, type: string, payload: Record<string, unknown>, actor: string | null, device: string) {
  return { command_id: commandId(), tenant_id: ctx.tenant_id, branch_id: ctx.branch_id, command_type: type, payload, occurred_at: wallNow(), actor_id: actor, device_id: device };
}

function fail(what: string, r: Envelope): never {
  throw new ApiError(`${what} → ${r.status} ${JSON.stringify(r.body.error)}`, r.status, r.body.error?.code, r.body.error?.details);
}

/** A hub admin session (hub admin page): bootstrap link or a listed device + PIN. */
export class HubAdmin {
  private constructor(
    readonly ctx: HubCtx,
    private readonly token: string,
    readonly staff_id: string,
    private readonly deviceId: string,
    private readonly bearer: string | null,
  ) {}

  static async bootstrap(ctx: HubCtx, bootstrap_token: string, staff_id: string, pin: string): Promise<HubAdmin> {
    const r = await post(`${ctx.base}/admin/auth/bootstrap`, {}, { bootstrap_token, staff_id, pin });
    if (r.status !== 200) fail('admin bootstrap sign-in', r);
    return new HubAdmin(ctx, (r.body.data as { admin_session_token: string }).admin_session_token, staff_id, 'hub-admin', null);
  }

  static async onDevice(ctx: HubCtx, device: { token: string; device_id: string }, staff_id: string, pin: string): Promise<HubAdmin> {
    const r = await post(`${ctx.base}/admin/auth`, { authorization: `Bearer ${device.token}` }, { staff_id, pin });
    if (r.status !== 200) fail('admin sign-in', r);
    return new HubAdmin(ctx, (r.body.data as { admin_session_token: string }).admin_session_token, staff_id, device.device_id, device.token);
  }

  private headers(): Record<string, string> {
    return { 'x-admin-session': this.token, ...(this.bearer === null ? {} : { authorization: `Bearer ${this.bearer}` }) };
  }

  async command(type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const r = await post(`${this.ctx.base}/admin/commands/${kebab(type)}`, this.headers(), envelope(this.ctx, type, payload, this.staff_id, this.deviceId));
    if (r.status >= 300) fail(`admin ${type}`, r);
    return r.body.data?.result ?? {};
  }

  async get<T>(path: string): Promise<T> {
    const res = await fetch(`${this.ctx.base}${path}`, { headers: this.headers() });
    const json = (await res.json()) as { data?: T; error?: unknown };
    if (!res.ok || json.data === undefined) throw new Error(`GET ${path} → ${res.status} ${JSON.stringify(json.error)}`);
    return json.data;
  }

  async logout(): Promise<void> {
    await post(`${this.ctx.base}/admin/auth/logout`, this.headers(), {}).catch(() => undefined);
  }
}

/** A staff session on a paired device (POST /auth/pin), signed in again when it has expired. */
export class Staff {
  private session = '';
  constructor(
    readonly ctx: HubCtx,
    readonly name: string,
    readonly staff_id: string,
    private readonly pin: string,
    readonly device: { token: string; device_id: string },
  ) {}

  async signIn(): Promise<this> {
    const r = await post(`${this.ctx.base}/auth/pin`, { authorization: `Bearer ${this.device.token}` }, { staff_id: this.staff_id, pin: this.pin, takeover: true });
    if (r.status !== 200) fail(`sign-in ${this.name}`, r);
    this.session = (r.body.data as { session_token: string }).session_token;
    return this;
  }

  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.device.token}`, 'x-session-token': this.session };
  }

  private static expired(r: Envelope): boolean {
    const code = r.body.error?.code ?? '';
    return r.status === 401 && /SESSION_(EXPIRED|INVALID|ENDED|REQUIRED)/.test(code);
  }

  async command(type: string, payload: Record<string, unknown>): Promise<Envelope> {
    const send = () => post(`${this.ctx.base}/commands/${kebab(type)}`, this.headers(), envelope(this.ctx, type, payload, this.staff_id, this.device.device_id));
    let r = await send();
    if (Staff.expired(r)) {
      await this.signIn();
      r = await send();
    }
    return r;
  }

  async ok(type: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
    const r = await this.command(type, payload);
    if (r.status >= 300) fail(`${type} (${this.name})`, r);
    return r.body.data?.result ?? {};
  }

  async query<T>(path: string): Promise<T> {
    const get = () => fetch(`${this.ctx.base}/queries/${path}`, { headers: this.headers() });
    let res = await get();
    if (res.status === 401) {
      await this.signIn();
      res = await get();
    }
    const json = (await res.json()) as { data?: T; error?: unknown };
    if (!res.ok || json.data === undefined) throw new Error(`query ${path} (${this.name}) → ${res.status} ${JSON.stringify(json.error)}`);
    return json.data;
  }

  async logout(): Promise<void> {
    await post(`${this.ctx.base}/auth/logout`, this.headers(), {}).catch(() => undefined);
  }
}
