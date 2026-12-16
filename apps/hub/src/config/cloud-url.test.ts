import { describe, expect, it } from 'vitest';
import { isInsecureCloudUrl } from './cloud-url';

// 09 §6.13 H-1 (T6): a cloud_base_url that is not https (outside loopback), or not a URL, is insecure.
describe('isInsecureCloudUrl [09 §6.13]', () => {
  it.each([
    ['https://pos.linecard.co', false],
    ['https://pos.linecard.co/v1', false],
    ['http://pos.linecard.co', true],
    ['http://127.0.0.1:4000', false],
    ['http://127.8.9.10:4000', false],
    ['http://localhost:4000', false],
    ['http://[::1]:4000', false],
    ['ftp://x', true],
    ['not a url', true],
    ['', true],
  ])('%s → %s', (url, insecure) => {
    expect(isInsecureCloudUrl(url)).toBe(insecure);
  });
});
