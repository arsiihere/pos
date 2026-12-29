package pos.rider

import java.io.File
import java.io.InputStream

/**
 * 12r §3.8: one picture of a payment. [state]: [NEW] = written down before the camera or the photo picker opens, [READY] =
 * the small JPEG is on the disk, [TAPPED] = it belongs to a door payment not yet answered, [SEND] = accepted, may go.
 * [reference] = the number typed so far, so that it too is there when Android ended the app behind the camera.
 */
data class Photo(
    val photoId: String, val staffId: String, val orderId: String, val modeId: String, val reference: String?,
    val at: Long, val state: String, val doorPaymentId: String?,
) {
    /** Not on a tap yet. */
    val draft: Boolean get() = state == NEW || state == READY

    companion object {
        const val NEW = "new"
        const val READY = "ready"
        const val TAPPED = "tapped"
        const val SEND = "send"
    }
}

/** PH-1: at most 1,280 px and 400 KB. Pure; [JpegShrink] has the bitmaps. */
object PhotoRules {
    const val MAX_BYTES = 400 * 1024
    const val MAX_EDGE = 1280
    private val EDGES = listOf(MAX_EDGE, 960, 640)
    private val QUALITIES = listOf(85, 70, 55, 40)

    /** Never larger than it was. */
    fun fit(w: Int, h: Int, edge: Int): Pair<Int, Int> {
        val long = maxOf(w, h)
        if (long <= edge) return w to h
        return maxOf(1, (w.toLong() * edge / long).toInt()) to maxOf(1, (h.toLong() * edge / long).toInt())
    }

    /** How much smaller Android may read it: a power of two, and never below [MAX_EDGE]. */
    fun sample(w: Int, h: Int): Int {
        var s = 1
        while (maxOf(w, h) / (s * 2) >= MAX_EDGE) s *= 2
        return s
    }

    /** The first one that is small enough, the best first; null = none. */
    fun smallest(encode: (edge: Int, quality: Int) -> ByteArray?): ByteArray? {
        for (e in EDGES) for (q in QUALITIES) encode(e, q)?.let { if (it.size <= MAX_BYTES) return it }
        return null
    }
}

/** Reads a picture and gives the JPEG of [PhotoRules], upright and without its metadata; null = not a picture. */
fun interface Shrink {
    fun jpeg(open: () -> InputStream?): ByteArray?
}

/**
 * 12r DP-4, PH-1 – PH-3. The rows are in the store, the files in [dir]; a file's row is always there first, so [sweep] may
 * delete any file without one. The camera writes to `dir/camera`, the only part another app is let into; that file has
 * the full size and its metadata, and goes as soon as the small one is made.
 */
class Photos(private val store: Store, private val dir: File, private val phone: Phone, private val newId: () -> String, private val shrink: Shrink) {
    companion object {
        const val CAMERA_DIR = "camera"
    }

    private val lock = Any()

    fun file(photoId: String) = File(dir, "$photoId.jpg")
    fun cameraFile(photoId: String) = File(File(dir, CAMERA_DIR), "$photoId.jpg")

    /** Before the camera or the picker opens. The picture he already has stays until the new one is there. Throws [TapRefused]. */
    fun begin(orderId: String, modeId: String, reference: String?): Photo = synchronized(lock) {
        val p = store.tx {
            val trip = store.trips().filter { t -> t.stops.any { it.orderId == orderId } }.maxByOrNull { it.dispatchedAt } ?: throw TapRefused("not_found")
            val stop = trip.stops.first { it.orderId == orderId }
            if (stop.state != Stop.OUT) throw TapRefused("already_done")
            if (stop.dues.none { it.modeId == modeId && it.kind != "cash" }) throw TapRefused("bad_choice")
            store.photos().filter { it.state == Photo.NEW }.forEach { store.removePhoto(it.photoId) }
            Photo(newId(), trip.staffId, orderId, modeId, DeliverCall.number(reference), phone.wall(), Photo.NEW, null).also(store::savePhoto)
        }
        cameraFile(p.photoId).run { parentFile?.mkdirs(); delete() }
        p
    }

    /** The camera or the picker is closed. [source] null = the camera's own file. null = there is no picture. */
    fun finish(source: (() -> InputStream?)? = null): Photo? = synchronized(lock) {
        val p = store.photos().lastOrNull { it.state == Photo.NEW } ?: return null
        make(p, source ?: { cameraFile(p.photoId).takeIf { it.length() > 0 }?.inputStream() }).also { if (it == null) drop(p.photoId) }
    }

    /** Closed without a picture; the one he had before stays. */
    fun cancel() = synchronized(lock) {
        store.tx { store.photos().filter { it.state == Photo.NEW }.forEach { store.removePhoto(it.photoId) } }
        sweep()
    }

    /** The app starts: a picture the camera had finished when Android ended the app. One it is still taking is left alone. */
    fun recover() = synchronized(lock) {
        for (p in store.photos()) if (p.state == Photo.NEW && cameraFile(p.photoId).length() > 0) make(p) { cameraFile(p.photoId).inputStream() }
    }

    fun drop(photoId: String) = synchronized(lock) {
        store.tx { store.photos().filter { it.photoId == photoId && it.draft }.forEach { store.removePhoto(it.photoId) } }
        sweep()
    }

    /** Rows nobody can use any more, then every file without a row. */
    fun sweep() = synchronized(lock) {
        val rows = store.tx {
            val all = store.photos()
            val out = store.trips().flatMap { it.stops }.filter { it.state == Stop.OUT }.mapTo(HashSet()) { it.orderId }
            val gone = all.filter { it.draft && it.orderId !in out }
            gone.forEach { store.removePhoto(it.photoId) }
            all - gone.toSet()
        }
        val names = rows.mapTo(HashSet()) { file(it.photoId).name }
        for (d in listOf(dir, File(dir, CAMERA_DIR))) d.listFiles()?.filter { it.isFile && it.name !in names }?.forEach { it.delete() }
    }

    private fun make(p: Photo, source: () -> InputStream?): Photo? {
        val jpeg = shrink.jpeg(source) ?: return null
        val part = File(dir, "${p.photoId}.jpg.part")
        dir.mkdirs()
        part.outputStream().use { it.write(jpeg); it.fd.sync() }
        if (!part.renameTo(file(p.photoId))) return null
        cameraFile(p.photoId).delete()
        return store.tx {
            // he may have marked the stop, or the hub taken the trip, while the camera was open
            if (store.photos().none { it.photoId == p.photoId }) return@tx null
            store.photos().filter { it.orderId == p.orderId && it.draft }.forEach { store.removePhoto(it.photoId) }
            p.copy(state = Photo.READY).also(store::savePhoto)
        }.also { sweep() }
    }
}
