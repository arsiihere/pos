import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

// 02q §5.4, B-13: until the owner uploads photos in the cloud (plan task 15), they are put on the hub by hand: one file
// per dish or deal, `<data_dir>/media/items/<item_id>.webp|jpg|png`. Held in memory, so a phone never waits for the disk.

const TYPES: Record<string, string> = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
/** §5.4: the limit of a photo */
export const PHOTO_MAX_BYTES = 400 * 1024;

const signatureOk = (type: string, b: Buffer): boolean =>
  type === 'image/webp' ? b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' : type === 'image/png' ? b.readUInt32BE(0) === 0x89504e47 : b.readUInt16BE(0) === 0xffd8;

export interface Photo {
  type: string;
  body: Buffer;
}

export class GuestPhotos {
  private seen = '';
  private byItem = new Map<string, string>();
  private files = new Map<string, Photo>();

  constructor(
    private readonly dir: string,
    private readonly log: { warn(o: object, msg: string): void },
  ) {}

  /** Looks at the folder again; true when something is different. No folder = no photos. */
  async scan(): Promise<boolean> {
    const names = (await readdir(this.dir).catch(() => [])).filter((n) => TYPES[n.slice(n.lastIndexOf('.') + 1).toLowerCase()] !== undefined).sort();
    const facts = await Promise.all(names.map(async (name) => ({ name, s: await stat(join(this.dir, name)).catch(() => null) })));
    const seen = JSON.stringify(facts.map(({ name, s }) => [name, s?.size, s?.mtimeMs]));
    if (seen === this.seen) return false;
    const byItem = new Map<string, string>();
    const files = new Map<string, Photo>();
    for (const { name, s } of facts) {
      const dot = name.lastIndexOf('.');
      const type = TYPES[name.slice(dot + 1).toLowerCase()]!;
      const body = s === null || !s.isFile() || s.size > PHOTO_MAX_BYTES ? null : await readFile(join(this.dir, name)).catch(() => null);
      if (body === null || body.length < 12 || !signatureOk(type, body)) {
        this.log.warn({ file: name, bytes: s?.size ?? null }, 'guest photo left out: not a WebP, JPEG or PNG of at most 400 KB');
        continue;
      }
      const sha256 = createHash('sha256').update(body).digest('hex');
      byItem.set(name.slice(0, dot), sha256);
      files.set(sha256, { type, body });
    }
    this.seen = seen;
    this.byItem = byItem;
    this.files = files;
    return true;
  }

  of(id: string): string | null {
    return this.byItem.get(id) ?? null;
  }
  file(sha256: string): Photo | undefined {
    return this.files.get(sha256);
  }
  /** for the first screen, before a menu is read */
  any(): string | null {
    return this.byItem.values().next().value ?? null;
  }
  /** changes with every photo: part of the menu's ETag */
  get version(): string {
    return createHash('sha256').update(JSON.stringify([...this.byItem])).digest('hex').slice(0, 8);
  }
}
