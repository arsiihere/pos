import { z } from 'zod';

// 02q §5.4, §6.6 (B-17): the photo of a dish or a deal. The owner's browser makes it small before it sends it.

export const MENU_PHOTO_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const;
export const MENU_PHOTO_MAX_BYTES = 400 * 1024;

export const MenuPhotoBody = z
  .object({ content_type: z.enum(MENU_PHOTO_TYPES), data_base64: z.string().min(1).max(700_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/, 'not base64') })
  .strict();
export const MenuPhotoWire = z.object({ sha256: z.string(), content_type: z.enum(MENU_PHOTO_TYPES), bytes: z.number().int() });
export type MenuPhotoWire = z.infer<typeof MenuPhotoWire>;
export const MenuPhotoResponse = z.object({ data: z.object({ photo: MenuPhotoWire.nullable() }) });

/** B-32: a short MP4 of a dish or a deal, sent as it is (`video/mp4`) */
export const MENU_VIDEO_TYPE = 'video/mp4';
export const MENU_VIDEO_MAX_BYTES = 8 * 1024 * 1024;
export const MENU_VIDEO_MAX_SECONDS = 15;
/** only up to here does a dish of the day play by itself (P-4) */
export const MENU_VIDEO_SMALL_BYTES = 1536 * 1024;
export const MenuVideoWire = z.object({ sha256: z.string(), bytes: z.number().int(), seconds: z.number().int() });
export type MenuVideoWire = z.infer<typeof MenuVideoWire>;
export const MenuVideoResponse = z.object({ data: z.object({ video: MenuVideoWire.nullable() }) });
