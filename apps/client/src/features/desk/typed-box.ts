// ⚠️ 05 v1.0.86 QA21-33: the desk draws some boxes as typed text with a caret, not as real inputs — the card approval
// code, the QR / wallet reference, Fix the code's new code and the cash "Gave" amount (`data-typed-box="<name>"`). The
// keys reach them through the window, so the browser's Ctrl+A selected the whole page. THE rule for every one of them:
//   - Ctrl+A / ⌘A with the focus outside a real text field selects the topmost typed box's own text (a dialog's box over
//     the panel's: the last in the document) and never the page;
//   - while a typed box is selected whole, the next character starts it afresh and Backspace / Delete empties it.
// A real input keeps the browser's own Ctrl+A.

const REAL_FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';

/** the typed box Ctrl+A would select now: the last on the page (a dialog's is rendered after the panel's) */
function topBox(doc: Document): HTMLElement | null {
  const all = doc.querySelectorAll<HTMLElement>('[data-typed-box]');
  return all.length === 0 ? null : all[all.length - 1]!;
}

/**
 * Ctrl+A / ⌘A outside a real field: select the topmost typed box's text, prevent the page's select-all, and return the
 * box's name; anything else → null (nothing done).
 */
export function typedBoxSelectAll(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target' | 'preventDefault'>): string | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'a') return null;
  const el = e.target instanceof Element ? e.target : null;
  if (el !== null && el.closest(REAL_FIELD) !== null) return null;
  const doc = el?.ownerDocument ?? (typeof document === 'undefined' ? null : document);
  if (doc === null) return null;
  const box = topBox(doc);
  if (box === null) return null;
  e.preventDefault();
  const sel = doc.getSelection();
  if (sel !== null) {
    const range = doc.createRange();
    range.selectNodeContents(box);
    sel.removeAllRanges();
    sel.addRange(range);
  }
  return box.dataset['typedBox'] ?? '';
}

/** whether the typed box `name` is selected whole now (Ctrl+A on it, nothing clicked or typed since) */
export function typedBoxSelected(name: string, doc: Document | null = typeof document === 'undefined' ? null : document): boolean {
  if (doc === null) return false;
  const box = doc.querySelector<HTMLElement>(`[data-typed-box="${name}"]`);
  const sel = doc.getSelection();
  if (box === null || sel === null || sel.rangeCount === 0 || sel.isCollapsed) return false;
  const text = box.textContent ?? '';
  return text !== '' && box.contains(sel.anchorNode) && box.contains(sel.focusNode) && sel.toString() === text;
}

/** after a key replaced or emptied a selected box: the selection goes (the box's text changes under it) */
export function clearTypedBoxSelection(doc: Document | null = typeof document === 'undefined' ? null : document): void {
  doc?.getSelection()?.removeAllRanges();
}
