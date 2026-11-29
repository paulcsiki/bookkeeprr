# Dependency notes

Known problems with newer releases of third-party packages, the workaround we
carry for each, and how to check whether a later release fixed it. Read this
before a dependency upgrade and update it afterwards: re-run each "Re-test"
step, delete entries whose upstream fix has landed (and remove the workaround),
and add any new problem the upgrade turns up.

Each entry lists:

- **Affects**: the version range where we saw the problem.
- **Symptom**: what breaks, and where.
- **Workaround**: what we do about it today, with file pointers.
- **Re-test**: how to tell whether a newer release fixed it.

## Pinned or held back

### Playwright, pnpm, Node and BuildKit versions in the CI images

- **Affects**: any change to `playwright` (apps/web), `pnpm` (`packageManager`),
  the Node major, `moby/buildkit`, or the pinned `reactnativecommunity/react-native-android`
  image used for the Android debug build.
- **Symptom**: the prebuilt CI images (a Node + pnpm + 7z + zip image, and an e2e
  image that adds the docker CLI, compose, buildx and Playwright's Chromium) bake
  the versions in at build time. If the baked Playwright differs from
  `pnpm-lock.yaml`, the e2e job still passes but downloads the browser on every
  run (slow, not red). If the images are not rebuilt after their Dockerfiles
  change, jobs keep running on the old tag.
- **Workaround**: the versions (`NODE_VERSION`, `PNPM_VERSION`,
  `PLAYWRIGHT_VERSION`, `BUILDKIT_IMAGE`) and an image revision counter
  (`CI_IMAGES_REV`) live in one shared CI variables file. The image tags embed
  those values, so changing one selects a new tag. The Android build image is
  pinned to a version tag instead of `latest`.
- **Re-test**: after bumping any of them, bump the revision counter in the same
  file, build the CI images once, then run a tests pipeline. Keep the pnpm and
  Node versions in step with the `packageManager` field and the `format:check` job
  image tag.

### react-native-reanimated and react-native-worklets (mobile)

- **Affects**: reanimated 4.7.x and later, worklets 0.13.x and later.
- **Symptom**: reanimated 4.7 requires React Native 0.86 to 0.88 and worklets
  0.13. On our React Native 0.85 the native build fails its compatibility
  check (podspec / gradle). Jest does not catch this because it never builds
  native code.
- **Workaround**: `apps/mobile/package.json` pins `react-native-reanimated`
  `~4.6.0` and `react-native-worklets` `~0.12.2`, the newest pair that
  supports React Native 0.85. Gotcha: `pnpm add pkg@~4.6.0` saved the range
  as `^4.6.0`, and the next re-resolution pulled 4.7.1 back in, which then
  failed the Android build. Edit the tilde ranges in `package.json` by hand.
  `apps/mobile/tests/unit/native-compat.test.ts` now applies both packages'
  `compatibility.json` tables in Jest, so a mismatch fails locally.
- **Re-test**: not a bug, a version coupling. When React Native moves to
  0.86 or later, read
  `node_modules/react-native-reanimated/compatibility.json` and
  `node_modules/react-native-worklets/compatibility.json`, then move all three
  together. Confirm with the iOS and Android CI builds.

### react (mobile)

- **Affects**: any `react` other than the version React Native's renderer was
  built against.
- **Symptom**: React Native ships a renderer tied to one exact React version. A
  mismatch fails at runtime with "Incompatible React versions".
- **Workaround**: `apps/mobile` pins `react` exactly (currently `19.2.3`), and
  `overrides` in `pnpm-workspace.yaml` pins `react-test-renderer` to match. Do not let
  `pnpm update --latest` move it.
- **Re-test**: on a React Native upgrade, set `react` to the exact version in
  `node_modules/react-native/package.json` `peerDependencies.react`.

### typescript (all workspaces)

- **Affects**: TypeScript 7.x.
- **Symptom**: `typescript-eslint` 8.72 declares `typescript >=4.8.4 <6.1.0`, so
  TypeScript 7 is unsupported by the lint toolchain.
- **Workaround**: stay on TypeScript 6.0.x.
- **Re-test**: `npm view typescript-eslint peerDependencies`. Upgrade once the
  range includes 7.

### msw (mobile tests)

- **Affects**: msw 3.x.
- **Symptom**: msw 3 is ESM-only and drops `msw/native`. The mobile Jest setup
  is CommonJS, so every suite failed to load ("Jest encountered an unexpected
  token"). `server.listen({ onUnhandledRequest })` also changed shape.
- **Workaround**: stay on msw `^2` (`apps/mobile/package.json`).
- **Re-test**: moving needs either Jest's ESM mode or `transformIgnorePatterns`
  covering msw and its `@mswjs/*` dependencies, plus the new `listen` options.
  Treat it as its own task. Also delete `apps/mobile/tests/mocks/browser.ts`
  (the only `msw/native` user, imported by nothing).

### Babel 8 (mobile)

- **Affects**: `@babel/runtime` and `@babel/plugin-*` 8.x.
- **Symptom**: React Native's Babel preset (`@react-native/babel-preset`,
  through 0.88) is built on `@babel/core` 7. Babel 8 runtime helpers do not
  match what that preset emits.
- **Workaround**: keep `@babel/*` on 7.x.
- **Re-test**: `npm view @react-native/babel-preset@latest dependencies` and move
  to Babel 8 once it depends on `@babel/core` 8.

### React Native 0.85 native stack (mobile)

- **Held**: react-native 0.88, `@react-native/*` 0.88,
  `@react-native-community/cli` 21, react 19.3 (exact pin), reanimated 4.7 /
  worklets 0.13, `@react-native-firebase/*` 27, react-native-keychain 11,
  react-native-webview 14, react-native-fast-image 10,
  react-native-blob-util 1.x.
- **Why**: these change native code. They need the React Native upgrade-helper
  template diffs (Android Gradle, iOS Podfile/AppDelegate) and must be verified
  by the iOS and Android builds on the Mac runner. Do them together as one
  React Native upgrade.

### @react-native-community/blur (mobile, iOS only)

- **Version**: 4.4.1 (latest; the package has had no release since 2024-08).
  Added for the iOS glass chrome (kit `Glass`: tab bar, round bar buttons,
  docked search field, floating sheets).
- **Android excluded**: `apps/mobile/react-native.config.js` sets
  `platforms: { android: null }`, so the module is not autolinked or
  codegen'd on Android. Its Android side depends on the third-party
  `Dimezis/BlurView` artifact, and the designs use solid Material 3 surfaces
  there anyway; `Glass` never renders `BlurView` on Android. Jest mocks it in
  `apps/mobile/tests/setup.ts`.
- **Re-test**: on a React Native upgrade, check the iOS build still compiles
  the Fabric component (`codegenConfig.name` `rnblurview`) and that glass
  surfaces blur on the simulator. If the package stays unmaintained and breaks,
  replace `Glass`'s `BlurView` with another blur view; nothing else imports it.

### react-native-image-picker (mobile)

- **Version**: 8.3.0 (latest; a TurboModule, `codegenConfig.name`
  `RNImagePickerSpec`, so it runs on the new architecture). Used only by
  `src/lib/pickAvatarImage.ts` for the Account profile photo.
- **Android**: `minSdkVersion` is 24, below 30, so `android/app/build.gradle`
  adds `androidx.activity:activity:1.9.3` and `AndroidManifest.xml` declares the
  `ModuleDependencies` service that installs the backported Photo Picker on
  Android 11 and older. No runtime permission is needed for the library picker.
  Do not add `launchCamera` without a permission request: the manifest already
  declares `CAMERA` (QR sign-in), and the library then requires it granted.
- **iOS**: PHPicker needs no permission prompt, but the README asks for
  `NSPhotoLibraryUsageDescription`, which `Info.plist` has.
  `assetRepresentationMode: 'compatible'` hands HEIC photos over as JPEG; the
  server only accepts PNG, JPEG and WebP up to 1 MiB.
- **Quality type**: `quality` is a union of 0.1 steps (`PhotoQuality`), so
  0.85 fails typecheck; use 0.8.
- **Jest**: mocked in `apps/mobile/tests/setup.ts` (cancelled pick by default).
- **Re-test**: on a React Native or library upgrade, pick a photo on Account on
  an iPhone and on an Android 10 or older device (backported picker) and on a
  current Android, and check it uploads.

### androidx.window (mobile, Android)

- **Affects**: `androidx.window:window` and `window-java` 1.5.1 in
  `apps/mobile/android/app/build.gradle`.
- **Purpose**: not a problem entry; a new native dependency added for the
  foldable layouts. `BookkeeprrFoldState`
  (`apps/mobile/android/app/src/main/java/com/bookkeeprr/app/foldstate/`) reads
  Jetpack WindowManager's `FoldingFeature` (posture, hinge bounds,
  isSeparating) and hands it to `src/responsive/foldSource.ts`. Without a
  folding feature it reports `null` and the layouts fall back to window size.
