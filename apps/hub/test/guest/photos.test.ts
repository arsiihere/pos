import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GuestPhotos, PHOTO_MAX_BYTES, type WantedPhoto } from '../../src/guest/photos';

// 02q §5.4 (B-17): the owner's photos on the hub.
const DAY = 86_400_000;
const NOW = 1_798_000_000_000;
const webp = (text: string, size = 0) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.from(text), Buffer.alloc(size)]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const named = (target_id: string, b: Buffer): WantedPhoto => ({ target_id, sha256: sha(b), content_type: 'image/webp' });

let root: string;
let cloud: Map<string, Buffer>;
let away: boolean;
let asked: string[];
const photos = () =>
  new GuestPhotos(root, { warn: () => undefined }, (s) => {
    asked.push(s);
    return away ? Promise.reject(new Error('away')) : Promise.resolve(cloud.get(s) ?? null);
  });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'photos-'));
  cloud = new Map();
  away = false;
  asked = [];
});
afterEach(() => rmSync(root, { recursive: true }));

describe('02q §5.4: photos from the cloud', () => {
  it('each is fetched once; the next hub start needs no internet', async () => {
    const [a, b] = [webp('a'), webp('b')];
    for (const x of [a, b]) cloud.set(sha(x), x);
    const p = photos();
    expect(await p.scan([named('I1', a), named('D1', b)], NOW)).toBe(true);
    expect([p.of('I1'), p.of('D1'), p.file(sha(a))?.type]).toEqual([sha(a), sha(b), 'image/webp']);
    expect(await p.scan([named('I1', a), named('D1', b)], NOW)).toBe(false);
    expect(asked).toHaveLength(2);
    away = true;
    const again = photos();
    await again.scan([named('I1', a), named('D1', b)], NOW);
    expect([again.of('I1'), asked.length]).toEqual([sha(a), 2]);
  });

  it('the cloud is away: asked once, not for each; the rest of the menu stands; next look it comes', async () => {
    const [a, b] = [webp('a'), webp('b')];
    for (const x of [a, b]) cloud.set(sha(x), x);
    away = true;
    const p = photos();
    expect(await p.scan([named('I1', a), named('I2', b)], NOW)).toBe(false);
    expect([p.of('I1'), asked.length]).toEqual([null, 1]);
    away = false;
    expect(await p.scan([named('I1', a), named('I2', b)], NOW)).toBe(true);
    expect(p.of('I2')).toBe(sha(b));
  });

  it('another file than the one that is named, too big a one, a spoilt one on the disk: left out or fetched again', async () => {
    const [a, big] = [webp('a'), webp('x', PHOTO_MAX_BYTES)];
    cloud.set(sha(a), webp('something else'));
    cloud.set(sha(big), big);
    const p = photos();
    await p.scan([named('I1', a), named('I2', big)], NOW);
    expect([p.of('I1'), p.of('I2')]).toEqual([null, null]);
    cloud.set(sha(a), a);
    mkdirSync(join(root, 'files'), { recursive: true });
    writeFileSync(join(root, 'files', sha(a)), 'half');
    await p.scan([named('I1', a)], NOW);
    expect(p.of('I1')).toBe(sha(a));
  });

  it('the owner’s photo counts before the one put here by hand; without it the hand’s is back', async () => {
    const [hand, own] = [webp('hand'), webp('own')];
    mkdirSync(join(root, 'items'), { recursive: true });
    writeFileSync(join(root, 'items', 'I1.webp'), hand);
    cloud.set(sha(own), own);
    const p = photos();
    await p.scan([named('I1', own)], NOW);
    expect(p.of('I1')).toBe(sha(own));
    expect(await p.scan([], NOW)).toBe(true);
    expect(p.of('I1')).toBe(sha(hand));
  });

  it('a file that no menu names goes after 7 days, one that is named stays', async () => {
    const [a, b] = [webp('a'), webp('b')];
    for (const x of [a, b]) cloud.set(sha(x), x);
    const p = photos();
    await p.scan([named('I1', a), named('I2', b)], NOW);
    for (let d = 1; d <= 9; d += 1) await p.scan([named('I1', a)], NOW + d * DAY);
    expect(readdirSync(join(root, 'files'))).toEqual([sha(a)]);
    expect(existsSync(join(root, 'files', sha(b)))).toBe(false);
  });
});
