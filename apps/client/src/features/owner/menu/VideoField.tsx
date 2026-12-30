import { MENU_VIDEO_MAX_BYTES, MENU_VIDEO_SMALL_BYTES, MENU_VIDEO_TYPE, type MenuVideoWire } from '@pos/events';
import { useEffect, useState } from 'react';
import type { CloudAdmin, CloudError, CloudResult } from '../../../api/cloud-admin';
import { t, type MessageKey } from '../../../i18n';
import { fill } from '../../../i18n/en';
import { errorText } from '../form';

// 02q §5.4 (B-32): the short video of a dish or a deal. Kept at once, as the photo is; the cloud looks at the file (its kind,
// its length), as only a browser that can play it could, and the owner's own may not be one of the guests'.

const WHY: Record<string, MessageKey> = { not_mp4: 'video.err.not_mp4', codec: 'video.err.codec', too_long: 'video.err.too_long' };
const words = (error: CloudError): string => {
  if (error.kind === 'api' && error.code === 'PAYLOAD_TOO_LARGE') return t(error.details['limit_bytes'] === MENU_VIDEO_MAX_BYTES ? 'video.err.too_big' : 'video.err.full');
  const why = error.kind === 'api' ? WHY[String(error.details['reason'])] : undefined;
  return why === undefined ? (errorText(error) ?? t('errors.UNKNOWN')) : t(why);
};
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);

export function VideoField({ api, targetId, readOnly }: { api: CloudAdmin; targetId: string; readOnly: boolean }) {
  const [video, setVideo] = useState<MenuVideoWire | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void api.menuVideo(targetId).then((r) => live && r.ok && setVideo(r.data.video ?? null));
    return () => {
      live = false;
    };
  }, [api, targetId]);
  const run = async (go: () => Promise<CloudResult<{ video: MenuVideoWire | null }>>) => {
    setBusy(true);
    setProblem(null);
    const r = await go();
    if (r.ok) setVideo(r.data.video);
    else setProblem(words(r.error));
    setBusy(false);
  };
  const upload = (file: File) => (file.size > MENU_VIDEO_MAX_BYTES ? setProblem(t('video.err.too_big')) : void run(() => api.putMenuVideo(targetId, new Blob([file], { type: MENU_VIDEO_TYPE }))));
  return (
    <div className={`pos-field${problem === null ? '' : ' pos-field--error'}`} data-video>
      <span className="pos-field__label">{t('video.title')}</span>
      {video !== null && <span>{fill(t('video.there'), { seconds: String(video.seconds), mb: mb(video.bytes) })}</span>}
      <span className="pos-field__help">{t(busy ? 'photo.sending' : video === null ? 'video.none' : video.bytes > MENU_VIDEO_SMALL_BYTES ? 'video.help_big' : 'video.help')}</span>
      {!readOnly && (
        <input
          type="file"
          name="video"
          accept="video/mp4,video/*"
          aria-label={t(video === null ? 'video.add' : 'video.replace')}
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file !== undefined) upload(file);
          }}
        />
      )}
      {!readOnly && video !== null && (
        <button type="button" className="pos-btn" disabled={busy} onClick={() => void run(() => api.deleteMenuVideo(targetId))}>
          {t('video.remove')}
        </button>
      )}
      {problem !== null && <span className="pos-field__error" role="alert">{problem}</span>}
    </div>
  );
}
