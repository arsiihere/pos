import { afterEach, describe, expect, it } from 'vitest';
import { activity, isIdleExpired, type SessionRow } from '../../src/auth/session-store';
import { createTestHub, type TestHub } from './test-hub';

// ⚠️ D-21 follow-up (QA R3-22 CI, 05-qa28-hub-admin tablet): test hubs share one process and the same ids (testIdGen) and
// clock start, but `activity` (the in-memory touches, M5) is module state; a session touched in an earlier test hub kept a
// later hub's session with the same id alive past its idle time. Like `untrackedLineIds`, no touch leaks between test hubs.
describe('[01b M5] [D-21] test hubs — no session touch leaks from an earlier test hub', () => {
  let hub: TestHub | undefined;
  afterEach(async () => {
    await hub?.close();
    hub = undefined;
  });

  it('a touch left by an earlier hub does not keep the same session id alive in the next hub', async () => {
    const first = await createTestHub();
    const sessionId = first.deps.ids.next();
    activity.touch(sessionId, first.clock.branchNow() + 3_780_002);
    activity.deviceSeen('dev-from-earlier-hub', first.clock.branchNow() + 3_780_002);
    await first.close();

    hub = await createTestHub();
    expect(activity.get(sessionId)).toBeUndefined();
    expect(activity.deviceSeenAt('dev-from-earlier-hub')).toBeUndefined();
    const now = hub.clock.branchNow() + 3_780_002;
    const row = { session_id: sessionId, kind: 'admin', idle_ttl_ms: 180_000, last_activity_at: now - 180_001, ended_at: null } as unknown as SessionRow;
    expect(isIdleExpired(row, now)).toBe(true);
  });
});
