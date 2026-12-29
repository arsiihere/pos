package pos.rider

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKeys

/** 12r RA-7: the tokens in EncryptedSharedPreferences under a Keystore key, as apps/tablet (05b §5). */
class PrefsSecrets(ctx: Context) : Secrets {
    private val app = ctx.applicationContext
    private val prefs = Tolerant<SharedPreferences>(
        open = {
            EncryptedSharedPreferences.create(
                FILE,
                MasterKeys.getOrCreate(MasterKeys.AES256_GCM_SPEC),
                app,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
            )
        },
        reset = { app.deleteSharedPreferences(FILE) },
    )

    override fun get(key: String): String? = prefs.read(null) { it.getString(key, null) }

    override fun put(key: String, value: String?): Boolean = prefs.write {
        // commit, not apply: a session must be on the disk before the first call under it
        if (!it.edit().putString(key, value).commit()) throw IllegalStateException("commit failed")
    }

    private companion object {
        const val FILE = "rider_secure"
    }
}
