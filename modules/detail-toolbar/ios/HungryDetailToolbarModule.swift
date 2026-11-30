import ExpoModulesCore
import UIKit

final class HungryDetailToolbarView: ExpoView {
  private let material = UIVisualEffectView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    material.isUserInteractionEnabled = false
    material.accessibilityElementsHidden = true
    material.layer.cornerCurve = .continuous
    if #available(iOS 26.0, *) {
      material.cornerConfiguration = .capsule()
    }
    addSubview(material)
    NotificationCenter.default.addObserver(
      self,
      selector: #selector(updateMaterial),
      name: UIAccessibility.reduceTransparencyStatusDidChangeNotification,
      object: nil
    )
    updateMaterial()
  }

  @objc private func updateMaterial() {
    let reduceTransparency = UIAccessibility.isReduceTransparencyEnabled
    if reduceTransparency {
      material.effect = nil
      material.backgroundColor = .secondarySystemBackground
    } else {
      material.backgroundColor = .clear
      if #available(iOS 26.0, *) {
        material.effect = UIGlassEffect(style: .regular)
      } else {
        material.effect = UIBlurEffect(style: .systemMaterial)
      }
    }
    // UIKit shapes the native glass. Explicitly clip blur and solid material on older iOS.
    if #unavailable(iOS 26.0) {
      material.clipsToBounds = true
    }
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    material.frame = bounds
    if #unavailable(iOS 26.0) {
      material.layer.cornerRadius = bounds.height / 2
    }
  }
}

public final class HungryDetailToolbarModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HungryDetailToolbar")
    View(HungryDetailToolbarView.self) {
      Prop("dark") { (view: HungryDetailToolbarView, dark: Bool) in
        view.overrideUserInterfaceStyle = dark ? .dark : .light
      }
    }
  }
}
