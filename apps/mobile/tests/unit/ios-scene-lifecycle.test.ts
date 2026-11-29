import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The iOS 27 SDK refuses to launch an app without a UIScene manifest ("UIScene
// life cycle is required for apps built with this SDK"). React Native 0.85's
// RCTAppDelegate has no scene support, so the app ships its own SceneDelegate.
// These checks keep the manifest and the delegate class in step; the launch
// itself is covered by the iOS 27.2 simulator e2e run.
const ios = join(__dirname, '..', '..', 'ios', 'Bookkeeprr');
const plist = readFileSync(join(ios, 'Info.plist'), 'utf8');
const appDelegate = readFileSync(join(ios, 'AppDelegate.swift'), 'utf8');

describe('iOS UIScene life cycle', () => {
  it('declares a scene manifest with a single window scene', () => {
    expect(plist).toContain('<key>UIApplicationSceneManifest</key>');
    expect(plist).toContain('<key>UIWindowSceneSessionRoleApplication</key>');
    expect(plist).toMatch(/<key>UIApplicationSupportsMultipleScenes<\/key>\s*<false\/>/);
  });

  it('points the manifest at a SceneDelegate that exists', () => {
    expect(plist).toContain('<string>$(PRODUCT_MODULE_NAME).SceneDelegate</string>');
    expect(appDelegate).toMatch(/class SceneDelegate: UIResponder, UIWindowSceneDelegate/);
  });

  it('adopts the React Native window into the scene and forwards links', () => {
    expect(appDelegate).toContain('appWindow.windowScene = windowScene');
    expect(appDelegate).toContain('openURLContexts');
    expect(appDelegate).toContain('connectionOptions.urlContexts');
    expect(appDelegate).toContain('InitialLink.pending =');
  });

  it('serves the cold-start link to getInitialURL until the app moves on, pull-based', () => {
    expect(appDelegate).toContain('getInitialURL:reject:');
    expect(appDelegate).toContain('InitialLink.install()');
    // Not cleared by a read (every call answers, like the launch options)...
    const replacement = appDelegate.slice(
      appDelegate.indexOf('let replacement: @convention(block) (AnyObject, AnyObject, AnyObject)'),
    );
    expect(replacement.slice(0, replacement.indexOf('original(module'))).not.toContain(
      'pending = nil',
    );
    // ...but dropped by the first link that arrives, a continued activity, or the background.
    expect(appDelegate).toMatch(/openURLContexts[\s\S]{0,200}InitialLink\.pending = nil/);
    expect(appDelegate).toMatch(/sceneDidEnterBackground[\s\S]{0,200}InitialLink\.pending = nil/);
  });

  it('swizzles getInitialURL only once', () => {
    expect(appDelegate).toMatch(/guard !installed else \{ return \}/);
  });
});

describe('FoldStateModule geometry and noise', () => {
  const mod = readFileSync(join(__dirname, '../../ios/Bookkeeprr/FoldStateModule.swift'), 'utf8');

  it('derives the hinge line in screen space and converts it into the window', () => {
    expect(mod).toContain('HingeGeometry.line(screenBounds: screen.bounds');
    expect(mod).toContain('window.convert(window.bounds, to: screen.coordinateSpace)');
    // The arithmetic is executed by scripts/mobile-e2e/hinge-geometry-test.sh.
    const geo = readFileSync(join(__dirname, '../../ios/Bookkeeprr/HingeGeometry.swift'), 'utf8');
    expect(geo).toContain('let vertical = sb.width >= sb.height');
    expect(geo).toMatch(/guard x >= 0, x <= wbW else \{ return nil \}/);
  });

  it('logs only in debug builds and does not resend equal payloads', () => {
    expect(mod).toMatch(/#if DEBUG[\s\S]*NSLog\([\s\S]*#endif/);
    expect(mod).toContain('lastSent');
    expect(mod).not.toContain('requested');
  });

  it('coalesces hinge and bounds triggers and waits for a window that fits its screen', () => {
    expect(mod).toContain('scheduleSettle');
    expect(mod).toContain('geometryAgrees');
    expect(mod).toContain('settleMaxTries');
  });
});

describe('launch background', () => {
  it('paints the window and the React root view with a dynamic splash/light colour', () => {
    expect(appDelegate).toContain('let launchBackground = UIColor { traits in');
    expect(appDelegate).toContain('traits.userInterfaceStyle == .dark');
    expect(appDelegate).toContain('UIColor(red: 10.0 / 255');
    expect(appDelegate).toContain('UIColor(red: 246.0 / 255');
    expect(appDelegate).toContain('rootView.backgroundColor = launchBackground');
    expect(appDelegate).toContain('appWindow.backgroundColor = launchBackground');
  });
});

describe('launch screen colour', () => {
  const storyboard = readFileSync(join(ios, 'BootSplash.storyboard'), 'utf8');
  const colorset = JSON.parse(
    readFileSync(
      join(ios, 'Images.xcassets', 'BootSplashBackground.colorset', 'Contents.json'),
      'utf8',
    ),
  ) as {
    colors: { appearances?: { value: string }[]; color: { components: Record<string, string> } }[];
  };

  it('uses a catalog colour with a light and a dark appearance', () => {
    expect(plist).toContain('<string>BootSplash</string>');
    expect(storyboard).toContain('name="BootSplashBackground"');
    expect(storyboard).not.toContain('<namedColor');
    const dark = colorset.colors.find((c) => c.appearances?.some((a) => a.value === 'dark'));
    const light = colorset.colors.find((c) => !c.appearances);
    expect(Math.round(Number(dark?.color.components.red) * 255)).toBe(10);
    expect(Math.round(Number(dark?.color.components.blue) * 255)).toBe(12);
    expect(Math.round(Number(light?.color.components.red) * 255)).toBe(246);
    expect(Math.round(Number(light?.color.components.blue) * 255)).toBe(249);
  });
});
