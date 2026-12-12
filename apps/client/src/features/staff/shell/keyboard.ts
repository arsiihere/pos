import { useEffect } from 'react';

// ⚠️ 02b v1.0.62 DN-B85 (QA25T-23): the on-screen keyboard on the phone layout (the 600 dp portrait tablet and the
// phone). Android resizes the WebView when the keyboard opens (928 → about 552 dp on the TCL 9198S): the header, the
// tab bar and the send bar rode above the keyboard and left the search results about 170 dp. While a text field has
// focus and the window is at least KB_MIN px shorter than the tallest it has been at this width, the root reads
// `data-kb="up"` and those bars step aside (staff-qa25t-tablet.css); they are back the moment the field loses focus or
// the keyboard closes. A rotation (a new width) starts a new tallest height.

export const KB_MIN = 150;

/** a field the keyboard types into */
export function isTextField(el: Element | null): boolean {
  if (el === null) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const typed = ['', 'text', 'search', 'number', 'tel', 'email', 'password', 'url'];
    return typed.includes(el.type) && !el.readOnly && !el.disabled;
  }
  return el instanceof HTMLElement && el.isContentEditable === true;
}

/** the keyboard is up: a text field has focus and the window is KB_MIN shorter than its tallest at this width */
export function keyboardUp(height: number, tallest: number, focused: Element | null): boolean {
  return isTextField(focused) && tallest - height >= KB_MIN;
}

/** Keeps `data-kb="up"` on the document root while the keyboard is up (once, in the staff shell). */
export function useKeyboardUp(): void {
  useEffect(() => {
    const root = document.documentElement;
    let width = window.innerWidth;
    let tallest = window.innerHeight;
    const set = () => {
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        tallest = window.innerHeight;
      }
      tallest = Math.max(tallest, window.innerHeight);
      if (keyboardUp(window.innerHeight, tallest, document.activeElement)) root.dataset['kb'] = 'up';
      else delete root.dataset['kb'];
    };
    // focus moves before the keyboard closes: read the new focus once it has landed
    const later = () => window.setTimeout(set, 0);
    window.addEventListener('resize', set);
    document.addEventListener('focusin', set);
    document.addEventListener('focusout', later);
    set();
    return () => {
      window.removeEventListener('resize', set);
      document.removeEventListener('focusin', set);
      document.removeEventListener('focusout', later);
      delete root.dataset['kb'];
    };
  }, []);
}
