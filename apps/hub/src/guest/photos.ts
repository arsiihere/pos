import { createHash } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// 02q §5.4 (B-13, B-17): the photos of the menu. The owner's own come from the cloud: the snapshot names them, each file is
// fetched once into `<data_dir>/media/files/<sha256>` and stays there without the internet. Where a dish has none there, a
// file put on the hub by hand counts: `<data_dir>/media/items/<item_id or deal_id>.webp|jpg|png`. The photos are held in memory,
// so a phone never waits for the disk; the videos (B-32) stay on it and go out in the pieces a phone asks for.

const TYPES: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
/** §5.4: the limit of a photo */
export const PHOTO_MAX_BYTES = 400 * 1024;

const signatureOk = (type: string, b: Buffer): boolean =>
  type === 'image/webp' ? b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' : type === 'image/png' ? b.readUInt32BE(0) === 0x89504e47 : b.readUInt16BE(0) === 0xffd8;

export interface Photo {
  type: string;
  body: Buffer;
}

/** what the snapshot names */
export interface WantedPhoto {
  kind: string;
  target_id: string;
  sha256: string;
  content_type: string;
}
/** B-32 */
const VIDEO_TYPE = 'video/mp4';
const VIDEO_MAX_BYTES = 8 * 1024 * 1024;
/** P-4: only up to here does it play by itself */
const SMALL_BYTES = 1536 * 1024;
const DAY_MS = 86_400_000;
/** §5.4: how long a file stays that no config names */
const KEEP_DAYS = 7;
const shaOf = (b: Buffer) => createHash('sha256').update(b).digest('hex');

export class GuestPhotos {
  private seen = '';
  private hand: { byItem: Map<string, string>; files: Map<string, Photo> } = { byItem: new Map(), files: new Map() };
  private byItem = new Map<string, string>();
  private files = new Map<string, Photo>();
  /** target → its file on the disk, whole and checked */
  private films = new Map<string, { sha256: string; bytes: number }>();

  constructor(
    /** `<data_dir>/media` */
    private readonly root: string,
    private readonly log: { warn(o: object, msg: string): void },
    private readonly fetch: (sha256: string) => Promise<Buffer | null>,
  ) {}

  /** Looks at both again; true when something is different. A file that cannot be had now is asked for at the next look. */
  async scan(wanted: readonly WantedPhoto[], now: number): Promise<boolean> {
    const before = this.version;
    await this.scanHand();
    const own = new Map<string, string>();
    const files = new Map<string, Photo>();
    // the cloud is away: the rest is not asked for in this look
    let away = false;
    for (const w of wanted.filter((x) => x.kind === 'photo')) {
      let body = this.files.get(w.sha256)?.body ?? (await this.stored(w));
      if (body === null && !away)
        body = await this.get(w, now).catch((err: unknown) => {
          away = true;
          this.log.warn({ err: (err as Error).message }, 'guest photos: the cloud cannot be reached');
          return null;
        });
      if (body === null) continue;
      own.set(w.target_id, w.sha256);
      files.set(w.sha256, { type: w.content_type, body });
    }
    this.byItem = new Map([...this.hand.byItem, ...own]);
    this.files = new Map([...this.hand.files, ...files]);
    const films = new Map<string, { sha256: string; bytes: number }>();
    const known = new Map([...this.films.values()].map((f) => [f.sha256, f]));
    for (const w of wanted.filter((x) => x.kind === 'video')) {
      let film = known.get(w.sha256) ?? null;
      if (film !== null && !((await stat(this.path(w.sha256)).catch(() => null))?.size === film.bytes)) film = null;
      let body = film === null ? await this.stored(w) : null;
      if (film === null && body === null && !away)
        body = await this.get(w, now).catch((err: unknown) => {
          away = true;
          this.log.warn({ err: (err as Error).message }, 'guest videos: the cloud cannot be reached');
          return null;
        });
      film ??= body === null ? null : { sha256: w.sha256, bytes: body.length };
      if (film !== null) films.set(w.target_id, film);
    }
    this.films = films;
    await this.tidy(new Set(wanted.map((w) => w.sha256)), now);
    return this.version !== before;
  }

