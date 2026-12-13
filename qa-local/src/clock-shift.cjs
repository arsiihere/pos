// QA-only (QA22): the kit's "hub clock" setting. Loaded into the HUB process only (NODE_OPTIONS=--require, see
// qa.sh start_hub). When qa-local/.state/hub-clock.json holds {"offset_ms": N}, Date.now() and `new Date()` in the hub
// read the laptop's time + N, so a tester can run a day across midnight, or two business days on one calendar date,
// without touching the laptop's clock. The hub's own clock (apps/hub/src/lib/clock.ts) reads the wall time once at
// start and then counts on the monotonic timer, so the offset is taken at hub start: `qa.sh clock` restarts the hub.
// Clients follow the hub's time (hub_time), so every screen shows the shifted time. No file, or offset 0: no change.
// The offset only ever moves the clock forward (the hub refuses to run behind its last event); every reset
// (fresh / setup / rush / dinein / ready) deletes the file: real time again.
'use strict';
const fs = require('fs');
const path = require('path');
let offset = 0;
try {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', process.env.QA_KIT === 'b' ? '.state-b' : '.state', 'hub-clock.json'), 'utf8'));
  if (Number.isFinite(j.offset_ms)) offset = Math.trunc(j.offset_ms);
} catch {
  // no setting: real time
}
if (offset !== 0) {
  const RealDate = Date;
  class ShiftedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(RealDate.now() + offset);
      else super(...args);
    }
    static now() {
      return RealDate.now() + offset;
    }
  }
  ShiftedDate.UTC = RealDate.UTC;
  ShiftedDate.parse = RealDate.parse;
  globalThis.Date = ShiftedDate;
}
