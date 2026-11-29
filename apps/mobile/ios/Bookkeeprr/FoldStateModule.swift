import UIKit
import React

/// Reports the device hinge to JS with the same contract as Android's
/// `FoldStateModule.kt` (androidx.window): `getCurrent(): Promise<payload | null>`
/// and the `bookkeeprrFoldChanged` event, payload `{ state: FLAT | HALF_OPENED,
/// orientation: HORIZONTAL | VERTICAL, bounds (points, window coordinates),
/// isSeparating, occlusionType }`; `null` means no folding feature (a normal
/// iPhone or iPad, iOS before 27.1, or a closed / unknown hinge, i.e. the cover
/// screen). UIKit's `UIHingeInteraction` (iOS 27.1) reports only a status and an
/// angle, never a frame, so the hinge line is derived from the window: it runs
/// through the middle of the SCREEN, splitting its long axis, converted into the
/// window (see `hingeLine`).
@objc(BookkeeprrFoldState)
final class BookkeeprrFoldState: RCTEventEmitter {
  static let eventName = "bookkeeprrFoldChanged"
  private static let firstValueTimeout: TimeInterval = 1.5

  /// Last status delivered by UIKit as the payload's `state`; `nil` = no feature.
  private var status: Int? // UIHinge.Status.rawValue, kept as Int so the type itself needs no availability
  private var hasValue = false
  private var waiting: [RCTPromiseResolveBlock] = []
  private var interaction: AnyObject?
  private weak var attachedView: UIView?
  private var boundsObservation: NSKeyValueObservation?
  private var sceneObserver: NSObjectProtocol?
  private var lastSent: NSDictionary?

  override init() {
    super.init()
  }

  @objc override static func requiresMainQueueSetup() -> Bool { true }

  override func supportedEvents() -> [String]! { [Self.eventName] }

  override func startObserving() {}
  override func stopObserving() {}