- **Re-test**: on an upgrade, run
  `scripts/mobile-e2e-android.sh --local --foldable --flows foldable/` (the
  Pixel Fold AVD `bk-foldable`) and check `foldable/native-fold-real` still
  sees the posture change.

## Toolchain: Node 26 and pnpm 12

### Node 25+: no bundled corepack

- **Affects**: Node 25 and later, including the official `node:26-*` images.
- **Symptom**: `corepack enable` fails with "command not found".
- **Workaround**: CI and the Dockerfiles no longer use corepack. They install
  pnpm with `npm install -g pnpm@<version>` (CI only when `pnpm` is missing,
  so the Mac runner's existing pnpm is kept), and pnpm then switches itself to
  the `packageManager` pin.
- **Re-test**: none needed; this is the supported setup for pnpm 11+.

### Node 25+: built-in `localStorage` hides jsdom's

- **Affects**: Node 25 and later with Vitest's jsdom environment (seen on
  Node 26.13 + Vitest 4.1).
- **Symptom**: Node defines a global `localStorage` that is `undefined`
  without `--localstorage-file`. Vitest keeps globals Node already has, so jsdom
  tests failed with "Cannot read properties of undefined (reading 'getItem')".
- **Workaround**: `apps/web/vitest.config.ts` sets
  `execArgv: ['--no-experimental-webstorage']`.
