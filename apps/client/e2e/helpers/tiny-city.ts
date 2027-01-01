import { zxyToTileId } from 'pmtiles';

// 12r v0.10 MP-1: a made-up city as a real PMTiles v3 file with vector tiles in the Protomaps v4 names (`roads`, `water`,
// `landuse`, `places`; `kind`, `name`, `name:ur`), so that the browser test needs no big binary. Nothing is compressed.
// Zooms 11 and 12: each tile holds the same street grid, a canal and a park.

const ZOOMS = [11, 12];
const EXTENT = 4096;

const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  return [...out, n];
};
const bytes = (field: number, body: number[]): number[] => [(field << 3) | 2, ...varint(body.length), ...body];
const text = (field: number, s: string): number[] => bytes(field, [...new TextEncoder().encode(s)]);
const number = (field: number, n: number): number[] => [field << 3, ...varint(n)];
const zigzag = (n: number): number => (n < 0 ? -n * 2 - 1 : n * 2);

type XY = readonly [number, number];
interface Feature {
  /** 1 point, 2 line, 3 polygon */
  type: 1 | 2 | 3;
  at: XY[];
  tags: Record<string, string>;
}

function layer(name: string, features: Feature[]): number[] {
  const keys = [...new Set(features.flatMap((f) => Object.keys(f.tags)))];
  const values = [...new Set(features.flatMap((f) => Object.values(f.tags)))];
  const body = features.flatMap((f) => {
    const tags = Object.entries(f.tags).flatMap(([k, v]) => [...varint(keys.indexOf(k)), ...varint(values.indexOf(v))]);
    const [first, ...rest] = f.at as [XY, ...XY[]];
    const step = (a: XY, b: XY) => [...varint(zigzag(b[0] - a[0])), ...varint(zigzag(b[1] - a[1]))];
    const geometry = [9, ...step([0, 0], first), ...(rest.length === 0 ? [] : [...varint((rest.length << 3) | 2), ...rest.flatMap((p, i) => step(f.at[i]!, p))]), ...(f.type === 3 ? [15] : [])];
    return bytes(2, [...bytes(2, tags), ...number(3, f.type), ...bytes(4, geometry)]);
  });
  return bytes(3, [...number(15, 2), ...text(1, name), ...body, ...keys.flatMap((k) => text(3, k)), ...values.flatMap((v) => bytes(4, text(1, v))), ...number(5, EXTENT)]);
}

const road = (at: XY[], kind: string, name: string, ur: string): Feature => ({ type: 2, at, tags: { kind, name, 'name:ur': ur } });
const TILE = Uint8Array.from([
  ...layer('landuse', [{ type: 3, at: [[2200, 300], [2900, 300], [2900, 900], [2200, 900]], tags: { kind: 'park' } }]),
  ...layer('water', [{ type: 2, at: [[0, 3300], [1400, 3150], [2800, 3400], [4096, 3300]], tags: { kind: 'canal' } }]),
  ...layer('roads', [
    ...[500, 1200, 2700, 3700].flatMap((v) => [road([[0, v], [EXTENT, v]], 'minor_road', 'Garden Street', 'گارڈن سٹریٹ'), road([[v, 0], [v, EXTENT]], 'minor_road', 'Lake Lane', 'لیک لین')]),
    road([[0, 2000], [EXTENT, 2000]], 'major_road', 'Canal Road', 'کینال روڈ'),
    road([[2000, 0], [2000, EXTENT]], 'major_road', 'Main Boulevard', 'مین بلیوارڈ'),
  ]),
  ...layer('places', [{ type: 1, at: [[1500, 800]], tags: { kind: 'neighbourhood', name: 'Old Town', 'name:ur': 'اولڈ ٹاؤن' } }]),
]);

/** the 5 × 5 tiles around the point at each zoom, all the same bytes */
export function tinyCity(center: { lat: number; lng: number }): Buffer {
  const lat = (center.lat * Math.PI) / 180;
  const tiles: number[] = [];
  for (const z of ZOOMS) {
    const n = 2 ** z;
    const cx = Math.floor(((center.lng + 180) / 360) * n);
    const cy = Math.floor(((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n);
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) tiles.push(zxyToTileId(z, cx + dx, cy + dy));
  }
  tiles.sort((a, b) => a - b);
  // the directory: tile ids as steps, run lengths, byte lengths, offsets (+ 1)
  const root = [...varint(tiles.length), ...tiles.flatMap((id, i) => varint(id - (tiles[i - 1] ?? 0))), ...tiles.flatMap(() => varint(1)), ...tiles.flatMap(() => varint(TILE.length)), ...tiles.flatMap(() => varint(1))];
  const meta = new TextEncoder().encode(JSON.stringify({ name: 'tiny city', vector_layers: ['landuse', 'water', 'roads', 'places'].map((id) => ({ id, fields: {} })) }));
  const head = Buffer.alloc(127);
  head.write('PMTiles');
  head.writeUInt8(3, 7);
  const metaAt = 127 + root.length;
  const dataAt = metaAt + meta.length;
  [127, root.length, metaAt, meta.length, 0, 0, dataAt, TILE.length, tiles.length, tiles.length, 1].forEach((v, i) => head.writeBigUInt64LE(BigInt(v), 8 + i * 8));
  // not clustered; directory and tiles uncompressed; vector tiles; the zooms
  [0, 1, 1, 1, ZOOMS[0]!, ZOOMS.at(-1)!].forEach((v, i) => head.writeUInt8(v, 96 + i));
  const e7 = (v: number) => Math.round(v * 1e7);
  [center.lng - 0.2, center.lat - 0.2, center.lng + 0.2, center.lat + 0.2].forEach((v, i) => head.writeInt32LE(e7(v), 102 + i * 4));
  head.writeUInt8(ZOOMS.at(-1)!, 118);
  head.writeInt32LE(e7(center.lng), 119);
  head.writeInt32LE(e7(center.lat), 123);
  return Buffer.concat([head, Buffer.from(root), meta, TILE]);
}
