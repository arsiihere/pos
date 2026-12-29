// 12r v0.10 §6.7 `phone_has_trip`, §3.6 RC-5: does a rider's phone have this trip — then a tap may still be waiting on it, and
// the counter asks him before it settles. Memory only (hub state of no value after the evening): each `my-trips` answer
// replaces what is known of that rider. A trip sent before this hub started is not in the memory; for those a rider phone
// he is listed on, seen since the dispatch, counts too.

export class PhoneTrips {
  private readonly fetched = new Map<string, ReadonlySet<string>>();
  constructor(private readonly started_at: number) {}

  /** `my-trips` answered his session with these trips. */
  note(staff_id: string, trip_ids: readonly string[]): void {
    this.fetched.set(staff_id, new Set(trip_ids));
  }

  /** `phone_seen_at` = the last contact of a rider phone he is listed on, null for none. */
  has(staff_id: string, trip_id: string, dispatched_at: number, phone_seen_at: number | null): boolean {
    if (this.fetched.get(staff_id)?.has(trip_id) === true) return true;
    return dispatched_at < this.started_at && phone_seen_at !== null && phone_seen_at >= dispatched_at;
  }
}