- **Re-test**: remove the `execArgv` line and run
  `pnpm --filter @bookkeeprr/web test`. If `tests/components/mode.test.tsx`
  passes, Vitest now handles it and the flag can go.

### pnpm 11+: settings live in `pnpm-workspace.yaml`

- **Affects**: pnpm 11 and later (we are on 12).
- **Symptom**: `.npmrc` is read for auth/registry only, the `package.json`
  `pnpm` field is ignored, and pnpm 12 rejects unrecognised (for example
  kebab-case) keys in `pnpm-workspace.yaml`.
- **Workaround**: all settings (`storeDir`, `overrides`, `patchedDependencies`,
  `injectWorkspacePackages` for `pnpm deploy`, and so on) are camelCase keys in
  `pnpm-workspace.yaml`. There is no `.npmrc`.
- **Re-test**: none; this is the format going forward.

### pnpm 11+: dependency build scripts need `allowBuilds`

- **Affects**: pnpm 11 and later.
- **Symptom**: `pnpm install` fails with `ERR_PNPM_IGNORED_BUILDS` when any
  dependency with an install script is not listed.
- **Workaround**: `allowBuilds` in `pnpm-workspace.yaml` allows only
  `better-sqlite3` and `esbuild` and explicitly denies the rest, each with a
  reason. When an upgrade adds a new package with a script, read what the
  script does before allowing it.
- **Re-test**: none; review the list on each upgrade.

### pnpm 11+: `minimumReleaseAge` (1 day) by default

- **Affects**: pnpm 11 and later.
- **Symptom**: pnpm refuses to resolve versions published less than 24 hours
  ago. That is a deliberate supply-chain guard, which we keep. A direct
  dependency whose range only matches a brand-new release is added to
  `minimumReleaseAgeExclude` automatically.
- **Workaround**: on each upgrade, prune `minimumReleaseAgeExclude` in
  `pnpm-workspace.yaml`. Entries older than a day are no longer needed.
- **Re-test**: delete the exclude list, run `pnpm install`, and keep only what
  pnpm re-adds.

### Jest transform cache after a reinstall

- **Affects**: the first mobile test run after `node_modules` is rebuilt
  (for example after a pnpm major upgrade, which moves every package path).
- **Symptom**: a cold Babel transform cache made the suite about 4x slower,
  and two suites with 15 s `waitFor` timeouts failed. They passed on the next
  run.
- **Workaround**: none needed. If mobile tests fail right after a reinstall,
  re-run once before debugging.

## Upstream bugs with a local workaround

### @react-navigation/bottom-tabs native tabs: no tab item testID

- **Affects**: 7.21.0 (`@react-navigation/bottom-tabs/unstable`, the iPhone tab bar).
- **Symptom**: react-native-screens `Tabs.Screen` has `tabBarItemTestID` and
  `tabBarItemAccessibilityLabel` (the UITabBarItem accessibility identifier),
  but the navigator never forwards them, so the Maestro flows cannot tap
  `tab-home` and friends on the native bar.
