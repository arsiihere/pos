package pos.rider

import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject

/**
 * 12r RA-2, RA-6: the app-private database. Android's default journal with synchronous FULL is kept: a commit is on
 * the disk before [tx] returns. Version 2 added `point` and `chunk`, version 3 `photo`.
 */
class SqliteStore(ctx: Context) : Store {
    private val helper = object : SQLiteOpenHelper(ctx.applicationContext, "rider.db", null, 3) {
        override fun onCreate(db: SQLiteDatabase) = (V1 + V2 + V3).forEach { db.execSQL(it) }
        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
            if (oldVersion < 2) V2.forEach { db.execSQL(it) }
            if (oldVersion < 3) V3.forEach { db.execSQL(it) }
        }
    }
    private val db: SQLiteDatabase get() = helper.writableDatabase

    @Synchronized
    override fun <T> tx(block: () -> T): T {
        val d = db
        d.beginTransaction()
        try {
            return block().also { d.setTransactionSuccessful() }
        } finally {
            d.endTransaction()
        }
    }

    override fun get(key: String): String? = rows("SELECT value FROM kv WHERE key = ?", key) { it.getString(0) }.firstOrNull()

    override fun set(key: String, value: String?) {
        if (value == null) run("DELETE FROM kv WHERE key = ?", key) else run("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", key, value)
    }

    override fun trips(): List<Trip> = rows("SELECT json FROM trip ORDER BY rowid") { TripJson.decode(it.getString(0)) }

    override fun saveTrips(trips: List<Trip>) = tx {
        run("DELETE FROM trip")
        trips.forEach { run("INSERT INTO trip (trip_id, json) VALUES (?, ?)", it.tripId, TripJson.encode(it)) }
    }

    override fun queue(): List<Tap> = rows(
        "SELECT seq, command_id, tap_id, staff_id, order_id, trip_id, type, payload, card, elapsed, boot_id, wall, send_after, fails, retry_at, timer_boot FROM queue ORDER BY seq",
    ) {
        Tap(
            seq = it.getLong(0), commandId = it.getString(1), tapId = it.getString(2), staffId = it.getString(3), orderId = it.getString(4),
            tripId = it.getString(5), type = it.getString(6), payload = it.getString(7), card = Cards.tapCard(JSONObject(it.getString(8))),
            stamp = Stamp(it.getLong(9), it.getInt(10), it.getLong(11)), sendAfter = it.getLong(12), fails = it.getInt(13),
            retryAt = it.getLong(14), timerBoot = it.getInt(15),
        )
    }

    override fun add(tap: Tap) = run(
        "INSERT INTO queue (command_id, tap_id, staff_id, order_id, trip_id, type, payload, card, elapsed, boot_id, wall, send_after, fails, retry_at, timer_boot) " +
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        tap.commandId, tap.tapId, tap.staffId, tap.orderId, tap.tripId, tap.type, tap.payload, Cards.tapJson(tap.card).toString(),
        tap.stamp.elapsed, tap.stamp.bootId, tap.stamp.wall, tap.sendAfter, tap.fails, tap.retryAt, tap.timerBoot,
    )

    /** Only the sending of a tap ever changes, never what he tapped. */
    override fun update(tap: Tap) =
        run("UPDATE queue SET send_after = ?, fails = ?, retry_at = ?, timer_boot = ? WHERE seq = ?", tap.sendAfter, tap.fails, tap.retryAt, tap.timerBoot, tap.seq)

    override fun remove(seq: Long) = run("DELETE FROM queue WHERE seq = ?", seq)

    override fun notices(): List<Notice> = rows("SELECT id, json FROM notice ORDER BY id") { Notice(it.getLong(0), it.getString(1)) }
    override fun addNotice(json: String) = run("INSERT INTO notice (json) VALUES (?)", json)
    override fun removeNotice(id: Long) = run("DELETE FROM notice WHERE id = ?", id)

    override fun track(): List<TrackRow> = rows("SELECT seq, json FROM point ORDER BY seq") { TrackJson.decode(it.getLong(0), it.getString(1)) }
    override fun addTrack(row: TrackRow) = run("INSERT INTO point (json) VALUES (?)", TrackJson.encode(row))
    override fun removeTrack(seqs: List<Long>) = tx { seqs.forEach { run("DELETE FROM point WHERE seq = ?", it) } }
    override fun chunks(): List<Chunk> = rows("SELECT chunk_id, body, made_at FROM chunk ORDER BY seq") { Chunk(it.getString(0), it.getString(1), it.getLong(2)) }
    override fun addChunk(chunk: Chunk) = run("INSERT INTO chunk (chunk_id, body, made_at) VALUES (?, ?, ?)", chunk.chunkId, chunk.body, chunk.madeAt)
    override fun removeChunk(chunkId: String) = run("DELETE FROM chunk WHERE chunk_id = ?", chunkId)

    override fun photos(): List<Photo> = rows("SELECT photo_id, staff_id, order_id, mode_id, reference, made_at, state, door_payment_id FROM photo ORDER BY seq") {
        Photo(it.getString(0), it.getString(1), it.getString(2), it.getString(3), it.text(4), it.getLong(5), it.getString(6), it.text(7))
    }
    override fun savePhoto(photo: Photo) = tx {
        run("INSERT OR IGNORE INTO photo (photo_id, staff_id, order_id, mode_id, made_at, state) VALUES (?, ?, ?, ?, ?, ?)", photo.photoId, photo.staffId, photo.orderId, photo.modeId, photo.at, photo.state)
        run("UPDATE photo SET reference = NULLIF(?, ''), state = ?, door_payment_id = NULLIF(?, '') WHERE photo_id = ?", photo.reference.orEmpty(), photo.state, photo.doorPaymentId.orEmpty(), photo.photoId)
    }
    override fun removePhoto(photoId: String) = run("DELETE FROM photo WHERE photo_id = ?", photoId)

    override fun wipe() = tx {
        for (t in listOf("kv", "trip", "queue", "point", "chunk", "photo")) run("DELETE FROM $t")
    }

    private fun Cursor.text(i: Int): String? = if (isNull(i)) null else getString(i)

    @Synchronized
    private fun run(sql: String, vararg args: Any) = db.execSQL(sql, args)

    @Synchronized
    private fun <T> rows(sql: String, vararg args: String, read: (Cursor) -> T): List<T> =
        db.rawQuery(sql, args).use { c -> buildList { while (c.moveToNext()) add(read(c)) } }

    private companion object {
        val V3 = listOf(
            "CREATE TABLE photo (seq INTEGER PRIMARY KEY AUTOINCREMENT, photo_id TEXT NOT NULL UNIQUE, staff_id TEXT NOT NULL, order_id TEXT NOT NULL, mode_id TEXT NOT NULL, " +
                "reference TEXT, made_at INTEGER NOT NULL, state TEXT NOT NULL, door_payment_id TEXT)",
        )
        val V2 = listOf(
            "CREATE TABLE point (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL)",
            "CREATE TABLE chunk (seq INTEGER PRIMARY KEY AUTOINCREMENT, chunk_id TEXT NOT NULL UNIQUE, body TEXT NOT NULL, made_at INTEGER NOT NULL)",
        )
        val V1 = listOf(
            "CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
            "CREATE TABLE trip (trip_id TEXT PRIMARY KEY, json TEXT NOT NULL)",
            "CREATE TABLE queue (seq INTEGER PRIMARY KEY AUTOINCREMENT, command_id TEXT NOT NULL UNIQUE, tap_id TEXT NOT NULL, staff_id TEXT NOT NULL, " +
                "order_id TEXT NOT NULL, trip_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL, card TEXT NOT NULL, " +
                "elapsed INTEGER NOT NULL, boot_id INTEGER NOT NULL, wall INTEGER NOT NULL, " +
                "send_after INTEGER NOT NULL, fails INTEGER NOT NULL, retry_at INTEGER NOT NULL, timer_boot INTEGER NOT NULL)",
            "CREATE TABLE notice (id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL)",
        )
    }
}
