import { pickDeviceLanguage, useLanguage } from '../../app/language';
import { t } from '../../i18n';
import { LanguagePick } from '../staff/shell/LanguagePick';

/**
 * ⚠️ 01a v2.18 LS-1 – LS-3 (owner 2026-12-15): "Language: English / اردو" — 02b QK-3's picker (two radios, the
 * current one checked) in the owner app's menu, on its sign-in page and on /admin/owner/. A pick is stored on this
 * device and applies at once (app/language.ts).
 */
export function LanguageRow({ className }: { className?: string }) {
  const lang = useLanguage();
  const label = t('shell.me.language');
  return (
    <div className={className === undefined ? 'ov-lang' : `ov-lang ${className}`} role="radiogroup" aria-label={label} data-owner-language="">
      <span className="ov-lang__label">{label}</span>
      <LanguagePick current={lang} onPick={pickDeviceLanguage} />
    </div>
  );
}
