-- 02q §5.4 (B-32): a short video of a dish or a deal, beside its photo. Expand only.
ALTER TABLE menu_media DROP CONSTRAINT menu_media_kind_check;
ALTER TABLE menu_media DROP CONSTRAINT menu_media_content_type_check;
ALTER TABLE menu_media DROP CONSTRAINT menu_media_data_check;
ALTER TABLE menu_media ADD CONSTRAINT menu_media_file_check CHECK (
  (kind = 'photo' AND content_type IN ('image/webp', 'image/jpeg', 'image/png') AND octet_length(data) BETWEEN 1 AND 409600)
  OR (kind = 'video' AND content_type = 'video/mp4' AND octet_length(data) BETWEEN 1 AND 8388608));
-- of a video, told to the owner; null for a photo
ALTER TABLE menu_media ADD COLUMN seconds INTEGER;