- **Workaround**: `patches/@react-navigation__bottom-tabs@7.21.0.patch`, registered
  under `patchedDependencies` in `pnpm-workspace.yaml`, forwards two new options,
  `tabBarButtonTestID` and `tabBarAccessibilityLabel`, to those props (runtime in
  `lib/module` and `src`, types in `lib/typescript` and `src`). They are set in
  `apps/mobile/src/components/TabletAppShell.tsx`. The patch is keyed to the exact
  version `7.21.0` while `apps/mobile/package.json` allows `^7.21.0`: a lockfile
  bump to another 7.x makes pnpm reject the patch, so re-create it against the new
  version (`pnpm patch @react-navigation/bottom-tabs`) in the same change.
- **Re-test**: on upgrade, check whether `NativeBottomTabView.native.js` passes
  `tabBarItemTestID`; if so, delete the patch and the `patchedDependencies`
  entry, and rename the options to the upstream ones. Without the patch only the
  iPhone Maestro flows lose their tab taps; the app itself is unaffected.
- **Can be dropped when**: upstream forwards the two props itself.

### @react-navigation/bottom-tabs native tabs are an unstable API

- **Affects**: the iPhone shell (`apps/mobile/src/navigation/nativeTabs.tsx`),
  which imports from `@react-navigation/bottom-tabs/unstable` on top of
  react-native-screens' native tabs (UITabBar, Liquid Glass on iOS 26).
- **Symptom**: `unstable` means options, behaviour and types can change in a minor
  release. The shell only uses the native navigator on an iPhone; Android and iPad
  keep the JS tab bars, so the navigator type never changes while the app runs.
- **Workaround**: none beyond the patch above; the native-specific code is kept in
  `nativeTabs.tsx` and `TabletAppShell.tsx`.
- **Re-test**: after upgrading `@react-navigation/*` or `react-native-screens`, run
  the mobile Jest suite and the iPhone tab bar Maestro flows on a simulator, and
  check the tab bar, the search tab and the mini player inset by eye on iOS 26 or
  later.

### react-native-webview: class generic defaults to `undefined`

- **Affects**: 13.16.2, 13.17.0, 14.0.1 (13.16.1 was fine).
- **Symptom**: the root `index.d.ts` changed
  `declare class WebView<P = {}>` to `declare class WebView<P = undefined>`.
  `WebViewProps & undefined` is `never`, so every `<WebView>` prop and
  `useRef<WebView>` fails `tsc` with TS2769 "No overload matches this call ...
  is not assignable to type 'never'".
- **Workaround**: pass the generic explicitly: `useRef<WebView<object>>` and
  `<WebView<object> ...>` in
  `apps/mobile/src/features/reader/EpubWebView.tsx` and
  `apps/mobile/src/features/reader/MobiWebView.tsx`.
- **Re-test**:
  `grep "declare class WebView" apps/mobile/node_modules/react-native-webview/index.d.ts`.
  Once it reads `<P = {}>` (or no longer intersects with `P`), drop the
  explicit `<object>` and run `pnpm --filter @bookkeeprr/mobile typecheck`.

### node-cron: ESM build breaks when bundled to CJS

- **Affects**: node-cron 4.6.0 (4.2.1 was fine).
- **Symptom**: its ESM entry computes `daemonPath` from `import.meta.url` at
  import time. esbuild bundles the worker (`apps/web` `build:worker`) as CJS,
  where `import.meta.url` is `undefined`, so the worker crashed on boot with
  `ERR_INVALID_ARG_TYPE ... fileURLToPath`. Unit tests do not catch this; only
  booting the built image does.
- **Workaround**: `--external:node-cron` in `build:worker`, so Node `require()`s
  node-cron's own CJS build (`dist/node-cron.cjs`) at runtime.
- **Re-test**: drop the flag, run `pnpm --filter @bookkeeprr/web build:worker`,
  and `grep -c import_meta apps/web/dist/worker.cjs`. Non-zero means it is still
  needed. More generally: after any upgrade, boot the built image and confirm
  `/api/health` returns 200.

### lucide-react-native: icons ignore `accessibilityLabel`

- **Affects**: some release after 1.17.0 (seen on 1.72.0).
- **Symptom**: icons now get `aria-hidden="true"` unless they carry an
  `aria-*`, `role` or `title` prop (see `hasA11yProp` in the package).
  React Native's own `accessibilityLabel` does not count, so a labelled icon is
  hidden from screen readers and from Testing Library label queries.
  `tests/integration/library/series-tablet.test.tsx` caught it.
- **Workaround**: label icons with `aria-label` (React Native treats it as an
  alias for `accessibilityLabel`). Done in
  `apps/mobile/src/features/library/VolumeReadMark.tsx`. New code: never put
  `accessibilityLabel` directly on a lucide icon.
