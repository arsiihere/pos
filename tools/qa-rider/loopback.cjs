/* eslint-disable no-undef, @typescript-eslint/no-require-imports -- node --require needs CommonJS */
// The product listens on every address, as a restaurant's hub must. In the QA kit it must not: every node process of the kit
// loads this file, and "every address" becomes 127.0.0.1. No product code changes. (As tools/qa-server/setup.sh writes it.)
const net = require('node:net');
const real = net.Server.prototype.listen;
const every = (h) => h === undefined || h === null || h === '' || h === '0.0.0.0' || h === '::';
net.Server.prototype.listen = function listen(...a) {
  const o = a[0];
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    if (o.port !== undefined && o.path === undefined && every(o.host)) a[0] = { ...o, host: '127.0.0.1' };
  } else if (typeof o === 'number' || (typeof o === 'string' && /^\d+$/.test(o))) {
    if (typeof a[1] === 'string') {
      if (every(a[1])) a[1] = '127.0.0.1';
    } else if (a[1] === undefined || a[1] === null) a.splice(1, 1, '127.0.0.1');
    else a.splice(1, 0, '127.0.0.1');
  }
  return real.apply(this, a);
};