  @objc(getCurrent:reject:)
  func getCurrent(_ resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async {
      self.attach()
      if self.hasValue {
        resolve(self.payload())
        return
      }
      guard #available(iOS 27.1, *) else {
        resolve(nil)
        return
      }
      self.waiting.append(resolve)
      // No first callback (no hinge on this device, or no window yet): "no signal".
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.firstValueTimeout) { [weak self] in
        guard let self, !self.waiting.isEmpty else { return }
        let pending = self.waiting
        self.waiting = []
        pending.forEach { $0(self.payload()) }
      }
    }
  }

  // MARK: - Attaching to the key window

  private func keyWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let active = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
    return active?.windows.first { $0.isKeyWindow } ?? active?.windows.first
  }

  private func attach() {
    guard #available(iOS 27.1, *) else { return }
    guard let window = keyWindow() else {
      // The scene is not up yet: attach when it activates.
      if sceneObserver == nil {
        sceneObserver = NotificationCenter.default.addObserver(
          forName: UIScene.didActivateNotification, object: nil, queue: .main
        ) { [weak self] _ in
          guard let self else { return }
          if let o = self.sceneObserver { NotificationCenter.default.removeObserver(o); self.sceneObserver = nil }
          self.attach()
        }
      }
      return
    }
    let view: UIView = window.rootViewController?.view ?? window
    if attachedView === view { return }
    detach()
    let hinge = UIHingeInteraction { [weak self] _, update in
      self?.handle(update.hinge?.status.rawValue)
    }
    view.addInteraction(hinge)
    interaction = hinge
    attachedView = view
    // A rotation or split-view resize moves the hinge line in window coordinates.
    boundsObservation = view.observe(\.bounds, options: [.new]) { [weak self] _, _ in
      DispatchQueue.main.async { self?.scheduleSettle() }
    }
  }

  private func detach() {
    boundsObservation = nil
    if #available(iOS 27.1, *), let hinge = interaction as? UIHingeInteraction, let view = attachedView {
      view.removeInteraction(hinge)
    }
    interaction = nil
    attachedView = nil
  }

  // MARK: - State

  @available(iOS 27.1, *)
  private func handle(_ raw: Int?) {
    status = raw
    hasValue = true
    scheduleSettle()
  }

  // MARK: - Settling

  private var settleWork: DispatchWorkItem?
  private var settleTries = 0
  private static let settleDelay: TimeInterval = 0.12
  private static let settleMaxTries = 8

  /// A fold changes the hinge status first and the screen and window a moment later
  /// (the cover screen is still the screen, or the window still has the old size), so
  /// a payload built at once can describe a geometry that is about to disappear (a
  /// "half open, horizontal" line across the cover, for instance). Every trigger (a
  /// hinge callback, a bounds change) coalesces into one evaluation about 120 ms later,
  /// which publishes only when the window agrees with its screen, and otherwise tries
  /// again (at most 8 times, then publishes what there is; JS also ignores a line that
  /// does not span its window, see `spansWindow`).
  private func scheduleSettle() {
    settleWork?.cancel()
    let work = DispatchWorkItem { [weak self] in self?.settle() }
    settleWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.settleDelay, execute: work)
  }

  /// The window fits inside its screen (a window that does not span it, like the 868 pt
  /// layout, is fine; one larger than its screen is a screen that has not caught up).
  private func geometryAgrees() -> Bool {
    guard let window = attachedView?.window else { return true }
    let screen = window.screen.bounds.size
    let size = window.bounds.size
    return size.width <= screen.width + 0.5 && size.height <= screen.height + 0.5
  }

  private func settle() {
    if !geometryAgrees(), settleTries < Self.settleMaxTries {
      settleTries += 1
      scheduleSettle()
      return
    }
    settleTries = 0
    logFeature()
    let pending = waiting
    waiting = []
    let value = payload()
    pending.forEach { $0(value) }
    emitIfKnown()
  }

  /// Debug aid for the device harness (fold-ctl-ios.py /native reads this line
  /// from the simulator log), the same text as the Android module's logcat line.
  private func logFeature() {
#if DEBUG
    if let p = payload(), let b = p["bounds"] as? [String: Double] {
      NSLog(
        "BookkeeprrFoldState feature state=%@ orientation=%@ separating=%@ occlusion=%@ bounds=%@",
        p["state"] as? String ?? "", p["orientation"] as? String ?? "",
        (p["isSeparating"] as? Bool) == true ? "true" : "false", p["occlusionType"] as? String ?? "",
        "\(b)")
    } else {
      NSLog("BookkeeprrFoldState feature none")
    }
#endif
  }

  private func emitIfKnown() {
    guard hasValue else { return }
    // A resize fires this on every frame; equal payloads are not sent again.
    let body = payload()
    let key = (body as NSDictionary?) ?? NSDictionary()
    if lastSent?.isEqual(key) == true { return }
    lastSent = key
    sendEvent(withName: Self.eventName, body: body)
  }

  /// Screen-space hinge line converted into the window; the arithmetic lives in
  /// `HingeGeometry` (unit-tested without UIKit).
  private func hingeLine(in window: UIWindow) -> (orientation: String, line: [String: Double])? {
    let screen = window.screen
    let frame = window.convert(window.bounds, to: screen.coordinateSpace)
    guard let l = HingeGeometry.line(screenBounds: screen.bounds, windowFrameInScreen: frame) else {
      return nil
    }
    return (l.orientation, ["left": l.left, "top": l.top, "right": l.right, "bottom": l.bottom])
  }

  /// A fresh dictionary per delivery. `nil` unless the hinge is partly or fully open
  /// and inside the window.
  private func payload() -> [String: Any]? {
    guard #available(iOS 27.1, *), let raw = status, let view = attachedView,
      let window = view.window, let state = UIHinge.Status(rawValue: raw)
    else { return nil }
    let name: String
    switch state {
    case .partiallyOpen: name = "HALF_OPENED"
    case .fullyOpen: name = "FLAT"
    default: return nil // closed (the cover screen) or unknown: no feature
    }
    guard let (orientation, line) = hingeLine(in: window) else { return nil }
    return [
      "state": name,
      "orientation": orientation,
      "bounds": line,
      "isSeparating": state == .partiallyOpen,
      "occlusionType": "NONE",
    ]
  }

  deinit {
    if let o = sceneObserver { NotificationCenter.default.removeObserver(o) }
  }
}
