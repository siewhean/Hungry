package app.hungry.mobile

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import java.io.IOException

internal class ShareInboxModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {

  override fun getName(): String = NAME

  @ReactMethod
  fun isEnabled(promise: Promise) = promise.resolve(BuildConfig.HUNGRY_SHARE_ENABLED)

  @ReactMethod
  fun read(promise: Promise) = resolveInbox(promise) {
    Arguments.createArray().apply {
      ShareInboxStore.read(context).forEach { draft ->
        pushMap(Arguments.createMap().apply {
          putString("id", draft.id)
          putString("text", draft.text)
          putDouble("receivedAt", draft.receivedAt.toDouble())
          putString("ownerAccountId", draft.ownerAccountId)
        })
      }
    }
  }

  @ReactMethod
  fun acknowledge(id: String, promise: Promise) = resolveInbox(promise) {
    ShareInboxStore.acknowledge(context, id)
    null
  }

  @ReactMethod
  fun setOwner(ownerAccountId: String?, promise: Promise) = resolveInbox(promise) {
    ShareInboxStore.setOwner(context, ownerAccountId)
    null
  }

  @ReactMethod
  fun readState(promise: Promise) = resolveInbox(promise, requireIntake = false) {
    ShareInboxStore.readState(context)
  }

  @ReactMethod
  fun writeState(state: String, promise: Promise) = resolveInbox(promise, requireIntake = false) {
    ShareInboxStore.writeState(context, state)
    null
  }

  private fun resolveInbox(promise: Promise, requireIntake: Boolean = true, block: () -> Any?) {
    if (requireIntake && !BuildConfig.HUNGRY_SHARE_ENABLED) {
      promise.reject("E_SHARE_INBOX_DISABLED", "Share inbox is disabled in this build")
      return
    }
    try {
      promise.resolve(block())
    } catch (_: IOException) {
      promise.reject("E_SHARE_INBOX_IO", "Could not access the share inbox")
    } catch (_: IllegalArgumentException) {
      promise.reject("E_SHARE_INBOX_INPUT", "Invalid share inbox request")
    }
  }

  companion object {
    const val NAME = "HungryShareInbox"
    const val CHANGED_EVENT = "HungryShareInboxChanged"
  }
}

internal class ShareInboxPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == ShareInboxModule.NAME) ShareInboxModule(reactContext) else null

  override fun getReactModuleInfoProvider(): ReactModuleInfoProvider =
    ReactModuleInfoProvider {
      mapOf(
        ShareInboxModule.NAME to ReactModuleInfo(
          ShareInboxModule.NAME,
          ShareInboxModule::class.java.name,
          false,
          false,
          false,
          false,
        )
      )
    }
}
