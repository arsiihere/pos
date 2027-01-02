// 03a §3.12 (v0.4, G2 #3): the replay filter per stream, and exactly the event types applyEvent handles.
export const ENGINE_REPLAY_EVENTS = {
  order: [
    'OrderPlaced',
    'OrderLinesAdded',
    'ItemAdded',
    'ItemStarted',
    'ItemDone',
    'ItemDoneUndone',
    'ItemServed',
    'ItemRemoved',
    'ItemVoided',
    'ItemMovedToStock',
    'ItemReturned',
    'OrderBoosted',
    'OrderHeld', // ⚠️ 03a v1.2.14 §3.3 S6b (02b v1.0.38)
    'HeldOrderSent', // ⚠️ 03a v1.2.14 §3.3 S6b
    'ItemsReleased',
    'SlipWarned',
    'AlertClosed',
    'LinePrioritized', // ⚠️ 03a v1.2.10 §3.5.7 PR-4, §3.12 (STAB-7)
    'PassPointLinesMoved', // ⚠️ 03a v1.2.11 §3.12, §3.3 D7 (run 3 reconcile (a))
    'OrderLinesMoved', // 21 §4: lines go to a new order as they are; R-12's get a new plan
    'LineWeightSet', // ⚠️ 03a v1.2.16 EQ1-8 (D1-9): clears EngineLine.weight_pending
  ],
  station: ['FireDispatched', 'ReservationsShifted', 'EngineConfigApplied', 'StationCapacitySet', 'StationPauseSet'],
  // 03a v1.2 Q-5: StockTransferredOut (02b zone refill), folded as a negative StockAdded.
  stock: ['StockSet', 'StockAdded', 'StockReserved', 'StockReleased', 'StockConsumed', 'StockTransferredOut'],
  hub: ['BusinessDayOpened', 'BusinessDayClosed'],
} as const satisfies { order: readonly string[]; station: readonly string[]; stock: readonly string[]; hub: readonly string[] };

// The union of the lists: the type of applyEvent's switch, exhaustive both ways (test 94).
export type ReplayEventType = (typeof ENGINE_REPLAY_EVENTS)[keyof typeof ENGINE_REPLAY_EVENTS][number];
