package expo.modules.smsretriever

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import androidx.core.content.ContextCompat
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.nio.charset.StandardCharsets
import java.security.MessageDigest

/**
 * Reads the sign-in text on Android without any SMS permission (Google's SMS
 * Retriever). Only a text that carries this app's 11-character hash reaches
 * the app, and only on the phone whose SIM received it.
 */
class SmsRetrieverModule : Module() {
  private var receiver: BroadcastReceiver? = null
  private var lastMessage: String? = null

  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("No Android context")

  override fun definition() = ModuleDefinition {
    Name("SmsRetriever")
    Events("onMessage", "onTimeout")

    Function("isAvailable") {
      GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context) == ConnectionResult.SUCCESS
    }

    Function("getAppHash") { appHash() }

    /** Starts waiting (up to 5 minutes) for the next text meant for this app. */
    AsyncFunction("start") {
      lastMessage = null
      listen()
      SmsRetriever.getClient(context).startSmsRetriever()
      true
    }

    /** A text that arrived before anyone subscribed to "onMessage", once. */
    Function("takeMessage") {
      val message = lastMessage
      lastMessage = null
      message
    }

    Function("stop") { unlisten() }

    OnDestroy { unlisten() }
  }

  private fun listen() {
    unlisten()
    val next = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != SmsRetriever.SMS_RETRIEVED_ACTION) return
        val extras = intent.extras ?: return
        @Suppress("DEPRECATION")
        val status = extras.get(SmsRetriever.EXTRA_STATUS) as? Status ?: return
        when (status.statusCode) {
          CommonStatusCodes.SUCCESS -> {
            val message = extras.getString(SmsRetriever.EXTRA_SMS_MESSAGE) ?: return
            lastMessage = message
            sendEvent("onMessage", mapOf("message" to message))
          }
          CommonStatusCodes.TIMEOUT -> sendEvent("onTimeout", mapOf<String, Any>())
        }
        unlisten()
      }
    }
    // Only Google Play services may deliver here (it holds SEND_PERMISSION).
    ContextCompat.registerReceiver(
      context, next, IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION),
      SmsRetriever.SEND_PERMISSION, null, ContextCompat.RECEIVER_EXPORTED,
    )
    receiver = next
  }

  private fun unlisten() {
    receiver?.let { runCatching { context.unregisterReceiver(it) } }
    receiver = null
  }

  /** The hash Google's SMS Retriever looks for: package name + signing certificate. */
  private fun appHash(): String? {
    val pm = context.packageManager
    val pkg = context.packageName
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageInfo(pkg, PackageManager.GET_SIGNATURES).signatures
    }
    val signature = signatures?.firstOrNull() ?: return null
    val digest = MessageDigest.getInstance("SHA-256")
    digest.update("$pkg ${signature.toCharsString()}".toByteArray(StandardCharsets.UTF_8))
    val hash = digest.digest().copyOfRange(0, 9)
    return Base64.encodeToString(hash, Base64.NO_PADDING or Base64.NO_WRAP).substring(0, 11)
  }
}
