import { useSyncExternalStore } from 'react';
import { chooseLanguage, language, onLanguageChosen, type Language } from '../i18n';

// ⚠️ 01a v2.18 LS-1 – LS-3 (owner 2026-12-15): the owner app and /admin/owner/ redraw when a language is picked.
// useLanguage() is the current language, re-read after every pick; a root keyed by it redraws every string at once
// (as the staff app keys its root, 02b QK-3). pickDeviceLanguage stores the choice on this device (`pos-lang`) and
// applies it now; blocked storage still switches the page, the choice is just not remembered.
export function useLanguage(): Language {
  return useSyncExternalStore(onLanguageChosen, language);
}

export function pickDeviceLanguage(next: Language): void {
  if (next === language()) return;
  let storage: Storage | null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  chooseLanguage(next, storage);
}
