import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pieceOf } from '../../src/guest/listener';
import { GuestPhotos, PHOTO_MAX_BYTES, type WantedPhoto } from '../../src/guest/photos';

// 02q §5.4 (B-17): the owner's photos on the hub.
const DAY = 86_400_000;
const NOW = 1_798_000_000_000;
const webp = (text: string, size = 0) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.from(text), Buffer.alloc(size)]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const named = (target_id: string, b: Buffer): WantedPhoto => ({ target_id, kind: 'photo', sha256: sha(b), content_type: 'image/webp' });
const film = (target_id: string, b: Buffer): WantedPhoto => ({ target_id, kind: 'video', sha256: sha(b), content_type: 'video/mp4' });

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

  it('[02q B-32] a video is fetched once and stays on the disk; the menu hears of it; a damaged one is fetched again; one over 1.5 MB is not small', async () => {
    const [a, big] = [Buffer.from('....ftypisom-the-film'), Buffer.alloc(1536 * 1024 + 1, 7)];
    for (const x of [a, big]) cloud.set(sha(x), x);
    const p = photos();
    const none = p.version;
    expect(await p.scan([film('I1', a), film('D1', big)], NOW)).toBe(true);
    expect(p.version).not.toBe(none);
    expect([p.video('I1'), p.video('D1'), p.video('I2'), p.of('I1')]).toEqual([{ sha256: sha(a), small: true }, { sha256: sha(big), small: false }, null, null]);
    const read = async (from: number, to: number) => Buffer.concat(await p.film(sha(a))!.read(from, to).toArray()).toString();
    expect(await read(4, 7)).toBe('ftyp');
    expect(await p.scan([film('I1', a), film('D1', big)], NOW)).toBe(false);
    expect(asked).toHaveLength(2);
    writeFileSync(join(root, 'files', sha(a)), 'cut');
    await p.scan([film('I1', a), film('D1', big)], NOW);
    expect(asked).toHaveLength(3);
    expect(await read(4, 7)).toBe('ftyp');
    away = true;
    const again = photos();
    await again.scan([film('I1', a), film('D1', big)], NOW);
    expect(again.video('I1')).not.toBeNull();
    expect(await again.scan([], NOW)).toBe(true);
    expect(again.film(sha(a))).toBeUndefined();
  });

  it('[02q B-32] the piece a player asks for', () => {
    expect([undefined, 'bytes=0-1', 'bytes=5-', 'bytes=-3', 'bytes=2-900', 'bytes=10-', 'bytes=0-1,4-5', 'lines=1-2'].map((r) => pieceOf(r, 10))).toEqual([{ from: 0, to: 9 }, { from: 0, to: 1 }, { from: 5, to: 9 }, { from: 7, to: 9 }, { from: 2, to: 9 }, null, { from: 0, to: 9 }, { from: 0, to: 9 }]);
  });
});
