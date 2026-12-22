import UIKit
import UniformTypeIdentifiers

final class ShareViewController: UIViewController {
  private let spool = ShareInboxSpool()
  private var accountAtPresentation: String?
  private var sourceParts: [String] = []
  private let status = UILabel()
  private let note = UITextField()
  private let save = UIButton(type: .system)

  override func viewDidLoad() {
    super.viewDidLoad()
    setupView()

    guard let spool else {
      status.text = "Open Hungry and try sharing again."
      return
    }

    do {
      accountAtPresentation = try spool.ownerAccountId()
    } catch {
      status.text = "Open Hungry and try sharing again."
      return
    }

    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    Task { @MainActor in
      sourceParts = await readSource(items)
      updateSaveAvailability()
    }
  }

  private func setupView() {
    view.backgroundColor = .systemBackground
    let heading = UILabel()
    heading.text = "Save to Hungry"
    heading.font = .preferredFont(forTextStyle: .title2)
    heading.adjustsFontForContentSizeCategory = true
    heading.accessibilityTraits.insert(.header)

    status.text = "Reading the shared link…"
    status.textColor = .secondaryLabel
    status.font = .preferredFont(forTextStyle: .body)
    status.adjustsFontForContentSizeCategory = true
    status.numberOfLines = 0

    note.placeholder = "Add a note"
    note.accessibilityLabel = "Optional note"
    note.borderStyle = .roundedRect
    note.addTarget(self, action: #selector(updateSaveAvailability), for: .editingChanged)

    save.configuration = .filled()
    save.setTitle("Save", for: .normal)
    save.isEnabled = false
    save.addTarget(self, action: #selector(saveDraft), for: .touchUpInside)

    let cancel = UIButton(type: .system)
    cancel.setTitle("Cancel", for: .normal)
    cancel.addTarget(self, action: #selector(cancelShare), for: .touchUpInside)

    let buttons = UIStackView(arrangedSubviews: [cancel, save])
    buttons.spacing = 12
    buttons.distribution = .fillEqually

    // The share sheet may be short, especially with the keyboard or larger accessibility text.
    let scroll = UIScrollView()
    scroll.translatesAutoresizingMaskIntoConstraints = false
    scroll.keyboardDismissMode = .interactive
    view.addSubview(scroll)

    let content = UIStackView(arrangedSubviews: [heading, status, note, buttons])
    content.axis = .vertical
    content.spacing = 16
    content.translatesAutoresizingMaskIntoConstraints = false
    scroll.addSubview(content)
    let margins = view.layoutMarginsGuide
    NSLayoutConstraint.activate([
      scroll.leadingAnchor.constraint(equalTo: margins.leadingAnchor),
      scroll.trailingAnchor.constraint(equalTo: margins.trailingAnchor),
      scroll.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      scroll.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
      content.leadingAnchor.constraint(equalTo: scroll.contentLayoutGuide.leadingAnchor),
      content.trailingAnchor.constraint(equalTo: scroll.contentLayoutGuide.trailingAnchor),
      content.topAnchor.constraint(equalTo: scroll.contentLayoutGuide.topAnchor, constant: 24),
      content.bottomAnchor.constraint(equalTo: scroll.contentLayoutGuide.bottomAnchor, constant: -24),
      content.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor),
      save.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
    ])
  }

  @objc private func updateSaveAvailability() {
    let hasSource = !sourceParts.isEmpty
    let withinLimit = combinedText.utf16.count <= ShareInboxSpool.maximumTextLength
    save.isEnabled = hasSource && withinLimit
    if !hasSource {
      status.text = "This share did not include a link or text."
    } else if !withinLimit {
      status.text = "This share is too long. Try sharing just the link or shorten your note."
    } else {
      status.text = "Your share will sync when you open Hungry."
    }
  }

  @objc private func saveDraft() {
    guard save.isEnabled, let spool else { return }
    save.isEnabled = false
    do {
      try spool.save(text: combinedText, ownerAtPresentation: accountAtPresentation)
      extensionContext?.completeRequest(returningItems: nil)
    } catch ShareInboxSpool.SpoolError.full {
      status.text = "Open Hungry to review your saved shares, then try again."
      save.isEnabled = true
    } catch {
      status.text = "Couldn't save this share. Try again."
      save.isEnabled = true
    }
  }

  @objc private func cancelShare() {
    extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
  }

  private var combinedText: String {
    let noteText = note.text?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let source = sourceParts.joined(separator: "\n")
    return noteText.isEmpty || noteText == source ? source : source + "\n" + noteText
  }

  private func readSource(_ items: [NSExtensionItem]) async -> [String] {
    var parts: [String] = []

    for item in items.prefix(2) {
      for provider in (item.attachments ?? []).prefix(4) {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
           let url = await read(provider, identifier: UTType.url.identifier) as? URL,
           let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http" {
          append(url.absoluteString, to: &parts)
        }

        if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
           let text = await read(provider, identifier: UTType.plainText.identifier) as? String {
          append(text, to: &parts)
        }
      }
      if let caption = item.attributedContentText?.string {
        append(caption, to: &parts)
      }
    }

    return parts
  }

  private func append(_ value: String, to parts: inout [String]) {
    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
    if !trimmed.isEmpty && !parts.contains(trimmed) {
      parts.append(trimmed)
    }
  }

  private func read(_ provider: NSItemProvider, identifier: String) async -> NSSecureCoding? {
    await withCheckedContinuation { continuation in
      provider.loadItem(forTypeIdentifier: identifier, options: nil) { item, _ in
        continuation.resume(returning: item)
      }
    }
  }
}
