import { describe, expect, it } from 'vitest';
import { loadCloudEnv } from '../../src/lib/env';

const base = {
  DATABASE_URL: 'postgres://pos:pos@127.0.0.1:5433/pos_test',
  JWT_SECRET: 'j'.repeat(32),
  REFRESH_TOKEN_SECRET: 'r'.repeat(32),
  PORT: '3000',
  HUB_MIN_VERSION: '1.0.0',
};

// 09 §6.1 C-2 (T2): HOST is optional; when present it is kept.
describe('loadCloudEnv HOST [09 §6.1]', () => {
  it('leaves HOST undefined when unset', () => {
    expect(loadCloudEnv(base).HOST).toBeUndefined();
  });

  it('keeps HOST when present', () => {
    expect(loadCloudEnv({ ...base, HOST: '127.0.0.1' }).HOST).toBe('127.0.0.1');
  });

  it('refuses an empty HOST', () => {
    expect(() => loadCloudEnv({ ...base, HOST: '' })).toThrow();
  });
});
