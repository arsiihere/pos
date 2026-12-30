/// <reference types="node" />
import { DomainError } from '@pos/domain';
import { z } from 'zod';
import { thisHost } from '../host/index.js';

const AuthSchema = z.object({
  pin_max_failures: z.number().int().positive().default(5),
  device_max_failures: z.number().int().positive().default(10),
  device_failure_window_ms: z.number().int().positive().default(300_000),
  pin_lockout_ms: z.number().int().positive().default(900_000),
  argon2_concurrency: z.number().int().positive().default(2),
  admin_argon2_concurrency: z.number().int().positive().default(1),
});

export const HubConfigSchema = z.object({
  cloud_base_url: z.string().min(1),
  http_port: z.number().int().positive(),
  data_dir: z.string().min(1),
  backup_dir: z.string().min(1),
  min_client_version: z.string().min(1),
  cors_origins: z.array(z.string().min(1)).default(['http://localhost']),
  maintenance_hour: z.number().int().min(0).max(23).default(4),
  auth: AuthSchema.default({
    pin_max_failures: 5,
    device_max_failures: 10,
    device_failure_window_ms: 300_000,
    pin_lockout_ms: 900_000,
    argon2_concurrency: 2,
    admin_argon2_concurrency: 1,
  }),
  advertised_host: z.string().min(1).optional(),
  guest_network_cidrs: z.array(z.string().min(1)).optional(),
  // 02q §6.1 (00 row X-2): the guest door, set by the installer after the isolation test; absent = closed. `wifi` is for the
  // table cards only.
  guest: z
    .object({
      enabled: z.boolean(),
      address: z.ipv4(),
      port: z.number().int().min(1).max(65_535),
      wifi: z.object({ ssid: z.string().min(1).max(32), password: z.string().max(63).nullable() }).optional(),
    })
    .optional(),
  setup_attempt_id: z.string().min(1).optional(),
  provisioned: z
    .object({
      tenant_id: z.string().min(1),
      branch_id: z.string().min(1),
      branch_name: z.string(),
      branch_api_key: z.string(),
      confirmed_at: z.number().int().nonnegative().optional(),
    })
    .optional(),
  backup_encryption_key: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, { message: 'expected 32 bytes' })
    .optional(),
  // ⚠️ 10 A9e (HA5-24): spec 10's fields, so every writer keeps them. `key_card_printed_at` (Unix ms) is hub-written
  // by the last-4 confirm (A23); `opening_hours` comes from the installer page, rounded outwards to whole hours
  // (A9c), read by A31.
  key_card_printed_at: z.number().int().nonnegative().optional(),
  opening_hours: z
    .object({
      opens: z.number().int().min(0).max(23),
      closes: z.number().int().min(0).max(23),
    })
    .optional(),
});

export type HubConfig = z.infer<typeof HubConfigSchema>;

export class ConfigError extends Error {
  readonly field?: string;
  constructor(message: string, field?: string) {
    super(message);
    this.name = 'ConfigError';
    this.field = field;
  }
}

// 10 §6.1: the OS default (Linux /etc/pos-hub/config.json, Windows C:\\ProgramData\\PosHub\\config.json); POS_HUB_CONFIG wins.
export const DEFAULT_CONFIG_PATH = thisHost().paths.config;

export function isProvisioned(cfg: HubConfig): boolean {
  return Boolean(cfg.provisioned?.branch_id && cfg.provisioned.branch_api_key);
}

// Routes behind the provisioned guard (§3.9) read the provisioned block through this.
export function provisionedOf(cfg: HubConfig): NonNullable<HubConfig['provisioned']> {
  if (cfg.provisioned === undefined) throw new DomainError('HUB_NOT_PROVISIONED');
  return cfg.provisioned;
}

export function isConfirmed(cfg: HubConfig): boolean {
  return cfg.provisioned?.confirmed_at !== undefined;
}
