import { useEffect, useRef, useState } from 'react';
import type { CloudAdmin } from '../../../api/cloud-admin';
import { t } from '../../../i18n';
import { errorText } from '../form';
import { base64Of, shrinkPhoto } from './photo';

// 02q §5.4: the photo that guests see on the menu of their phone. It is kept at once, apart from the form's Save. It is
// drawn on a canvas: the page's rules let in no picture from memory (`img-src`).

export function PhotoField({ api, targetId, readOnly, shrink = shrinkPhoto }: { api: CloudAdmin; targetId: string | null; readOnly: boolean; shrink?: typeof shrinkPhoto }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (targetId === null) return;
    let live = true;
    void api.menuPhoto(targetId).then((b) => live && setPhoto(b));
    return () => {
      live = false;
    };
  }, [api, targetId]);
  useEffect(() => {
    if (photo === null || typeof createImageBitmap !== 'function') return;
    let live = true;
    void createImageBitmap(photo).then((b) => {
      const c = canvas.current;
      if (live && c !== null) {
        c.width = 320;
        c.height = Math.round((320 * b.height) / b.width);
        c.getContext('2d')?.drawImage(b, 0, 0, c.width, c.height);
      }
      b.close();
    }, () => undefined);
    return () => {
      live = false;
    };
  }, [photo]);

  const run = async (go: () => Promise<Blob | null | string>) => {
    setBusy(true);
    setProblem(null);
    const r = await go();
    if (typeof r === 'string') setProblem(r);
    else setPhoto(r);
    setBusy(false);
  };
  const upload = (file: File) =>
    run(async () => {
      const small = await shrink(file);
      if (small === null) return t('photo.not_a_photo');
      const r = await api.putMenuPhoto(targetId!, { content_type: small.type as 'image/webp' | 'image/jpeg', data_base64: await base64Of(small) });
      return r.ok ? small : (errorText(r.error) ?? t('errors.UNKNOWN'));
    });
  const remove = () =>
    run(async () => {
      const r = await api.deleteMenuPhoto(targetId!);
      return r.ok ? null : (errorText(r.error) ?? t('errors.UNKNOWN'));
    });

  return (
    <div className={`pos-field${problem === null ? '' : ' pos-field--error'}`} data-photo>
      <span className="pos-field__label">{t('photo.title')}</span>
      {targetId === null ? (
        <span className="pos-field__help">{t('photo.after_save')}</span>
      ) : (
        <>
          {photo !== null && <canvas ref={canvas} role="img" aria-label={t('photo.title')} width={320} height={200} />}
          <span className="pos-field__help">{busy ? t('photo.sending') : t(photo === null ? 'photo.none' : 'photo.help')}</span>
          {!readOnly && (
            <button type="button" className="pos-btn" disabled={busy} onClick={() => input.current?.click()}>
              {t(photo === null ? 'photo.add' : 'photo.replace')}
            </button>
          )}
          {!readOnly && (
            // QA P6-8: the browser's own button is small, and in the browser's language
            <input
              ref={input}
              hidden
              type="file"
              name="photo"
              accept="image/*"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file !== undefined) void upload(file);
              }}
            />
          )}
          {!readOnly && photo !== null && (
            <button type="button" className="pos-btn" disabled={busy} onClick={() => void remove()}>
              {t('photo.remove')}
            </button>
          )}
        </>
      )}
      {problem !== null && <span className="pos-field__error" role="alert">{problem}</span>}
    </div>
  );
}
