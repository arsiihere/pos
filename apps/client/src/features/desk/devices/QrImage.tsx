import { useEffect, useState } from 'react';
import { readDeviceKey } from '../../../api/hub-admin';

// 05 v1.0.41 DB-1 / 05 v1.0.43 DU-11: the owner's uploaded QR of a payment mode on the desk's pay column. The hub's
// `/assets/payment-qr/<mode_id>` route serves any device of the branch with its token (as the customer display reads it,
// 05a v1.0.10 CD-2), so the image is fetched with this device's token and shown from a blob URL; nothing until it loads
// (or when it cannot: the mode's name and the amount still show).

export function QrImage({ url, alt }: { url: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (typeof fetch !== 'function' || typeof URL.createObjectURL !== 'function') return;
    let gone = false;
    let made: string | null = null;
    void (async () => {
      try {
        const token = await readDeviceKey('token');
        const res = await fetch(url, { headers: token === null ? {} : { Authorization: `Bearer ${token}` } });
        if (!res.ok || gone) return;
        made = URL.createObjectURL(await res.blob());
        if (gone) URL.revokeObjectURL(made);
        else setSrc(made);
      } catch {
        // no image
      }
    })();
    return () => {
      gone = true;
      if (made !== null) URL.revokeObjectURL(made);
    };
  }, [url]);
  return src === null ? null : <img className="dk-qr-img" src={src} alt={alt} />;
}
