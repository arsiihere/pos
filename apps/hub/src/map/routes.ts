import { open, type FileHandle } from 'node:fs/promises';
import { DomainError } from '@pos/domain';
import type { FastifyInstance } from 'fastify';
import { mapPath } from './file.js';

// 12r v0.10 MP-1, row W-1: the city map, streamed (it can be hundreds of MB), with the byte ranges the map reader asks for.
// The file is opened for each request, so `map install` needs no restart and an answer never mixes two files.
// `no-store`: a browser must not join ranges of an old and a new map; the etag tells the reader that the file changed.

export function registerMapRoutes(app: FastifyInstance, deps: { config: { data_dir: string } }): void {
  // no HEAD twin: Fastify would read the whole file to answer it
  app.get('/staff/map/city.pmtiles', { config: { group: 'static' }, exposeHeadRoute: false }, async (request, reply) => {
    let file: FileHandle;
    try {
      file = await open(mapPath(deps.config.data_dir), 'r');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new DomainError('ROUTE_NOT_FOUND');
      throw error;
    }
    try {
      const { size, mtimeMs } = await file.stat();
      void reply
        .type('application/octet-stream')
        .header('accept-ranges', 'bytes')
        .header('cache-control', 'no-store')
        .header('etag', `"${size.toString(36)}-${Math.trunc(mtimeMs).toString(36)}"`);
      const header = request.headers.range;
      const range = header === undefined ? { start: 0, end: size - 1 } : parseRange(header, size);
      if (range === null) {
        await file.close();
        return reply.code(416).header('content-range', `bytes */${size}`).send();
      }
      if (header !== undefined) void reply.code(206).header('content-range', `bytes ${range.start}-${range.end}/${size}`);
      // the stream closes the file, also when the reader leaves
      return reply.header('content-length', range.end - range.start + 1).send(file.createReadStream(range));
    } catch (error) {
      await file.close();
      throw error;
    }
  });
}

/** One range: `a-b`, `a-` or `-n`. Null for any other form and for one outside the file. */
function parseRange(header: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (match === null) return null;
  const [, from = '', to = ''] = match;
  if (from === '' && to === '') return null;
  const start = from === '' ? Math.max(0, size - Number(to)) : Number(from);
  const end = from === '' || to === '' ? size - 1 : Math.min(Number(to), size - 1);
  return start > end ? null : { start, end };
}
