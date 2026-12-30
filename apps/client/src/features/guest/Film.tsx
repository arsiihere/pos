import { useEffect, useRef, useState } from 'react';
import type { Menu } from './api';
import type { T } from './text';

// 02q P-4 (B-32): the owner's short videos. Never a sound by itself; nothing is loaded before it is played.

export type Video = Menu['videos'][number];
const mediaUrl = (sha: string): string => `/g/v1/media/${sha}`;
export const videoOf = (menu: Menu, ids: readonly string[]): Video | null => menu.videos.find((v) => ids.includes(v.target_id)) ?? null;

/** not with "reduce motion" and not where the phone saves data */
export const mayPlay = (): boolean =>
  (navigator as { connection?: { saveData?: boolean } }).connection?.saveData !== true && !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** plays by itself while it can be seen; until then, and where it cannot, the photo stands there */
export function Moving({ video, photo }: { video: Video; photo: string | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el === null || typeof IntersectionObserver === 'undefined') return;
    el.muted = true; // a phone starts only a silent one
    const eye = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting === true) void el.play()?.catch(() => undefined);
      else el.pause();
    });
    eye.observe(el);
    return () => eye.disconnect();
  }, []);
  return <video ref={ref} src={mediaUrl(video.sha256)} {...(photo === null ? {} : { poster: mediaUrl(photo) })} muted loop playsInline preload="none" aria-hidden="true" tabIndex={-1} />;
}

/** over a picture: a button, then the video with its own controls */
export function Film({ t, video, photo }: { t: T; video: Video; photo: string | null }) {
  const [on, setOn] = useState(false);
  const [broken, setBroken] = useState(false);
  if (broken) return null;
  if (!on) return <button type="button" className="gq__play" onClick={() => setOn(true)}>{t('watch')}</button>;
  return <video className="gq__film" src={mediaUrl(video.sha256)} {...(photo === null ? {} : { poster: mediaUrl(photo) })} autoPlay muted loop playsInline controls onError={() => setBroken(true)} />;
}
