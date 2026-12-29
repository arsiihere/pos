package pos.rider

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.os.Build
import android.provider.MediaStore
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.InputStream

/** PH-1 with Android's bitmaps. A new JPEG is written, so nothing of the old one's metadata is in it. */
object JpegShrink : Shrink {
    override fun jpeg(open: () -> InputStream?): ByteArray? = try {
        val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open()?.use { BitmapFactory.decodeStream(it, null, size) }
        if (size.outWidth <= 0 || size.outHeight <= 0) null else read(open, size.outWidth, size.outHeight)
    } catch (_: Exception) { // its text may name the picture: never logged
        null
    }

    private fun read(open: () -> InputStream?, w: Int, h: Int): ByteArray? {
        val turn = try { open()?.use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) } } catch (_: Exception) { null }
        val options = BitmapFactory.Options().apply { inSampleSize = PhotoRules.sample(w, h) }
        val full = open()?.use { BitmapFactory.decodeStream(it, null, options) } ?: return null
        var made: Pair<Int, Bitmap>? = null
        return PhotoRules.smallest { edge, quality ->
            val b = made?.takeIf { it.first == edge }?.second ?: scaled(full, edge, turn).also { made = edge to it }
            ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, quality, it) }.toByteArray()
        }
    }

    private fun scaled(b: Bitmap, edge: Int, turn: Int?): Bitmap {
        val (w, h) = PhotoRules.fit(b.width, b.height, edge)
        val m = Matrix()
        m.postScale(w.toFloat() / b.width, h.toFloat() / b.height)
        when (turn) {
            ExifInterface.ORIENTATION_ROTATE_90 -> m.postRotate(90f)
            ExifInterface.ORIENTATION_ROTATE_180 -> m.postRotate(180f)
            ExifInterface.ORIENTATION_ROTATE_270 -> m.postRotate(270f)
        }
        return Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
    }
}

/** DP-4: the phone's own camera app and photo picker, so neither a camera nor a storage permission. */
object PhotoApps {
    fun camera(ctx: Context, photos: Photos, photo: Photo): Intent =
        Intent(MediaStore.ACTION_IMAGE_CAPTURE)
            .putExtra(MediaStore.EXTRA_OUTPUT, FileProvider.getUriForFile(ctx, ctx.packageName + ".camera", photos.cameraFile(photo.photoId)))
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)

    fun picker(): Intent =
        if (Build.VERSION.SDK_INT >= 33) Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
        else Intent(Intent.ACTION_GET_CONTENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE)

    /** false = this phone has no such app. */
    fun open(start: () -> Unit): Boolean = try { start(); true } catch (_: ActivityNotFoundException) { false } catch (_: SecurityException) { false }
}
