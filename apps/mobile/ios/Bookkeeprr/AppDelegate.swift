import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import RNBootSplash
import FirebaseCore

/// The window and the React root view take a dynamic colour so nothing white
/// shows between the splash and the first React render, and a light-mode app does
/// not keep a dark window behind its light screens (rotation corners, overscroll,
/// keyboard and sheet gaps). Dark is the launch splash colour (BootSplash.storyboard,
/// 0A0A0C). Light is the light-mode app background, `lightColors.background` in
/// packages/tokens/src/tokens.ts (hsl(240 24% 97%) = 246, 246, 249).
let launchBackground = UIColor { traits in
  traits.userInterfaceStyle == .dark
    ? UIColor(red: 10.0 / 255, green: 10.0 / 255, blue: 12.0 / 255, alpha: 1)
    : UIColor(red: 246.0 / 255, green: 246.0 / 255, blue: 249.0 / 255, alpha: 1)
}

@main
class AppDelegate: RCTAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // Explicit Firebase init. RNFB's auto-init relies on Obj-C category
    // +load hooks that get dead-stripped on Swift apps without -ObjC, so
    // the safe path is to call it ourselves. Reads GoogleService-Info.plist
    // from the main bundle.
    FirebaseApp.configure()
    RecycledViewAccessibility.install()
    InitialLink.install()
    self.moduleName = "main"
    self.dependencyProvider = RCTAppDependencyProvider()
    self.initialProps = [:]
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  override func customize(_ rootView: RCTRootView) {
    super.customize(rootView)
    rootView.backgroundColor = launchBackground
    RNBootSplash.initWithStoryboard("BootSplash", rootView: rootView)
  }

  override func sourceURL(for bridge: RCTBridge) -> URL? {
    self.bundleURL()
  }

  override func bundleURL() -> URL? {
#if DEBUG
    return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
    return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
  }

  // Linking API — deep link / custom URL scheme handling.
  override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    return super.application(app, open: url, options: options) || RCTLinkingManager.application(app, open: url, options: options)
  }

  // Universal Links.
  override func application(
    _ application: UIApplication,
    continue userActivity: NSUserActivity,
    restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
  ) -> Bool {
    let result = RCTLinkingManager.application(application, continue: userActivity, restorationHandler: restorationHandler)
    return super.application(application, continue: userActivity, restorationHandler: restorationHandler) || result
  }
}

/// UIScene life cycle. The iOS 27 SDK refuses to launch an app without a scene
/// manifest ("UIScene life cycle is required for apps built with this SDK"),
/// but React Native 0.85's `RCTAppDelegate` still builds its window in
/// `application(_:didFinishLaunchingWithOptions:)`. This delegate adopts that
/// window into the connected scene and forwards the link callbacks that UIKit
/// delivers to the scene (not the application) once a scene manifest exists.
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }
    if let appWindow = (UIApplication.shared.delegate as? RCTAppDelegate)?.window {
      appWindow.windowScene = windowScene
      appWindow.backgroundColor = launchBackground
      appWindow.makeKeyAndVisible()
      window = appWindow
    }
    // Cold start by a link: with a scene manifest UIKit no longer puts the URL
    // in the launch options, so React Native's `getInitialURL` (which reads
    // them) would resolve null. Keep the URL for `InitialLink` to hand to JS
    // when it asks, however late it does.
    InitialLink.pending = (connectionOptions.urlContexts.map { $0.url }
      + connectionOptions.userActivities.compactMap { $0.webpageURL }).first
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    // A link that arrives while the app runs supersedes the cold-start one.
    InitialLink.pending = nil
    for context in URLContexts {
      _ = RCTLinkingManager.application(UIApplication.shared, open: context.url, options: [:])
    }
  }

  func sceneDidEnterBackground(_ scene: UIScene) {
    // The cold start is over: a later `getInitialURL` must not replay the old link.
    InitialLink.pending = nil
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    InitialLink.pending = nil
    _ = RCTLinkingManager.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }
}

/// Pull-based cold-start link. `RCTLinkingManager.getInitialURL` reads the URL
/// from the bridge's launch options only; this falls back to the URL the scene
/// connected with. Like the launch options it replaces, it answers every call
/// until the app has moved on (the first link that arrives while it runs, or the
/// app going to the background). Links that arrive while the app runs still go
/// through the live "url" event.
enum InitialLink {
  static var pending: URL?
  private static var installed = false

  static func install() {
    // Swizzling twice would wrap the replacement in itself.
    guard !installed else { return }
    installed = true
    guard let cls = NSClassFromString("RCTLinkingManager") else { return }
    let selector = NSSelectorFromString("getInitialURL:reject:")
    guard let method = class_getInstanceMethod(cls, selector) else { return }
    typealias Resolve = @convention(block) (Any?) -> Void
    typealias Original = @convention(c) (AnyObject, Selector, AnyObject, AnyObject) -> Void
    let original = unsafeBitCast(method_getImplementation(method), to: Original.self)
    let replacement: @convention(block) (AnyObject, AnyObject, AnyObject) -> Void = { module, resolve, reject in
      if let url = InitialLink.pending {
        unsafeBitCast(resolve, to: Resolve.self)(url.absoluteString)
        return
      }
      original(module, selector, resolve, reject)
    }
    method_setImplementation(method, imp_implementationWithBlock(replacement))
  }
}

/// Fabric recycles `RCTViewComponentView` instances between components, and
/// React Native only resets `accessibilityViewIsModal` when the React prop
/// changes. UIKit's accessibility runtime can mark a view modal on its own: a
/// dimmed overlay scrim inside a `Modal` comes out of its dismissal flagged,
/// with the prop still false. Recycled into the next `Modal` (on iPad: the
/// reader's Display popover after the Contents panel), that stray flag hides
/// everything else on screen from VoiceOver and XCUITest. Clearing it when a
/// view enters the recycle pool closes that hole. The app's own modal roots set
/// the prop from their open state, so it is already false at that point.
enum RecycledViewAccessibility {
  static func install() {
    guard let cls = NSClassFromString("RCTViewComponentView") else { return }
    let selector = NSSelectorFromString("prepareForRecycle")
    guard let method = class_getInstanceMethod(cls, selector) else { return }
    typealias Original = @convention(c) (AnyObject, Selector) -> Void
    let original = unsafeBitCast(method_getImplementation(method), to: Original.self)
    let replacement: @convention(block) (AnyObject) -> Void = { view in
      original(view, selector)
      (view as? UIView)?.accessibilityViewIsModal = false
    }
    method_setImplementation(method, imp_implementationWithBlock(replacement))
  }
}
