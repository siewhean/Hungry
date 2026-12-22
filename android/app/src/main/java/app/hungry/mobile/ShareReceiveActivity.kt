package app.hungry.mobile

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import java.io.IOException

/**
 * The source app supplies data only. The main activity receives a wake-up signal
 * after the share is safely on disk and never sees the original Intent extras.
 */
class ShareReceiveActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      if (!BuildConfig.HUNGRY_SHARE_ENABLED ||
        intent.action != Intent.ACTION_SEND ||
        intent.type != "text/plain"
      ) {
        return
      }

      if (savedInstanceState == null) {
        val text = try {
          val extra = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)
          val clip = intent.clipData
          val sharedText = extra ?: clip?.takeIf { it.itemCount == 1 }?.getItemAt(0)?.text
          sharedText?.toString()
        } catch (_: RuntimeException) {
          null
        }
        if (text.isNullOrBlank() || text.length > ShareInboxStore.MAX_SHARE_LENGTH) {
          showSaveFailure()
          return
        }
        ShareInboxStore.capture(applicationContext, text)
      }

      startActivity(
        Intent(this, MainActivity::class.java)
          .setAction(INBOX_ACTION)
          .addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_SINGLE_TOP
          )
      )
    } catch (_: IOException) {
      showSaveFailure()
    } finally {
      finish()
    }
  }

  private fun showSaveFailure() {
    Toast.makeText(this, R.string.share_inbox_save_failed, Toast.LENGTH_SHORT).show()
  }

  companion object {
    const val INBOX_ACTION = "app.hungry.mobile.SHARE_INBOX_UPDATED"
  }
}