- **Re-test**: check
  `node_modules/lucide-react-native/dist/esm/shared/src/utils/hasA11yProp.mjs`.
  If it accepts `accessibilityLabel`, either prop works. Keeping `aria-label`
  is fine regardless.

### @react-native/jest-preset: `react-native` resolved through pnpm's hidden hoist

- **Affects**: `@react-native/jest-preset` 0.85.3 (and likely every version
  whose `jest-preset.js` maps `^react-native($|/.*)` via
  `require.resolve('react-native')`).
- **Symptom**: the preset resolves `react-native` from its own folder but does
  not declare it as a dependency, so under pnpm the lookup falls through to the
  hidden hoist `node_modules/.pnpm/node_modules/react-native`. The workspace
  has two react-native instances: the mobile one (react 19.2.3) and one that
  apps/web's `@stoplight/elements` auto-installs as a peer (react 19.3.1).
  Which one the hoist points at depends on install history, not the lockfile,
  so one checkout can be green while another fails about half the mobile
  suites with `TypeError: Cannot read properties of null (reading 'useRef')`
  (or `useReducer`): every RN component renders against the second React.
  Check with `readlink node_modules/.pnpm/node_modules/react-native`; the bad
  state is the `..._@react-native+jest-prese_...` instance whose react peer is
  19.3.1.
- **Workaround**: `apps/mobile/jest.config.js` overrides the preset's
  `^react-native($|/.*)` mapping with a path resolved from `apps/mobile`, so it
  always targets the copy the app depends on.
- **Re-test**: read `jest-preset.js` in `@react-native/jest-preset`. If it
  stops resolving `react-native` itself (or declares it as a peer), drop the
  override and run the mobile suite with the hidden hoist pointed at both
  instances (`ln -sfn` the symlink above) to confirm.

## Behaviour changes that needed test or snapshot updates

### @tanstack/virtual-core: container measured via `clientHeight`

- **Affects**: 3.19.x (via `@tanstack/react-virtual` 3.14.26). Earlier
  releases read `offsetHeight`.
- **Symptom**: jsdom reports 0 for every size. Tests that stubbed only
  `offsetHeight` rendered no virtual rows. Real browsers are unaffected.
- **Workaround**: `apps/web/tests/helpers/stub-layout.ts`
  (`stubElementHeight(px)`) stubs both `offsetHeight` and `clientHeight`. Use
  it in any jsdom test that renders a `VirtualList`.
- **Re-test**: not a bug. If virtual-list tests start rendering zero rows after
  an upgrade, grep `virtual-core/dist/esm/index.js` for the property it now
  reads and add it to the helper.

### @testing-library/react-native 14: render, fireEvent and act are async

- **Affects**: @testing-library/react-native 14.x (mobile tests).
- **Symptom**: `render`, `fireEvent.*`, `act`, `rerender` and `cleanup`
  return promises. About 600 call sites did not await them. They mostly
  passed, but under CI load a test could reach `waitFor` before the render
  had happened ("`render` function has not been called"), failing
  `tests/integration/calendar/calendar.test.tsx` in both mobile pipelines.
- **Workaround**: every call is awaited, and `apps/mobile/eslint.config.js`
  runs type-aware `@typescript-eslint/no-floating-promises` on `tests/**`, so
  a new un-awaited call fails `pnpm lint`. Render helpers should `return
render(...)` and be awaited at the call site.
- **Re-test**: none; keep the lint rule.

### jsdom: `background` shorthand serialization

- **Affects**: jsdom 31 (29 returned the value as set).
- **Symptom**: `el.style.background = 'transparent'` reads back as `"none"`
  (browsers return `"transparent"`).
- **Workaround**: assert the longhand (`style.backgroundColor`) in tests, as
  `tests/unit/reader/reader-chrome-controls.test.tsx` now does.
- **Re-test**: not a bug to wait on; prefer longhands in style assertions.

### zod: JSON Schema output for nullable fields

- **Affects**: zod 4.6.x versus 4.4.x.
- **Symptom**: `z.toJSONSchema` now emits nullable primitives as
  `"type": ["string", "null"]` rather than
  `"anyOf": [{"type": "string"}, {"type": "null"}]`. Both are valid
  OpenAPI 3.1. `tests/server/openapi/snapshot-freshness.test.ts` fails until
  the snapshot is regenerated.
- **Workaround**: regenerate with `pnpm --filter @bookkeeprr/website openapi:snapshot`.
- **Re-test**: expected churn on any zod upgrade. Diff the snapshot and confirm
  the path and schema counts are unchanged before committing it.
