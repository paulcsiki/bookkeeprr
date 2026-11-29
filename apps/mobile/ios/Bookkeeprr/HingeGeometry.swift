import CoreGraphics

/// Pure hinge-line math, kept free of UIKit so a plain `swiftc` test can run it
/// (`scripts/mobile-e2e/hinge-geometry-test.sh`).
///
/// The hinge is fixed to the device: it splits the long axis of the SCREEN through its
/// middle (a wider-than-tall screen has a vertical hinge). A window that does not span
/// the screen (the sensor strip takes 84 pt in one layout) must not move it, so the
/// line is derived in screen space and expressed in window coordinates.
///
/// - Parameters:
///   - screenBounds: the screen's bounds in its own (interface-rotated) coordinate space.
///   - windowFrameInScreen: the window's frame in that same space.
/// - Returns: the orientation and the line in window coordinates, or nil when the line
///   falls outside the window (no signal). Edges are inclusive.
enum HingeGeometry {
  static func line(screenBounds sb: CGRect, windowFrameInScreen wf: CGRect)
    -> (orientation: String, left: Double, top: Double, right: Double, bottom: Double)?
  {
    let vertical = sb.width >= sb.height
    let wbW = Double(wf.width), wbH = Double(wf.height)
    if vertical {
      let x = Double(sb.midX - wf.minX)
      guard x >= 0, x <= wbW else { return nil }
      return ("VERTICAL", x, 0, x, wbH)
    }
    let y = Double(sb.midY - wf.minY)
    guard y >= 0, y <= wbH else { return nil }
    return ("HORIZONTAL", 0, y, wbW, y)
  }
}
