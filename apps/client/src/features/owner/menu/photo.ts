import { MENU_PHOTO_MAX_BYTES } from '@pos/events';

// 02q §5.4: the owner's browser makes a photo of a phone (5 MB and more) small before it is sent.

export const PHOTO_MAX_PX = 1280;

export function fitted(width: number, height: number, max = PHOTO_MAX_PX): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** `draw` = the picture at this size and quality as a file; the first that fits the limit, or null */
export async function smallEnough(width: number, height: number, draw: (o: { width: number; height: number; quality: number }) => Promise<Blob | null>): Promise<Blob | null> {
  for (const [max, quality] of [[1280, 0.82], [1280, 0.68], [1024, 0.68], [800, 0.6], [640, 0.5]] as const) {
    const blob = await draw({ ...fitted(width, height, max), quality });
    if (blob !== null && blob.size <= MENU_PHOTO_MAX_BYTES) return blob;
  }
  return null;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, type, quality));

/** null = not a picture this browser can read */
export async function shrinkPhoto(file: Blob): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (bitmap === null) return null;
  const canvas = document.createElement('canvas');
  try {
    return await smallEnough(bitmap.width, bitmap.height, async ({ width, height, quality }) => {
      canvas.width = width;
      canvas.height = height;
      const pen = canvas.getContext('2d');
      if (pen === null) return null;
      // a transparent picture gets white behind it, as JPEG has no see-through
      pen.fillStyle = '#fff';
      pen.fillRect(0, 0, width, height);
      pen.drawImage(bitmap, 0, 0, width, height);
      const webp = await toBlob(canvas, 'image/webp', quality);
      // Safari cannot write WebP: it answers with a PNG
      return webp?.type === 'image/webp' ? webp : toBlob(canvas, 'image/jpeg', quality);
    });
  } finally {
    bitmap.close();
  }
}

export async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
