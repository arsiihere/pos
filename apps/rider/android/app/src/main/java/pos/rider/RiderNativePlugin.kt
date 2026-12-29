package pos.rider

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject

/**
 * 12r §8.2 `RiderNative`: what the screens may ask. Glue only; the interface is apps/client/src/features/rider/native.ts.
 * A tap answers after its commit (RA-6). Nothing of a call is logged: it has the PIN, notes and numbers.
 */
@CapacitorPlugin(
    name = "RiderNative",
    permissions = [
        Permission(alias = PhoneSettings.NOTIFICATIONS, strings = [Manifest.permission.POST_NOTIFICATIONS]),
        Permission(alias = PhoneSettings.LOCATION, strings = [Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION]),
    ],
)
class RiderNativePlugin : Plugin() {
    private lateinit var rider: Rider
    private val push: () -> Unit = { notifyListeners("state", js(rider.state())) }

    override fun load() {
        rider = Rider.of(context)
        rider.screens.add(push)
        rider.opened()
    }

    /** Back from one of Android's pages: [PhoneSettings] may read differently now. */
    override fun handleOnResume() = rider.screen(true)

    override fun handleOnDestroy() {
        rider.screens.remove(push)
    }

    @PluginMethod
    fun state(call: PluginCall) = call.resolve(js(rider.state()))

    /** `{ reason }`: null = done. */
    @PluginMethod
    fun setHub(call: PluginCall) = rider.setHub(call.getString("address")) { call.resolve(reason(it)) }

    @PluginMethod
    fun pair(call: PluginCall) = rider.pair(call.getString("device_name") ?: Build.MODEL) { call.resolve(reason(it)) }

    @PluginMethod
    fun signIn(call: PluginCall) {
        val staff = call.getString("staff_id") ?: return call.reject("bad_choice", "bad_choice")
        val pin = call.getString("pin") ?: return call.reject("bad_choice", "bad_choice")
        rider.signIn(staff, pin, call.getBoolean("takeover") ?: false) {
            call.resolve(
                when (it) {
                    SignIn.Done -> JSObject().put("result", "done")
                    SignIn.NoWifi -> JSObject().put("result", "no_wifi")
                    is SignIn.TakeOver -> JSObject().put("result", "take_over").put("name", it.name)
                    is SignIn.Refused -> JSObject().put("result", "refused").put("code", it.code ?: JSONObject.NULL)
                },
            )
        }
    }

    @PluginMethod
    fun signOut(call: PluginCall) = rider.signOut {
        call.resolve(
            when (it) {
                SignOut.Done -> JSObject().put("result", "done")
                is SignOut.Unsent -> JSObject().put("result", "unsent").put("taps", it.taps)
            },
        )
    }

    @PluginMethod
    fun deliver(call: PluginCall) = tap(call) { order, signedIn ->
        rider.taps.deliver(DeliverCall(order, call.getString("mode_id"), call.getBoolean("already_paid") ?: false, call.getString("reference"), call.getString("photo_id")), signedIn)
    }

    @PluginMethod
    fun cameBack(call: PluginCall) = tap(call) { order, signedIn -> rider.taps.cameBack(order, call.getString("reason") ?: "", call.getString("note"), signedIn) }

    /** `{ undone }`: false = the 10 s are over. */
    @PluginMethod
    fun undo(call: PluginCall) {
        val undone = rider.taps.undo(call.getString("command_id") ?: "")
        call.resolve(JSObject().put("undone", undone))
        if (undone) rider.untapped(call.getString("command_id") ?: "")
        rider.changed()
    }

    @PluginMethod
    fun closeNotice(call: PluginCall) {
        val id = call.data.optLong("id", 0)
        rider.store.tx { rider.store.removeNotice(id) }
        call.resolve()
        rider.changed()
    }

    /** Opens the dialler with the number; he presses call himself, so no call permission. */
    @PluginMethod
    fun call(call: PluginCall) {
        val order = call.getString("order_id")
        val phone = rider.store.trips().flatMap { it.stops }.filter { it.orderId == order }.firstNotNullOfOrNull { it.contact?.phone }
            ?: return call.reject("not_found", "not_found")
        try {
            activity.startActivity(Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", phone, null)))
            call.resolve()
        } catch (_: Exception) {
            call.reject("no_dialler", "no_dialler")
        }
    }

    /** RA-8: the notifications speak the language of the screens. */
    @PluginMethod
    fun setLanguage(call: PluginCall) {
        val language = call.getString("language")
        if (language == null || language !in Texts.LANGUAGES) return call.reject("bad_choice", "bad_choice")
        rider.setLanguage(language)
        call.resolve()
    }

    /** The first run. Android asks once by itself for notifications (13+) and the location; after a no, and for the others, its page opens. */
    @PluginMethod
    fun openSetting(call: PluginCall) {
        val which = call.getString("which")
        if (which == PhoneSettings.LOCATION && !rider.trackingOn) return call.reject("bad_choice", "bad_choice") // GT-8: off → never asked
        if ((which == PhoneSettings.NOTIFICATIONS && Build.VERSION.SDK_INT >= 33) || which == PhoneSettings.LOCATION) {
            val s = getPermissionState(which)
            if (s == PermissionState.PROMPT || s == PermissionState.PROMPT_WITH_RATIONALE) return requestPermissionForAlias(which, call, "permissionAnswered")
        }
        val page = PhoneSettings.page(context, which) ?: return call.reject("bad_choice", "bad_choice")
        try {
            activity.startActivity(page)
            call.resolve()
        } catch (_: Exception) {
            call.reject("no_setting", "no_setting")
        }
    }

    @PermissionCallback
    private fun permissionAnswered(call: PluginCall) {
        call.resolve()
        rider.screen(true)
    }

    /** GT-7: he has read what is recorded, when, who sees it and for how long. Once per phone; before it nothing is recorded. */
    @PluginMethod
    fun understoodLocation(call: PluginCall) {
        rider.understoodLocation()
        call.resolve()
    }

    /** `{ started }`: false = no update, or a trip is open. */
    @PluginMethod
    fun installUpdate(call: PluginCall) = call.resolve(JSObject().put("started", rider.updates.install()))

    /** Pictures come with the door payments (12r-plan 3.9). */
    @PluginMethod
    fun takePhoto(call: PluginCall) = call.reject("not_built", "not_built")

    @PluginMethod
    fun pickPhoto(call: PluginCall) = call.reject("not_built", "not_built")

    private fun tap(call: PluginCall, make: (String, String?) -> String) {
        val order = call.getString("order_id") ?: return call.reject("bad_choice", "bad_choice")
        val id = try {
            make(order, rider.vault.session?.staffId)
        } catch (e: TapRefused) {
            return call.reject(e.why, e.why)
        } catch (e: Exception) { // e.g. a full disk: he must not read "Saved"
            RiderLog.error("tap_failed", e)
            return call.reject("not_saved", "not_saved")
        }
        call.resolve(JSObject().put("command_id", id))
        rider.changed()
        rider.tapped(id)
    }

    private fun reason(why: String?) = JSObject().put("reason", why ?: JSONObject.NULL)
    private fun js(o: JSONObject): JSObject = JSObject.fromJSONObject(o)
}
