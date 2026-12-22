import Darwin
import Foundation

struct ShareInboxDraft: Codable {
  let id: UUID
  let text: String
  let receivedAt: Double
  let ownerAccountId: String?
}

struct ShareInboxSpool {
  static let appGroup = "group.app.hungry.mobile.share-imports"
  static let maximumTextLength = 8 * 1024
  private static let maximumDrafts = 128
  private static let retention: TimeInterval = 7 * 24 * 60 * 60
  private static let protection: FileProtectionType = .complete
  private let directory: URL

  init?(fileManager: FileManager = .default) {
    guard let container = fileManager.containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup)
    else { return nil }
    directory = container.appendingPathComponent("ShareInbox", isDirectory: true)
  }

  init(directory: URL) {
    self.directory = directory
  }

  func ownerAccountId() throws -> String? {
    do {
      return try JSONDecoder().decode(Owner.self, from: Data(contentsOf: ownerLocation)).accountId
    } catch where Self.isMissingFile(error) {
      return nil
    }
  }

  func setOwner(_ accountId: String?) throws {
    try prepareDirectory()
    let data = try JSONEncoder().encode(Owner(accountId: accountId))
    try writeProtected(data, to: ownerLocation)
  }

  func save(text: String, ownerAtPresentation: String?, now: Date = Date()) throws {
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          text.utf16.count <= Self.maximumTextLength
    else {
      throw SpoolError.invalidText
    }

    try prepareDirectory()
    let lockURL = directory.appendingPathComponent("capture.lock")
    let descriptor = open(lockURL.path, O_CREAT | O_WRONLY | O_CLOEXEC, S_IRUSR | S_IWUSR)
    guard descriptor >= 0 else { throw SpoolError.unavailable }
    defer { close(descriptor) }
    guard flock(descriptor, LOCK_EX) == 0 else { throw SpoolError.unavailable }
    defer { flock(descriptor, LOCK_UN) }
    guard try currentDrafts(now: now).count < Self.maximumDrafts else { throw SpoolError.full }

    let currentOwner = try ownerAccountId()
    let draft = ShareInboxDraft(
      id: UUID(),
      text: text,
      receivedAt: now.timeIntervalSince1970 * 1000,
      ownerAccountId: currentOwner == ownerAtPresentation ? currentOwner : nil
    )
    try writeProtected(try JSONEncoder().encode(draft), to: location(for: draft.id))
  }

  func read(now: Date = Date()) throws -> [ShareInboxDraft] {
    try prepareDirectory()
    let owner = try ownerAccountId()
    return try currentDrafts(now: now).filter { $0.ownerAccountId == nil || $0.ownerAccountId == owner }
  }

  private func currentDrafts(now: Date) throws -> [ShareInboxDraft] {
    let cutoff = now.addingTimeInterval(-Self.retention).timeIntervalSince1970 * 1000
    let locations = try FileManager.default.contentsOfDirectory(
      at: directory, includingPropertiesForKeys: nil, options: .skipsHiddenFiles
    )

    return try locations.compactMap { location -> ShareInboxDraft? in
      guard location.pathExtension == "json",
            let id = UUID(uuidString: location.deletingPathExtension().lastPathComponent)
      else { return nil }

      let data: Data
      do {
        data = try Data(contentsOf: location)
      } catch where Self.isMissingFile(error) {
        return nil
      }
      guard let draft = try? JSONDecoder().decode(ShareInboxDraft.self, from: data), draft.id == id
      else { return nil }
      if draft.receivedAt < cutoff {
        try removeIfPresent(location)
        return nil
      }
      return draft
    }.sorted { $0.receivedAt < $1.receivedAt }
  }

  func acknowledge(_ id: UUID) throws {
    let location = location(for: id)
    let data: Data
    do {
      data = try Data(contentsOf: location)
    } catch where Self.isMissingFile(error) {
      return
    }
    let draft = try JSONDecoder().decode(ShareInboxDraft.self, from: data)
    let owner = try ownerAccountId()
    guard draft.id == id, draft.ownerAccountId == nil || draft.ownerAccountId == owner
    else { return }
    try removeIfPresent(location)
  }

  enum SpoolError: Error { case invalidText, unavailable, full }

  private struct Owner: Codable {
    let accountId: String?
  }

  private var ownerLocation: URL {
    directory.appendingPathComponent("owner.json", isDirectory: false)
  }

  private func location(for id: UUID) -> URL {
    directory.appendingPathComponent(id.uuidString + ".json", isDirectory: false)
  }

  private func prepareDirectory() throws {
    try FileManager.default.createDirectory(
      at: directory,
      withIntermediateDirectories: true,
      attributes: [.protectionKey: Self.protection]
    )
    var protectedDirectory = directory
    var resourceValues = URLResourceValues()
    resourceValues.isExcludedFromBackup = true
    try protectedDirectory.setResourceValues(resourceValues)
  }

  private func writeProtected(_ data: Data, to url: URL) throws {
    try data.write(to: url, options: [.atomic, .completeFileProtection])
  }

  private func removeIfPresent(_ location: URL) throws {
    do {
      try FileManager.default.removeItem(at: location)
    } catch where Self.isMissingFile(error) {
      return
    }
  }

  private static func isMissingFile(_ error: Error) -> Bool {
    guard let error = error as? CocoaError else { return false }
    return error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile
  }
}
