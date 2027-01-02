/// <reference types="node" />
import type { ClockSample } from '../lifecycle/clock-check.js';

export interface ConfigQuery {
  config_version: number;
  directory_version: number;
}

export type ConfigFetch =
  | { kind: 'not_modified' }
  | { kind: 'ok'; text: string }
  | { kind: 'offline' }
  | { kind: 'error'; status: number; code: string; details: Record<string, unknown> };

export interface ConfigClient {
  fetchConfig(q: ConfigQuery): Promise<ConfigFetch>;
  /** 02q §5.4: one photo by its hash; null = the cloud has no such file; it throws when the cloud is away. Absent = this client has none */
  fetchMedia?(sha256: string): Promise<Buffer | null>;
}

/** 10 A31: each poll's clock evidence goes to `onSample` (the hub's clock watch); `osNow` = the OS clock */
export interface ConfigClockOptions {
  onSample?: (sample: ClockSample) => void;
  osNow?: () => number;
}

/** 23 E-7, 20 §4 (01a v2.30 TP-3): what this hub can do with a snapshot, names with commas; the owner's page asks the cloud for it */
const HUB_FEATURES = 'type_prices,order_rules';

const TLS_DATE_ERRORS = new Set(['CERT_NOT_YET_VALID', 'CERT_HAS_EXPIRED']);

// §3.4 step 3, S48: gzip accepted; fetch decompresses, so the body is read as text (never json()).
/** 02q B-32: a video of 8 MB over a slow line */
const MEDIA_TIMEOUT_MS = 180_000;

export function httpConfigClient(baseUrl: string, branchApiKey: string, timeoutMs = 30_000, clock: ConfigClockOptions = {}): ConfigClient {
  const root = baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '');
  const osNow = clock.osNow ?? Date.now;
  const sample = (s: ClockSample): void => {
    clock.onSample?.(s);
  };
  return {
    async fetchConfig(q) {
      const url = `${root}/v1/sync/config?config_version=${q.config_version}&directory_version=${q.directory_version}&features=${HUB_FEATURES}`;
      try {
        let response: Response;
        try {
          response = await fetch(url, {
            method: 'GET',
            headers: { authorization: `Bearer ${branchApiKey}`, 'accept-encoding': 'gzip' },
            signal: AbortSignal.timeout(timeoutMs),
          });
        } catch (error) {
          // 10 A31 (HA16-10): a clock months off fails TLS with a date error before any answer
          const code = (error as { cause?: { code?: unknown } }).cause?.code;
          sample(typeof code === 'string' && TLS_DATE_ERRORS.has(code) ? { kind: 'tls_date_error', code } : { kind: 'offline' });
          throw error;
        }
        // 10 A31: the cloud's `Date` header against the OS clock, on every answer
        const cloudAt = Date.parse(response.headers.get('date') ?? '');
        sample(Number.isFinite(cloudAt) ? { kind: 'date', cloud_at: cloudAt, os_at: osNow() } : { kind: 'offline' });
        if (response.status === 304) return { kind: 'not_modified' };
        if (response.status >= 500) return { kind: 'offline' };
        if (response.ok) return { kind: 'ok', text: await response.text() };
        const json: unknown = await response.json().catch(() => undefined);
        const error = record(record(json)?.error);
        return {
          kind: 'error',
          status: response.status,
          code: typeof error?.code === 'string' ? error.code : 'INTERNAL_ERROR',
          details: record(error?.details) ?? {},
        };
      } catch {
        return { kind: 'offline' };
      }
    },
    async fetchMedia(sha256) {
      const response = await fetch(`${root}/v1/sync/media/${sha256}`, { headers: { authorization: `Bearer ${branchApiKey}` }, signal: AbortSignal.timeout(MEDIA_TIMEOUT_MS) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`media: the cloud answered ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    },
  };
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
}
