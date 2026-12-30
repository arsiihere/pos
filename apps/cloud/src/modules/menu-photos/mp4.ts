// 02q §5.4 (B-32): what must be known of the owner's video before the phones get it. Every phone plays H.264; HEVC, which an
// iPhone writes by itself, stays black on many Android phones.

function* boxes(b: Buffer, from: number, to: number): Generator<{ type: string; from: number; to: number }> {
  let at = from;
  while (at + 8 <= to) {
    const short = b.readUInt32BE(at);
    const head = short === 1 ? 16 : 8;
    if (at + head > to) return;
    const size = short === 1 ? Number(b.readBigUInt64BE(at + 8)) : short === 0 ? to - at : short;
    if (size < head || at + size > to) return;
    yield { type: b.toString('latin1', at + 4, at + 8), from: at + head, to: at + size };
    at += size;
  }
}
const find = (b: Buffer, type: string, from: number, to: number) => {
  for (const x of boxes(b, from, to)) if (x.type === type) return x;
  return undefined;
};

/** null = not a whole MP4 file */
export function mp4Facts(b: Buffer): { seconds: number; h264: boolean } | null {
  if (b.length < 12 || b.toString('latin1', 4, 8) !== 'ftyp') return null;
  const moov = find(b, 'moov', 0, b.length);
  const mvhd = moov === undefined ? undefined : find(b, 'mvhd', moov.from, moov.to);
  if (moov === undefined || mvhd === undefined || find(b, 'mdat', 0, b.length) === undefined) return null;
  const long = b[mvhd.from] === 1;
  if (mvhd.to - mvhd.from < (long ? 32 : 20)) return null;
  const scale = b.readUInt32BE(mvhd.from + (long ? 20 : 12));
  const duration = long ? Number(b.readBigUInt64BE(mvhd.from + 24)) : b.readUInt32BE(mvhd.from + 16);
  if (scale === 0 || duration === 0) return null;
  const index = b.subarray(moov.from, moov.to);
  return { seconds: duration / scale, h264: index.includes('avc1') || index.includes('avc3') };
}
