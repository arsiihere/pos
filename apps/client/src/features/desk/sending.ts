import { createContext } from 'react';

/** 02q S-1a: the seatings whose phone order waits for its five seconds */
export const SendingCtx = createContext<ReadonlySet<string>>(new Set());
