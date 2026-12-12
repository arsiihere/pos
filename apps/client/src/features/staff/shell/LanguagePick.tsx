import type { Language } from '../../../i18n';

// ⚠️ 02b v1.0.30 QK-3 (BUG-16): English / اردو, kept on the device. ⚠️ 02b v1.0.62 DN-B86 (QA25T-14): ONE picker for
// every place that switches the language — the person menu (landscape / desk header) and the phone layout's Me page
// (the 600 dp portrait tablet has no person menu); each choice is a 48 dp target (`.lang-pick`, staff-qa25t-tablet.css).

export const LANGS: ReadonlyArray<{ lang: Language; label: string }> = [
  { lang: 'en', label: 'English' },
  { lang: 'ur', label: 'اردو' },
];

export interface LanguagePickProps {
  current: Language;
  onPick(lang: Language): void;
  /** inside a menu: menu item radios (the person menu); else plain radios (the Me page) */
  inMenu?: boolean;
  className?: string;
}

export function LanguagePick({ current, onPick, inMenu = false, className }: LanguagePickProps) {
  return (
    <span className={className === undefined ? 'lang-pick' : `lang-pick ${className}`}>
      {LANGS.map((l) => (
        <button
          key={l.lang}
          type="button"
          role={inMenu ? 'menuitemradio' : 'radio'}
          aria-checked={current === l.lang}
          lang={l.lang}
          dir={l.lang === 'ur' ? 'rtl' : 'ltr'}
          onClick={() => onPick(l.lang)}
        >
          {l.label}
        </button>
      ))}
    </span>
  );
}
