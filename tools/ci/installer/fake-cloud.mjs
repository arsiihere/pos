/* global process */
// 10 v0.23 BR-42 (R2-3): a stand-in cloud on 127.0.0.1 for the Windows installer job, so the REAL setup path
// (`POST /setup/provision` on the installed hub, src/setup/provision.ts) provisions a hub running as NT SERVICE\PosHub.
// Builtins only. It answers:
//   POST /v1/hubs/register  a new branch each call (new_branch, an empty staff directory, a fresh branch id)
//   POST /v1/hubs/confirm   200
//   anything else           404 ROUTE_NOT_FOUND (the hub's sync calls just log it); every answer carries a Date
//                           header (node:http), which the launcher's clock check (A31) reads.
// Each request is one JSON line on stdout.
//   node fake-cloud.mjs <port>
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.argv[2] ?? '18099');
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const branchId = () => `01K${[...randomBytes(23)].map((b) => CROCKFORD[b % 32]).join('')}`;
let branches = 0;

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), method: req.method, url: req.url })}\n`);
    if (req.method === 'POST' && req.url === '/v1/hubs/register') {
      branches += 1;
      return send(res, 200, {
        data: {
          tenant_id: 'ci-tenant',
          branch_id: branchId(),
          branch_name: `CI branch ${branches}`,
          currency_code: 'PKR',
          kind: 'new_branch',
          branch_api_key: randomBytes(24).toString('hex'),
          directory: { directory_version: 1, staff: [], roles: [], responsibilities: [] },
        },
      });
    }
    if (req.method === 'POST' && req.url === '/v1/hubs/confirm') return send(res, 200, { data: { confirmed: true } });
    return send(res, 404, { error: { code: 'ROUTE_NOT_FOUND', message: 'not in the CI cloud', details: {} } });
  });
}).listen(port, '127.0.0.1', () => process.stdout.write(`${JSON.stringify({ listening: port })}\n`));
