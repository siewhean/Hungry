import Foundation
import React

@objc(HungryShareInbox)
final class HungryShareInbox: NSObject {
  private static let maximumStateBytes = 1024 * 1024
  private let queue = DispatchQueue(label: "app.hungry.mobile.share-inbox")

  @objc static func requiresMainQueueSetup() -> Bool { false }

  private var spool: ShareInboxSpool? {
    guard Bundle.main.object(forInfoDictionaryKey: "HungryShareImportsEnabled") as? Bool == true
    else { return nil }
    return ShareInboxSpool()
  }

  @objc(isEnabled:rejecter:)
  func isEnabled(resolve: RCTPromiseResolveBlock, rejecter _: RCTPromiseRejectBlock) {
    resolve(spool != nil)
  }

  @objc(read:rejecter:)
  func read(resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    queue.async {
      do {
        let drafts = try self.spool?.read() ?? []
        resolve(drafts.map { draft -> [String: Any] in
          [
            "id": draft.id.uuidString.lowercased(),
            "text": draft.text,
            "receivedAt": draft.receivedAt,
            "ownerAccountId": draft.ownerAccountId as Any? ?? NSNull(),
          ]
        })
      } catch {
        reject("share_inbox_read", "Couldn't read saved shares.", nil)
      }
    }
  }

  @objc(acknowledge:resolver:rejecter:)
  func acknowledge(
    _ id: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    guard let draftId = UUID(uuidString: id) else {
      reject("share_inbox_id", "Invalid share identifier.", nil)
      return
    }
    queue.async {
      do {
        try self.spool?.acknowledge(draftId)
        resolve(nil)
      } catch {
        reject("share_inbox_acknowledge", "Couldn't clear the saved share.", nil)
      }
    }
  }

  @objc(setOwner:resolver:rejecter:)
  func setOwner(
    _ accountId: String?, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    queue.async {
      do {
        try self.spool?.setOwner(accountId)
        resolve(nil)
      } catch {
        reject("share_inbox_owner", "Couldn't update the share inbox account.", nil)
      }
    }
  }

  @objc(readState:rejecter:)
  func readState(resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
    queue.async {
      do {
        let stateLocation = try self.stateLocation()
        do {
          let data = try Data(contentsOf: stateLocation)
          guard data.count <= Self.maximumStateBytes, let value = String(data: data, encoding: .utf8)
          else {
            reject("share_inbox_state_invalid", "Invalid saved share state.", nil)
            return
          }
          resolve(value)
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile {
          resolve(nil)
        }
      } catch {
        reject("share_inbox_state_read", "Couldn't read saved share state.", nil)
      }
    }
  }

  @objc(writeState:resolver:rejecter:)
  func writeState(
    _ state: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock
  ) {
    let data = Data(state.utf8)
    guard data.count <= Self.maximumStateBytes else {
      reject("share_inbox_state_too_large", "Saved share state is too large.", nil)
      return
    }
    queue.async {
      do {
        try data.write(to: self.stateLocation(), options: [.atomic, .completeFileProtection])
        resolve(nil)
      } catch {
        reject("share_inbox_state_write", "Couldn't write saved share state.", nil)
      }
    }
  }

  private func stateLocation() throws -> URL {
    let fileManager = FileManager.default
    let container = try fileManager.url(
      for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true
    )
    var directory = container.appendingPathComponent("HungryShareState", isDirectory: true)
    try fileManager.createDirectory(
      at: directory, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.complete]
    )
    var attributes = URLResourceValues()
    attributes.isExcludedFromBackup = true
    try directory.setResourceValues(attributes)
    return directory.appendingPathComponent("state.json", isDirectory: false)
  }

}
