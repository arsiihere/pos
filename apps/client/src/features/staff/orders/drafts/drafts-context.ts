import { createContext, useContext } from 'react';
import type { DraftStore } from '../contracts';
import { createIdbDraftStore } from './idb-drafts';

/** The device's draft store: 25a's IndexedDB store unless a provider (a test, 01d 9b's SQLite store) gives another. */
export const DraftStoreContext = createContext<DraftStore | null>(null);

let deviceDrafts: DraftStore | null = null;
/** 25a's IndexedDB store (`pos-queue`), opened on first use. */
function idbDrafts(): DraftStore {
  deviceDrafts ??= createIdbDraftStore();
  return deviceDrafts;
}

/** The device draft store (the context's, else 25a's IndexedDB store). (⚠️ 02b QA19-34: its own module, the floor reads it) */
export function useDrafts(): DraftStore {
  return useContext(DraftStoreContext) ?? idbDrafts();
}
