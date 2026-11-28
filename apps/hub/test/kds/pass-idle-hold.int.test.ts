import { afterEach, describe, expect, it } from 'vitest';
import { activity } from '../../src/auth/session-store';
import { sweepOnce } from '../../src/auth/session-sweeper';
import { swapBranchConfig } from '../../src/sync/branch-config-holder';
import { createTestHub, openSession, type TestHub } from '../helpers/test-hub';
import { COOK, FX, appendOrder, openDay, pairDevice, serveLines, signInCook } from './fixtures';

// ⚠️ 01b v1.15 §6.3a, 03b v1.0.22 §3.4a (owner 2026-11-29 QA-R4, ruling R4-1): a person signed in on a Pass device is
// never signed out by idle while the Pass point has an open bag (a live line — waiting, cooking or ready — of an order
// in the engine, not handed over). The hold is the hub's: the sweeper, every guarded request and the socket check
// read it. Once the last bag leaves, the role's idle time counts from then (the sweeper moved the activity forward
// while the hold lasted).

const IDLE = 300_000; // cookDirectory's Cook role: 5 min
let hub: TestHub;
afterEach(async () => {
  swapBranchConfig(null);
  activity.drain();
  await hub?.close();
});

const endReason = (sessionId: string): string | null =>
  (hub.deps.db.prepare('SELECT end_reason FROM staff_sessions WHERE session_id = ?').get(sessionId) as { end_reason: string | null }).end_reason;

async function sessionRead(device_token: string, session_token: string): Promise<number> {
  const res = await hub.app.inject({ method: 'GET', url: '/queries/session', headers: { authorization: `Bearer ${device_token}`, 'x-session-token': session_token } });
  return res.statusCode;
}

describe('[01b v1.15 §6.3a; 03b v1.0.22 §3.4a; R4-1] the Pass idle hold', () => {
  it('an open bag at the point holds the Pass session past its idle time; after the hand-over the idle time counts from then', async () => {
    hub = await createTestHub({ provisioned: true });
    const pass = await signInCook(hub, { pointId: 'P1' });
    openDay(hub);
    const { order_id } = appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });

    // 20 min with no tap: held (the sweeper and a request both see it)
    for (let i = 0; i < 4; i++) {
      hub.clock.advance(IDLE);
      expect(sweepOnce(hub.deps).ended).toEqual([]);
    }
    expect(endReason(pass.sessionId)).toBeNull();
    expect(await sessionRead(pass.token, pass.sessionToken)).toBe(200);

    // the bag is handed over: no open bag; the 5 min count from the last held sweep
    serveLines(hub, order_id, ['A1']);
    expect(sweepOnce(hub.deps).ended).toEqual([]);
    hub.clock.advance(IDLE - 2_000);
    expect(sweepOnce(hub.deps).ended).toEqual([]);
    hub.clock.advance(5_000);
    expect(sweepOnce(hub.deps).ended).toEqual([pass.sessionId]);
    expect(endReason(pass.sessionId)).toBe('idle_timeout');
  });

  it('a request after the idle time with an open bag is served (no SESSION_EXPIRED between sweeps)', async () => {
    hub = await createTestHub({ provisioned: true });
    const pass = await signInCook(hub, { pointId: 'P1' });
    openDay(hub);
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'A1', item_id: FX.piece }] });
    hub.clock.advance(IDLE * 3);
    expect(await sessionRead(pass.token, pass.sessionToken)).toBe(200);
    expect(endReason(pass.sessionId)).toBeNull();
  });

  it('no hold: a Pass with no open bag, and a tablet with no point while P1 has a bag, sign out after the idle time', async () => {
    hub = await createTestHub({ provisioned: true });
    const pass = await signInCook(hub, { pointId: 'P1' });
    const idlePass = openSession(hub, { kind: 'staff', staffId: 'S_WAIT', deviceId: pairDevice(hub, { type: 'tablet' }).deviceId });
    openDay(hub);
    hub.clock.advance(IDLE + 1);
    // no open bag anywhere: the Pass person goes too
    expect(sweepOnce(hub.deps).ended.sort()).toEqual([pass.sessionId, idlePass.sessionId].sort());

    const again = openSession(hub, { kind: 'staff', staffId: COOK.staff, deviceId: pass.deviceId });
    const plain = openSession(hub, { kind: 'staff', staffId: 'S_WAIT', deviceId: pairDevice(hub, { type: 'tablet' }).deviceId });
    appendOrder(hub, { order_type: 'takeaway', lines: [{ order_item_id: 'B1', item_id: FX.piece }] });
    hub.clock.advance(IDLE + 1);
    expect(sweepOnce(hub.deps).ended).toEqual([plain.sessionId]);
    expect(endReason(again.sessionId)).toBeNull();
  });
});
