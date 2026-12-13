import { useEffect, useRef, type RefObject } from 'react';

/**
 * ⚠️ 05 v1.0.91 QA26-6: THE keyboard of an on-screen PIN pad (sign-in and its "take over" prompt, the answer sheet's
 * PIN step, the manager phone's approvals). The pad hears digits / Backspace / Enter wherever the focus is in its own
 * layer, or on the page itself — a tap on the message, the heading or the dots (no button) drops the focus to <body>,
 * where a key handler on the pad's own element heard nothing (QA26-6: "Enter your PIN again to take over" ignored the
 * keyboard after a tap on its text). Never a typed field's keys, never a key with Ctrl / Alt / Meta, never a key
 * another layer above already took (`defaultPrevented`), never under another open dialog.
 * `onKey` answers true when it used the key (then the browser's own action is stopped).
 */
export function usePadKeys(ref: RefObject<HTMLElement | null>, onKey: (key: string) => boolean): void {
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      const pad = ref.current;
      if (pad === null || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const at = e.target instanceof Element ? e.target : null;
      if (at !== null && (at.tagName === 'INPUT' || at.tagName === 'TEXTAREA' || at.tagName === 'SELECT' || (at as HTMLElement).isContentEditable)) return;
      // the pad's own layer (the dialog it sits in, else the page); a key from inside another layer is that layer's
      const layer = pad.closest('[role="dialog"]');
      const open = [...document.querySelectorAll('[role="dialog"]')].filter((d) => d.closest('[hidden]') === null);
      if (layer === null ? open.length > 0 : open[open.length - 1] !== layer) return;
      const inside = at === null || at === document.body || at === document.documentElement || (layer ?? document.body).contains(at);
      if (!inside) return;
      if (keyRef.current(e.key)) e.preventDefault();
    };
    document.addEventListener('keydown', listen);
    return () => document.removeEventListener('keydown', listen);
  }, [ref]);
}
