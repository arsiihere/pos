import { DomainError } from '@pos/domain';
import { RELAY_HUB_BATCH, type RelayDown, type RelayHubAnswer, type RelayHubRequest, type RelaySlot, type RelayUp } from '@pos/events';
import type { Clock } from '../../lib/clock.js';

// 12r v0.9 RL-4 – RL-6: the relay's mailbox. It lives in this process's memory only; a restart empties it by design and
// the phones ask again. Never write a message to the database, a file or a log.

const MESSAGE_TTL_MS = 3_600_000; // RL-5
const BRANCH_TTL_MS = 24 * 3_600_000; // a branch whose hub is gone: its list too
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60; // RL-6
const SLOT_RETRY_MS = 5_000; // RL-1: the hub's next ask frees the place
const ANSWERS_KEPT = 50; // RL-6: per phone; one that never collects fills no memory

export interface RelayPhone {
  tenantId: string;
  branchId: string;
  deviceId: string;
}

interface Kept<T> {
  at: number;
  message: T;
}
interface DeviceBox {
  up: Map<RelaySlot, Kept<RelayUp>>;
  down: Map<string, Kept<RelayDown>>;
  calls: number[]; // times of the calls let through in the last minute
}
interface BranchBox {
  tenantId: string;
  branchId: string;
  tokens: Map<string, string> | null; // token hash → device id; null = the hub has not sent its list
  devices: Map<string, DeviceBox>;
  seenAt: number;
}

export class RelayMailbox {
  private readonly branches = new Map<string, BranchBox>();

  constructor(private readonly clock: Clock) {}

  /** RL-4: whose token this is; null for an unknown one, and for all until the hub has sent its list. */
  phoneByTokenHash(hash: string): RelayPhone | null {
    for (const { tenantId, branchId, tokens } of this.branches.values()) {
      const deviceId = tokens?.get(hash);
      if (deviceId !== undefined) return { tenantId, branchId, deviceId };
    }
    return null;
  }

  phoneCall(phone: RelayPhone, call: { up?: RelayUp | undefined; ack: string[] }): RelayDown[] {
    const branch = this.branches.get(keyOf(phone.tenantId, phone.branchId));
    if (branch === undefined) throw new DomainError('RELAY_TOKEN_INVALID');
    const now = this.clock.branchNow();
    const box = deviceBox(branch, phone.deviceId);
    box.calls = box.calls.filter((at) => at > now - RATE_WINDOW_MS);
    if (box.calls.length >= RATE_LIMIT) throw new DomainError('RATE_LIMITED', { retry_after_ms: box.calls[0]! + RATE_WINDOW_MS - now });
    box.calls.push(now);

    for (const msgId of call.ack) box.down.delete(msgId);
    if (call.up !== undefined) {
      const waiting = box.up.get(call.up.slot);
      if (waiting !== undefined && call.up.slot !== 'trips' && waiting.message.msg_id !== call.up.msg_id) {
        throw new DomainError('RATE_LIMITED', { retry_after_ms: SLOT_RETRY_MS });
      }
      box.up.set(call.up.slot, { at: now, message: call.up });
    }
    return [...box.down.values()].map((kept) => kept.message);
  }

  hubCall(tenantId: string, branchId: string, call: RelayHubRequest): RelayHubAnswer {
    const now = this.clock.branchNow();
    const key = keyOf(tenantId, branchId);
    let branch = this.branches.get(key);
    if (branch === undefined) {
      branch = { tenantId, branchId, tokens: null, devices: new Map(), seenAt: now };
      this.branches.set(key, branch);
    }
    branch.seenAt = now;

    if (call.devices !== undefined) {
      branch.tokens = new Map(call.devices.map((d) => [d.token_hash, d.device_id]));
      const listed = new Set(branch.tokens.values());
      for (const deviceId of branch.devices.keys()) if (!listed.has(deviceId)) branch.devices.delete(deviceId);
    }
    for (const { device_id, msg_id } of call.ack) {
      const box = branch.devices.get(device_id);
      // by id, so the ack of a replaced `my-trips` leaves the newer one
      for (const [slot, kept] of box?.up ?? []) if (kept.message.msg_id === msg_id) box!.up.delete(slot);
    }
    const listed = branch.tokens === null ? null : new Set(branch.tokens.values());
    for (const { device_id, ...message } of call.down) {
      // no list yet (a restart): kept, and the list at the next ask drops what does not belong
      if (listed !== null && !listed.has(device_id)) continue;
      const answers = deviceBox(branch, device_id).down;
      answers.delete(message.msg_id); // handed over again = the newest
      answers.set(message.msg_id, { at: now, message });
      if (answers.size > ANSWERS_KEPT) answers.delete(answers.keys().next().value!);
    }

    const waiting = [...branch.devices].flatMap(([device_id, box]) => [...box.up.values()].map(({ at, message }) => ({ at, up: { device_id, ...message } })));
    waiting.sort((a, b) => Number(b.up.slot === 'tap') - Number(a.up.slot === 'tap') || a.at - b.at);
    return { up: waiting.slice(0, RELAY_HUB_BATCH).map((w) => w.up), need_devices: branch.tokens === null };
  }

  /** Every minute (RL-5), whether or not anybody calls. */
  sweep(): void {
    const now = this.clock.branchNow();
    for (const [key, branch] of this.branches) {
      if (branch.seenAt <= now - BRANCH_TTL_MS) {
        this.branches.delete(key);
        continue;
      }
      for (const box of branch.devices.values()) {
        dropOld(box.up, now);
        dropOld(box.down, now);
      }
    }
  }
}

function dropOld<K>(messages: Map<K, Kept<unknown>>, now: number): void {
  for (const [key, kept] of messages) if (kept.at <= now - MESSAGE_TTL_MS) messages.delete(key);
}

function deviceBox(branch: BranchBox, deviceId: string): DeviceBox {
  let box = branch.devices.get(deviceId);
  if (box === undefined) {
    box = { up: new Map(), down: new Map(), calls: [] };
    branch.devices.set(deviceId, box);
  }
  return box;
}

function keyOf(tenantId: string, branchId: string): string {
  return `${tenantId}|${branchId}`;
}
