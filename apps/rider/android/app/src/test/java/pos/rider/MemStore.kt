package pos.rider

/** [Store] in memory, with the rollback of a failed transaction. */
class MemStore : Store {
    private var kv = mapOf<String, String>()
    private var trips = listOf<Trip>()
    private var queue = listOf<Tap>()
    private var notices = listOf<Notice>()
    private var track = listOf<TrackRow>()
    private var chunks = listOf<Chunk>()
    private var photos = listOf<Photo>()
    private var ids = 0L
    var commits = 0
        private set
    private var depth = 0

    override fun <T> tx(block: () -> T): T {
        val before = arrayOf(kv, trips, queue, notices, track, chunks, photos)
        depth++
        try {
            return block().also { if (depth == 1) commits++ }
        } catch (e: Throwable) {
            @Suppress("UNCHECKED_CAST")
            run { kv = before[0] as Map<String, String>; trips = before[1] as List<Trip>; queue = before[2] as List<Tap>; notices = before[3] as List<Notice>; track = before[4] as List<TrackRow>; chunks = before[5] as List<Chunk>; photos = before[6] as List<Photo> }
            throw e
        } finally {
            depth--
        }
    }

    override fun get(key: String) = kv[key]
    override fun set(key: String, value: String?) { kv = if (value == null) kv - key else kv + (key to value) }
    override fun trips() = trips
    override fun saveTrips(trips: List<Trip>) { this.trips = trips }
    override fun queue() = queue
    override fun add(tap: Tap) { queue = queue + tap.copy(seq = ++ids) }
    override fun update(tap: Tap) { queue = queue.map { if (it.seq == tap.seq) tap else it } }
    override fun remove(seq: Long) { queue = queue.filter { it.seq != seq } }
    override fun notices() = notices
    override fun addNotice(json: String) { notices = notices + Notice(++ids, json) }
    override fun removeNotice(id: Long) { notices = notices.filter { it.id != id } }
    override fun track() = track
    override fun addTrack(row: TrackRow) { track = track + row.copy(seq = ++ids) }
    override fun removeTrack(seqs: List<Long>) { track = track.filter { it.seq !in seqs } }
    override fun chunks() = chunks
    override fun addChunk(chunk: Chunk) { chunks = chunks + chunk }
    override fun removeChunk(chunkId: String) { chunks = chunks.filter { it.chunkId != chunkId } }
    override fun photos() = photos
    override fun savePhoto(photo: Photo) { photos = if (photos.any { it.photoId == photo.photoId }) photos.map { if (it.photoId == photo.photoId) photo else it } else photos + photo }
    override fun removePhoto(photoId: String) { photos = photos.filter { it.photoId != photoId } }
    override fun wipe() { kv = emptyMap(); trips = emptyList(); queue = emptyList(); track = emptyList(); chunks = emptyList(); photos = emptyList() }
}

class FakePhone(var elapsed: Long = 100_000, var boot: Int = 7, var wall: Long = 1_798_500_000_000L) : Phone {
    override fun elapsed() = elapsed
    override fun bootId() = boot
    override fun wall() = wall
    fun pass(ms: Long) { elapsed += ms; wall += ms }
}
