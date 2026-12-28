// 02q §8.1: what the phone keeps. Private mode or blocked storage: the page works, it only forgets on a reload.
// Phase 2 keeps the last visit; the tokens of paid visits (K-4) come with the bill.

import type { Lang } from './text';

const memory = new Map<string, string>();
function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}
function write(key: string, value: string | null): void {
  if (value === null) memory.delete(key);
  else memory.set(key, value);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // memory has it
  }
}
export const store = {
  token: () => read('qr:token'),
  setToken: (token: string | null) => write('qr:token', token),
  name: () => read('qr:name') ?? '',
  setName: (name: string) => write('qr:name', name),
  lang: (): Lang => {
    const kept = read('qr:lang');
    return kept === 'en' || kept === 'ur' ? kept : navigator.language.toLowerCase().startsWith('ur') ? 'ur' : 'en';
  },
  setLang: (lang: Lang) => write('qr:lang', lang),
  forget: () => memory.clear(),
};
