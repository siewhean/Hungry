package app.hungry.mobile

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import org.json.JSONException
import org.json.JSONObject

internal data class ShareInboxDraft(
  val id: String,
  val text: String,
  val receivedAt: Long,
  val ownerAccountId: String?,
)

/** Single-process inbox under app-private, credential-protected, no-backup storage. */
internal object ShareInboxStore {
  const val MAX_SHARE_LENGTH = 8 * 1024
  private const val MAX_STATE_BYTES = 1024 * 1024
  private const val MAX_DRAFTS = 128
  private val maxAge = TimeUnit.DAYS.toMillis(7)
  private val uuidPattern =
    Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")

  @Synchronized
  fun capture(context: Context, text: String) {
    require(text.isNotBlank() && text.length <= MAX_SHARE_LENGTH)
    val directory = directory(context)
    val receivedAt = System.currentTimeMillis()
    if (liveDraftFiles(directory, receivedAt).size >= MAX_DRAFTS) {
      throw IOException("Share inbox is full")
    }

    val id = UUID.randomUUID().toString()
    val draft = JSONObject()
      .put("text", text)
      .put("receivedAt", receivedAt)
      .put("ownerAccountId", owner(directory) ?: JSONObject.NULL)
    writeAtomic(AtomicFile(draftFile(directory, id)), draft.toString().toByteArray(Charsets.UTF_8))
  }

  @Synchronized
  fun read(context: Context): List<ShareInboxDraft> {
    val directory = directory(context)
    val currentOwner = owner(directory)
    return liveDraftFiles(directory, System.currentTimeMillis())
      .mapNotNull(::decodeDraft)
      .filter { it.ownerAccountId == null || it.ownerAccountId == currentOwner }
      .sortedWith(compareBy({ it.receivedAt }, { it.id }))
  }

  @Synchronized
  fun acknowledge(context: Context, id: String) {
    require(uuidPattern.matches(id))
    val directory = directory(context)
    val file = draftFile(directory, id)
    val draft = decodeDraft(file) ?: return
    if (draft.ownerAccountId != null && draft.ownerAccountId != owner(directory)) return
    AtomicFile(file).delete()
    if (file.exists()) throw IOException("Could not remove share draft")
  }

  @Synchronized
  fun setOwner(context: Context, ownerAccountId: String?) {
    require(ownerAccountId == null || uuidPattern.matches(ownerAccountId))
    val directory = directory(context)
    writeAtomic(ownerFile(directory), ownerAccountId.orEmpty().toByteArray(Charsets.UTF_8))
  }

  @Synchronized
  fun readState(context: Context): String? {
    val file = AtomicFile(File(directory(context), "state.json"))
    val state = readAtomic(file) ?: return null
    if (state.size > MAX_STATE_BYTES) throw IOException("Share inbox state is too large")
    return state.toString(Charsets.UTF_8)
  }

  @Synchronized
  fun writeState(context: Context, state: String) {
    val bytes = state.toByteArray(Charsets.UTF_8)
    require(bytes.size <= MAX_STATE_BYTES)
    writeAtomic(AtomicFile(File(directory(context), "state.json")), bytes)
  }

  private fun directory(context: Context): File =
    File(context.noBackupFilesDir, "hungry-share-inbox").also {
      if (!it.isDirectory && !it.mkdirs()) throw IOException("Could not create share inbox")
    }

  private fun draftFile(directory: File, id: String) = File(directory, "$id.json")

  private fun liveDraftFiles(directory: File, now: Long): List<File> {
    val files = directory.listFiles() ?: throw IOException("Could not list share inbox")
    return files.filter { file ->
      if (file.extension == "json" && uuidPattern.matches(file.nameWithoutExtension)) {
        if (now - file.lastModified() > maxAge) {
          AtomicFile(file).delete()
          false
        } else {
          true
        }
      } else {
        // A stopped write may leave an uncommitted AtomicFile temporary file.
        if (file.name.endsWith(".json.new") && now - file.lastModified() > maxAge) file.delete()
        false
      }
    }
  }

  private fun ownerFile(directory: File) = AtomicFile(File(directory, "owner"))

  private fun owner(directory: File): String? {
    val storedOwner = readAtomic(ownerFile(directory))?.toString(Charsets.UTF_8) ?: return null
    if (storedOwner.isEmpty()) return null
    if (!uuidPattern.matches(storedOwner)) throw IOException("Invalid share inbox owner")
    return storedOwner
  }

  private fun decodeDraft(file: File): ShareInboxDraft? {
    val contents = readAtomic(AtomicFile(file)) ?: return null
    try {
      val json = JSONObject(contents.toString(Charsets.UTF_8))
      val owner = if (json.isNull("ownerAccountId")) null else json.getString("ownerAccountId")
      val text = json.getString("text")
      if (owner != null && !uuidPattern.matches(owner)) return null
      if (text.isBlank() || text.length > MAX_SHARE_LENGTH) return null
      return ShareInboxDraft(file.nameWithoutExtension, text, json.getLong("receivedAt"), owner)
    } catch (_: JSONException) {
      return null
    }
  }

  private fun readAtomic(file: AtomicFile): ByteArray? {
    if (!file.baseFile.exists() && !File(file.baseFile.path + ".bak").exists()) return null
    return file.readFully()
  }

  private fun writeAtomic(file: AtomicFile, bytes: ByteArray) {
    val stream = file.startWrite()
    try {
      stream.write(bytes)
      stream.fd.sync()
    } catch (error: IOException) {
      file.failWrite(stream)
      throw error
    }
    file.finishWrite(stream)
    if (readAtomic(file)?.contentEquals(bytes) != true) {
      throw IOException("Could not persist share inbox")
    }
  }
}
