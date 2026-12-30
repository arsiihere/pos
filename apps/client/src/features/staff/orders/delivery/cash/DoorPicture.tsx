import { useContext, useEffect, useState } from 'react';
import { t } from '../../../../../i18n';
import { ShellContext } from '../../../shell/hooks';
import '../../../../../../../../packages/ui-kit/components/staff-12r-counter.css';

// 12r v0.10 §3.8 PH-4, PH-5: the customer's payment screen as the rider photographed it: at the settle, on the manager's return
// card and on To verify.

export const PicIco = () => (
  <svg className="ico" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 5h16v14H4z" />
    <path d="M4 16l5-5 4 4 3-3 4 4" />
    <path d="M15 9v.01" />
  </svg>
);

/** the picture the rider sent; read with the session, shown from a blob URL. `due` = his phone still has to send it (PH-2) */
export function DoorPicture({ id, has, due = false }: { id: string | null; has: boolean; due?: boolean | undefined }) {
  const api = useContext(ShellContext)?.api;
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (api === undefined || id === null || !has) return;
    let gone = false;
    let made: string | null = null;
    void api.doorPhoto(id).then((blob) => {
      if (gone) return;
      made = blob === null ? null : URL.createObjectURL(blob);
      setSrc(made);
    });
    return () => {
      gone = true;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [api, id, has]);
  if (typeof src === 'string') return <img className="dl-pic" data-door-picture="" src={src} alt={t('ds.door.see')} onError={() => setSrc(null)} />;
  return (
    <div className="dl-pic dl-pic--none" data-door-picture-none="">
      <PicIco />
      {t(!has || id === null ? (due ? 'ds.pic.due' : 'ds.pic.none') : src === null ? 'ds.pic.gone' : 'ds.pic.loading')}
    </div>
  );
}