  private path(name: string): string {
    return join(this.root, 'files', name);
  }
  private good(w: WantedPhoto, b: Buffer): boolean {
    const fits = w.kind === 'video' ? b.length <= VIDEO_MAX_BYTES && w.content_type === VIDEO_TYPE : b.length <= PHOTO_MAX_BYTES && Object.values(TYPES).includes(w.content_type) && signatureOk(w.content_type, b);
    return b.length >= 12 && fits && shaOf(b) === w.sha256;
  }
  private async stored(w: WantedPhoto): Promise<Buffer | null> {
    const b = await readFile(this.path(w.sha256)).catch(() => null);
    return b !== null && this.good(w, b) ? b : null;
  }
  private async get(w: WantedPhoto, now: number): Promise<Buffer | null> {
    const b = await this.fetch(w.sha256);
    if (b === null) return null;
    if (!this.good(w, b)) {
      this.log.warn({ sha256: w.sha256, bytes: b.length }, 'guest photo left out: not the file the menu names');
      return null;
    }
    // whole or not at all: a hub that stops while it writes finds no half file
    await mkdir(this.path(''), { recursive: true });
    await writeFile(this.path(`${w.sha256}.part`), b);
    await utimes(this.path(`${w.sha256}.part`), now / 1000, now / 1000);
    await rename(this.path(`${w.sha256}.part`), this.path(w.sha256));
    return b;
  }
  /** a file that is named is marked once a day; one that was not for 7 days goes */
  private async tidy(named: ReadonlySet<string>, now: number): Promise<void> {
    for (const name of await readdir(this.path('')).catch(() => [])) {
      const age = now - ((await stat(this.path(name)).catch(() => null))?.mtimeMs ?? now);
      if (named.has(name)) {
        if (age >= DAY_MS) await utimes(this.path(name), now / 1000, now / 1000).catch(() => undefined);
      } else if (age >= KEEP_DAYS * DAY_MS) await unlink(this.path(name)).catch(() => undefined);
    }
  }

  private async scanHand(): Promise<void> {
    const dir = join(this.root, 'items');
    const names = (await readdir(dir).catch(() => [])).filter((n) => TYPES[n.slice(n.lastIndexOf('.') + 1).toLowerCase()] !== undefined).sort();
    const facts = await Promise.all(names.map(async (name) => ({ name, s: await stat(join(dir, name)).catch(() => null) })));
    const seen = JSON.stringify(facts.map(({ name, s }) => [name, s?.size, s?.mtimeMs]));
    if (seen === this.seen) return;
    const byItem = new Map<string, string>();
    const files = new Map<string, Photo>();
    for (const { name, s } of facts) {
      const dot = name.lastIndexOf('.');
      const type = TYPES[name.slice(dot + 1).toLowerCase()]!;
      const body = s === null || !s.isFile() || s.size > PHOTO_MAX_BYTES ? null : await readFile(join(dir, name)).catch(() => null);
      if (body === null || body.length < 12 || !signatureOk(type, body)) {
        this.log.warn({ file: name, bytes: s?.size ?? null }, 'guest photo left out: not a WebP, JPEG or PNG of at most 400 KB');
        continue;
      }
      const sha256 = shaOf(body);
      byItem.set(name.slice(0, dot), sha256);
      files.set(sha256, { type, body });
    }
    this.seen = seen;
    this.hand = { byItem, files };
  }

  of(id: string): string | null {
    return this.byItem.get(id) ?? null;
  }
  file(sha256: string): Photo | undefined {
    return this.files.get(sha256);
  }
  /** B-32 */
  video(id: string): { sha256: string; small: boolean } | null {
    const f = this.films.get(id);
    return f === undefined ? null : { sha256: f.sha256, small: f.bytes <= SMALL_BYTES };
  }
  film(sha256: string): { type: string; bytes: number; read(from: number, to: number): ReadStream } | undefined {
    const f = [...this.films.values()].find((x) => x.sha256 === sha256);
    return f === undefined ? undefined : { type: VIDEO_TYPE, bytes: f.bytes, read: (start, end) => createReadStream(this.path(sha256), { start, end }) };
  }
  /** for the first screen, before a menu is read */
  any(): string | null {
    return this.byItem.values().next().value ?? null;
  }
  /** changes with every photo: part of the menu's ETag */
  get version(): string {
    return createHash('sha256').update(JSON.stringify([[...this.byItem], [...this.films].map(([id, f]) => [id, f.sha256])])).digest('hex').slice(0, 8);
  }
}
