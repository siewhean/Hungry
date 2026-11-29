import ExpoModulesCore
import UIKit

final class HungryDetailToolbarView: ExpoView {
  private let toolbar = UIToolbar()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    let appearance = UIToolbarAppearance()
    appearance.configureWithDefaultBackground()
    toolbar.standardAppearance = appearance
    toolbar.scrollEdgeAppearance = appearance
    toolbar.isUserInteractionEnabled = false
    addSubview(toolbar)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    toolbar.frame = bounds
  }
}

public final class HungryDetailToolbarModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HungryDetailToolbar")
    View(HungryDetailToolbarView.self) {}
  }
}
