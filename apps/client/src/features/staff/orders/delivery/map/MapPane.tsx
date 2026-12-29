import { lazy, Suspense, useEffect, useState } from 'react';
import { language, t } from '../../../../../i18n';
import { Ico } from '../../../../alerts/ui';
import type { MapCanvasProps } from './MapCanvas';
import { mapInstalled } from './map-file';

// 12r v0.10 MP-1, MP-2: the map beside a list. Without a city file (or without WebGL) the list and the ages stay, and this
// says why there is no map. MapLibre is fetched only here, and only when there is a file.

const NoMap = () => (
  <div className="rm-nomap" data-map="none" role="note">
    <Ico name="pin" />
    <span>{t('dl.map.no_file')}</span>
  </div>
);
const MapCanvas = lazy(() => import('./MapCanvas').catch(() => ({ default: NoMap })));

const ASK_AGAIN_MS = 15_000;

export function MapPane(p: Omit<MapCanvasProps, 'onFail' | 'language'>) {
  const [there, setThere] = useState<boolean | null>(null);
  useEffect(() => {
    if (there !== null) return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | null = null;
    const ask = () =>
      void mapInstalled().then((yes) => {
        if (!live) return;
        if (yes === null) again = setTimeout(ask, ASK_AGAIN_MS);
        else setThere(yes);
      });
    ask();
    return () => {
      live = false;
      if (again !== null) clearTimeout(again);
    };
  }, [there]);
  if (there === false) return <NoMap />;
  const wait = <div className="rm-map" data-map="loading" />;
  if (there === null) return wait;
  return (
    <Suspense fallback={wait}>
      <MapCanvas {...p} language={language()} onFail={() => setThere(false)} />
    </Suspense>
  );
}
