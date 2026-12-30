import { gzipSync } from 'node:zlib';
import { DomainError, ErrorCatalogue } from '@pos/domain';
import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors, serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Clock } from '../lib/clock.js';
import { CSP, GUEST_DIST_DIR, loadClientFiles, withMeta } from '../lib/client-dist.js';
import type { IdGen } from '../lib/ids.js';
import { CartOpSchema } from './cart.js';
import { guestLimits, type Buckets, type GuestLimits } from './limits.js';
import type { GuestService, GuestStream, Who } from './service.js';

// 02q §6.1: the guest door, a server of its own on the hub's private address. It has exactly these routes; the staff's
// server has none of them and keeps its guest-network guard on everything (M63).

const BODY_LIMIT = 4096;
/** 350 seats: up to 400 phones, each with the stream and up to five loading */
const SOCKETS = 2400;
const SOCKETS_PER_ADDRESS = 16;
const SLOW_CLIENT_MS = 10_000;

const Name = z.string().max(200); // cut to 20 characters by V-10
const PartySize = z.number().int().min(1).max(50);
const JoinBody = z.object({ code: z.string().min(1).max(40), token: z.string().max(200).optional(), new_token: z.string().regex(/^[0-9a-f]{64}$/).optional(), name: Name.optional(), party_size: PartySize.optional(), together: z.boolean().optional(), asked: z.string().max(64).optional() }).strict();
const MeBody = z.object({ name: Name.optional(), party_size: PartySize.optional() }).strict();
const CartBody = z.object({ op_id: z.string().min(1).max(64), op: CartOpSchema }).strict();
const QuoteBody = z.object({ drop_refused: z.boolean().optional(), for: z.literal('popup').optional(), serve: z.enum(['sync', 'immediate']).optional() }).strict();
const SendId = z.string().min(8).max(64);
const SendBody = z.object({ send_id: SendId, quote_hash: z.string().max(64), serve: z.enum(['sync', 'immediate']) }).strict();
const UndoBody = z.object({ send_id: SendId }).strict();

const CallBody = z.object({ shortcut_id: z.string().min(1).max(64) }).strict();
const ShownBody = z.object({ from_item_id: z.string().min(1).max(64), item_id: z.string().min(1).max(64) }).strict();
const AskBillBody = z.object({ mode_id: z.string().min(1).max(64) }).strict();

export interface GuestDoorOptions {
  service: GuestService;
  clock: Clock;
  ids: IdGen;
  /** `<address>:<port>`, the only Host it answers to */
  host: string;
  log: FastifyInstance['log'];
  limits?: GuestLimits;
  /** tests: a build of their own */
  pageDir?: string;
}

const takesGzip = (request: FastifyRequest): boolean => /\bgzip\b/.test(String(request.headers['accept-encoding'] ?? ''));
const bearer = (request: FastifyRequest): string | undefined => /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1];

/** one piece, as players ask for it; null = outside the file */
export function pieceOf(range: string | undefined, bytes: number): { from: number; to: number } | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? '');
  if (m === null || (m[1] === '' && m[2] === '')) return { from: 0, to: bytes - 1 };
  const from = m[1] === '' ? Math.max(0, bytes - Number(m[2])) : Number(m[1]);
  const to = m[1] === '' || m[2] === '' ? bytes - 1 : Math.min(bytes - 1, Number(m[2]));
  return from > to ? null : { from, to };
}

