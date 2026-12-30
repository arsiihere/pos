// 02q §7.1: token buckets of the guest door. In memory; the time is the hub's own clock.

interface Bucket {
  tokens: number;
  at: number;
}

/** Keys kept: more addresses than the guest Wi-Fi can hold. The oldest go first. */
const MAX_KEYS = 4096;

export class Buckets {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly burst: number,
    private readonly per_second: number,
  ) {}

  /** 0 = go on; else the wait in ms. A refused call takes nothing. */
  take(key: string, now: number): number {
    const old = this.buckets.get(key);
    const tokens = old === undefined ? this.burst : Math.min(this.burst, old.tokens + ((now - old.at) / 1000) * this.per_second);
    this.buckets.delete(key);
    if (this.buckets.size >= MAX_KEYS) this.buckets.delete(this.buckets.keys().next().value!);
    if (tokens < 1) {
      this.buckets.set(key, { tokens, at: now });
      return Math.max(1, Math.ceil(((1 - tokens) / this.per_second) * 1000));
    }
    this.buckets.set(key, { tokens: tokens - 1, at: now });
    return 0;
  }

  /** The call made nothing after all. */
  giveBack(key: string): void {
    const b = this.buckets.get(key);
    if (b !== undefined) b.tokens = Math.min(this.burst, b.tokens + 1);
  }
}

export const guestLimits = () => ({
  /** every request, per address: the first load of a menu with photos */
  address: new Buckets(60, 30),
  /** cart, quote, send, call */
  member: new Buckets(20, 5),
  visit: new Buckets(60, 15),
  /** new members with a right code: each is a write on the one writer */
  joinTable: new Buckets(20, 10 / 60),
  joinAddress: new Buckets(5, 5 / 60),
  /** guessing 60 bits */
  wrongCode: new Buckets(10, 6 / 60),
});
export type GuestLimits = ReturnType<typeof guestLimits>;