export function buildGuestDoor(o: GuestDoorOptions): FastifyInstance {
  const { service, clock } = o;
  const limits = o.limits ?? guestLimits();
  const app = Fastify({
    loggerInstance: o.log,
    // 200 phones; refusals are not logged either: a guest's name or note must never be (§7.4)
    logController: new LogController({ disableRequestLogging: true }),
    genReqId: () => o.ids.next(),
    bodyLimit: BODY_LIMIT,
    requestTimeout: SLOW_CLIENT_MS,
    http: { headersTimeout: SLOW_CLIENT_MS },
    exposeHeadRoutes: false,
    forceCloseConnections: true,
  }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  limitSockets(app as unknown as FastifyInstance);

  const answer = (reply: FastifyReply, code: keyof typeof ErrorCatalogue, details: Record<string, unknown>, request_id: string) => {
    const { status } = ErrorCatalogue[code];
    const wait = details['retry_after_ms'];
    if (status === 429 && typeof wait === 'number') void reply.header('retry-after', String(Math.ceil(wait / 1000)));
    return reply.status(status).send({ error: { code, message: code, details, request_id } });
  };
  app.setNotFoundHandler((request, reply) => answer(reply, 'ROUTE_NOT_FOUND', {}, String(request.id)));
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof DomainError) return answer(reply, error.code, error.details, String(request.id));
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issues = error.validation.map((i) => ({ path: i.instancePath.replace(/^\//, '').replaceAll('/', '.'), message: i.message ?? 'invalid' }));
      return answer(reply, 'VALIDATION_FAILED', { issues }, String(request.id));
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== undefined && status >= 400 && status < 500) return answer(reply, status === 413 ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_FAILED', status === 413 ? { limit_bytes: BODY_LIMIT } : { issues: [] }, String(request.id));
    request.log.error({ err: error, request_id: request.id }, 'guest door: unhandled error');
    return answer(reply, 'INTERNAL_ERROR', {}, String(request.id));
  });

  const spend = (bucket: Buckets, key: string): void => {
    const retry_after_ms = bucket.take(key, clock.branchNow());
    if (retry_after_ms > 0) throw new DomainError('RATE_LIMITED', { retry_after_ms });
  };
  // §6.1 order of checks: host → ingress limit → (enabled and provisioned: else this server does not run) → token → …
  app.addHook('onRequest', async (request) => {
    if (request.headers.host !== o.host) throw new DomainError('HOST_NOT_ALLOWED');
    spend(limits.address, request.ip);
  });
  const who = (request: FastifyRequest): Who => service.who(bearer(request));
  /** … → member's limit → state */
  const tapping = (request: FastifyRequest): Who => {
    const w = who(request);
    spend(limits.member, w.member.member_id);
    spend(limits.visit, w.visit.visit_id);
    return w;
  };

  /** the taps of the others must never stand in the way of Undo */
  const undoing = (request: FastifyRequest): Who => {
    const w = who(request);
    spend(limits.member, w.member.member_id);
    return w;
  };

  // the page and its files: read once at the start, so a page load never waits for the disk (§7.2)
  const files = loadClientFiles(app as unknown as FastifyInstance, o.pageDir ?? GUEST_DIST_DIR);
  const file = (reply: FastifyReply, name: string, meta: Record<string, string> | null = null, body?: Buffer): FastifyReply => {
    const f = files.get(name);
    if (f === undefined) throw new DomainError('ROUTE_NOT_FOUND');
    return reply.header('content-security-policy', CSP).header('referrer-policy', 'no-referrer').header('cache-control', f.cache).type(f.type).send(body ?? withMeta(f.body, meta));
  };
  // P-1: which of the two looks; the page is read before any menu is
  const look = () => ({ 'qr-template': service.settings().template });
  app.get('/q', async (_request, reply) => file(reply, 'index.html', look()));
  // B-13: a dead card says so at once, and the first screen names the table; the page still joins only by its own request
  app.get('/q/:code', async (request, reply) => {
    const table_id = service.tableOfCode((request.params as { code: string }).code);
    // who guesses gets the page without a word about the code
    if (table_id === undefined && limits.wrongCode.take(request.ip, clock.branchNow()) > 0) return file(reply, 'index.html', look());
    return file(reply, 'index.html', { 'qr-table': table_id === undefined ? '' : service.nameOfTable(table_id), 'qr-photo': service.photos.any() ?? '', ...look(), ...(service.settings().enabled ? {} : { 'qr-off': '1' }) });
  });
  // §8.1: the script and the styles go packed, once for all phones; fonts and photos are packed already
  const small = new Map([...files].filter(([name]) => /^assets\/.*\.(js|css)$/.test(name)).map(([name, f]) => [name, gzipSync(f.body)]));
  app.get('/g/assets/*', async (request, reply) => {
    const name = `assets/${(request.params as { '*': string })['*']}`;
    const gzip = small.get(name);
    if (gzip === undefined || !takesGzip(request)) return file(reply, name);
    void reply.header('content-encoding', 'gzip').header('vary', 'accept-encoding');
    return file(reply, name, null, gzip);
  });

  app.get('/g/v1/media/:sha256', async (request, reply) => {
    const { sha256 } = request.params as { sha256: string };
    const photo = service.photos.file(sha256);
    void reply.header('cache-control', 'public, max-age=31536000, immutable').header('x-content-type-options', 'nosniff');
    if (photo === undefined) {
      // B-32: a video goes out in the pieces the phone asks for; an iPhone plays nothing without them
      const film = service.photos.film(sha256);
      if (film === undefined) throw new DomainError('ROUTE_NOT_FOUND');
      const piece = pieceOf(request.headers.range, film.bytes);
      if (piece === null) return reply.status(416).header('content-range', `bytes */${film.bytes}`).send();
      if (request.headers.range !== undefined) void reply.status(206).header('content-range', `bytes ${piece.from}-${piece.to}/${film.bytes}`);
      return reply.header('accept-ranges', 'bytes').header('content-length', piece.to - piece.from + 1).type(film.type).send(film.read(piece.from, piece.to));
    }
    return reply.type(photo.type).send(photo.body);
  });

  app.post('/g/v1/join', { schema: { body: JoinBody } }, async (request) => {
    const table_id = service.tableOfCode(request.body.code);
    if (table_id === undefined) {
      spend(limits.wrongCode, request.ip);
      throw new DomainError('QR_CODE_INVALID');
    }
    const { token, new_token, name, party_size, together, asked, code } = request.body;
    const isNew = !service.isHere(new_token, table_id) && !service.isHere(token, table_id);
    if (isNew) {
      spend(limits.joinAddress, request.ip);
      spend(limits.joinTable, table_id);
    }
    const join = () => service.join({ code, ...(token === undefined ? {} : { token }), ...(new_token === undefined ? {} : { new_token }), ...(asked === undefined ? {} : { asked }), ...(name === undefined ? {} : { name }), ...(party_size === undefined ? {} : { party_size }), ...(together === undefined ? {} : { together }) });
    let joined: ReturnType<typeof join>;
    try {
      joined = join();
    } catch (err) {
      // V-1a (B-7): a No to a seated party made nobody
      if (isNew && err instanceof DomainError && err.details['reason'] === 'ask_staff') limits.joinTable.giveBack(table_id);
      throw err;
    }
    // "Are you together?" made nobody: a big party must not use up its table's joins with the question
    if (isNew && 'ask' in joined) limits.joinTable.giveBack(table_id);
    return { data: joined };
  });

  app.get('/g/v1/me', async (request) => {
    const w = who(request);
    return { data: w.visit.state === 'ENDED' ? service.endedOf(w.visit) : { view: service.view(w.visit, w.member) } };
  });

  app.patch('/g/v1/me', { schema: { body: MeBody } }, async (request) => {
    const w = tapping(request);
    service.allow(w.visit, 'name');
    return { data: { view: service.patchMe(w, request.body) } };
  });

  app.post('/g/v1/here', async (request, reply) => {
    const w = tapping(request);
    if (w.visit.state !== 'ENDED') service.touch(w.visit.visit_id);
    return reply.status(204).send();
  });

  app.post('/g/v1/cart', { schema: { body: CartBody } }, async (request) => {
    const w = tapping(request);
    service.allow(w.visit, 'cart');
    return { data: { cart: service.cartOp(w, request.body.op_id, request.body.op) } };
  });

  app.post('/g/v1/quote', { schema: { body: QuoteBody } }, async (request) => {
    const w = tapping(request);
    service.allow(w.visit, 'quote');
    return { data: service.quote(w, request.body) };
  });

  // the state is looked at in the service: a repeat of a sent round is answered first (S-1)
  app.post('/g/v1/send', { schema: { body: SendBody } }, async (request) => ({ data: service.send(tapping(request), request.body) }));
  app.post('/g/v1/undo', { schema: { body: UndoBody } }, async (request) => ({ data: service.undo(undoing(request), request.body.send_id) }));

  app.post('/g/v1/call', { schema: { body: CallBody } }, async (request) => {
    const w = tapping(request);
    service.allow(w.visit, 'call');
    return { data: service.call(w, request.body.shortcut_id) };
  });
  app.post('/g/v1/ask-bill', { schema: { body: AskBillBody } }, async (request) => {
    const w = tapping(request);
    service.allow(w.visit, 'ask_bill');
    return { data: service.askBill(w, request.body.mode_id) };
  });

  // G-4: it stood on a phone; nobody waits for the answer
  app.post('/g/v1/suggestion-shown', { schema: { body: ShownBody } }, async (request) => {
    tapping(request);
    service.suggestionShown(request.body);
    return { data: {} };
  });

  app.get('/g/v1/bill', async (request, reply) => {
    const w = tapping(request);
    service.allow(w.visit, 'bill');
    void reply.header('cache-control', 'no-store');
    return { data: service.bill(w) };
  });

  // §3.12: the same, to keep. The page fetches it with its token, so no address opens a bill
  app.get('/g/v1/bill.pdf', async (request, reply) => {
    const w = tapping(request);
    service.allow(w.visit, 'bill');
    const pdf = service.billPdf(w);
    if (pdf === null) throw new DomainError('ROUTE_NOT_FOUND');
    return reply.header('cache-control', 'no-store').header('x-content-type-options', 'nosniff').type('application/pdf').send(await pdf);
  });

  let packed: { etag: string; plain: Buffer; gzip: Buffer } | null = null;
  app.get('/g/v1/menu', async (request, reply) => {
    service.allow(who(request).visit, 'menu');
    const { etag, menu } = service.menu();
    void reply.header('etag', etag).header('cache-control', 'private, no-cache').header('vary', 'accept-encoding');
    if (request.headers['if-none-match'] === etag) return reply.status(304).send();
    // §7.2: packed once for all phones
    if (packed?.etag !== etag) {
      const plain = Buffer.from(JSON.stringify({ data: menu }));
      packed = { etag, plain, gzip: gzipSync(plain) };
    }
    void reply.type('application/json; charset=utf-8');
    return takesGzip(request) ? reply.header('content-encoding', 'gzip').send(packed.gzip) : reply.send(packed.plain);
  });

  app.get('/g/v1/stream', async (request, reply) => {
    const w = who(request);
    service.allow(w.visit, 'stream');
    service.menu(); // refuses while it still can: after the hijack nobody answers for us
    reply.hijack();
    const { raw } = reply;
    raw.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    raw.write('retry: 2000\n\n');
    let closed = false;
    const stream: GuestStream = {
      send(event, data) {
        // a phone that does not read is cut off: its next connect gets the whole view again
        if (closed) return;
        if (raw.writableLength > 256 * 1024) return this.close();
        raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      },
      close() {
        if (closed) return;
        closed = true;
        raw.end();
      },
    };
    const leave = service.open(w, stream);
    raw.on('close', () => {
      closed = true;
      leave();
    });
    raw.on('error', () => undefined);
  });

  return app as unknown as FastifyInstance;
}

/** §7.1: open sockets in all and per address. The one too many is closed without an answer. */
function limitSockets(app: FastifyInstance): void {
  app.server.maxConnections = SOCKETS;
  const open = new Map<string, number>();
  app.server.on('connection', (socket) => {
    const address = socket.remoteAddress ?? '';
    const n = (open.get(address) ?? 0) + 1;
    open.set(address, n);
    socket.on('close', () => {
      const left = (open.get(address) ?? 1) - 1;
      if (left <= 0) open.delete(address);
      else open.set(address, left);
    });
    if (n > SOCKETS_PER_ADDRESS) socket.destroy();
  });
}
