// @testing-library/react-native v12.4+ ships the jest-native matchers built-in
// and auto-registers them on import, so the deprecated @testing-library/jest-native
// package (and its extend-expect import) is no longer needed.
import { configure } from '@testing-library/react-native';
import { server } from './mocks/server';
import { useConnectivity } from '@/state/connectivityStore';

// Heavy RN integration tests render full screens (react-query + MSW + SVG +
// Animated); they settle in <1s locally but the cold CI runner is ~7x slower
// and the 5s jest default also collides with RNTL's 5s waitFor default. Set it
// here (setupFilesAfterEnv runs for every project) — a project-level
// `testTimeout` in jest.config is ignored by Jest when using `projects`.
jest.setTimeout(30_000);

// On a COLD Jest transform cache (every CI run) the first render of a heavy
// screen lazily transforms dozens of modules inside the waitFor window, blowing
// RNTL's 1s default. The timed-out waitFor's last poll then runs after
// auto-cleanup and misreports "`render` function has not been called". A warm
// local cache never hits this — keep the ceiling below jest.setTimeout so a
// genuine element-not-found still surfaces as itself.
configure({ asyncUtilTimeout: 15_000 });

jest.mock('@/lib/secure-storage', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

// `react-native-safe-area-context` requires a native provider; in tests we
// return zero insets so AppBar and other safe-area-aware components render
// without crashing.
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const INSETS = { top: 0, right: 0, bottom: 0, left: 0 };
  const FRAME = { x: 0, y: 0, width: 375, height: 812 };
  // Real library: useSafeAreaInsets reads SafeAreaInsetsContext, which the
  // tablet shell overrides for its content region.
  const InsetsContext = React.createContext(INSETS);
  return {
    SafeAreaInsetsContext: InsetsContext,
    useSafeAreaInsets: () => React.useContext(InsetsContext),
    useSafeAreaFrame: () => FRAME,
    // The real provider measures its own view and provides those insets; the mock
    // provides the seed (`initialMetrics`), or what a test says the window now measures
    // (`globalThis.__measuredInsets`, which the root context never sees), else passes
    // through.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    SafeAreaProvider: ({ children, initialMetrics }: { children: any; initialMetrics?: any }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const measured = (globalThis as any).__measuredInsets;
      const value = measured ?? initialMetrics?.insets;
      return value
        ? React.createElement(InsetsContext.Provider, { value }, children)
        : React.createElement(React.Fragment, null, children);
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    SafeAreaConsumer: ({ children }: { children: (insets: typeof INSETS) => any }) =>
      children(INSETS),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    SafeAreaView: ({ children }: { children: any }) =>
      React.createElement(React.Fragment, null, children),
    initialWindowMetrics: { insets: INSETS, frame: FRAME },
  };
});

// AsyncStorage ships an in-memory Jest mock; wire it via the official path so
// every test gets a clean-ish store backed by a Map. Suites that need a fresh
// store call `await AsyncStorage.clear()` in beforeEach.
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest'),
);

// `@shopify/flash-list` v2 ships ESM that the RN jest preset does not transform
// (it relies on the New-Architecture native layout engine, unavailable in jsdom/
// node). Mock it with a minimal component that renders every item through
// `renderItem` so list contents are assertable in tests; the real virtualization
// + paging is device-verified.
jest.mock('@shopify/flash-list', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View } = require('react-native');
  function renderPart(part: unknown): unknown {
    if (!part) return null;
    if (React.isValidElement(part)) return part;
    return React.createElement(part as React.ComponentType);
  }
  // Imperative scroll calls, for tests (`FlashList.calls`).
  const flashCalls: { fn: string; args: unknown }[] = [];
  const FlashList = React.forwardRef(function FlashList(
    {
      data,
      renderItem,
      keyExtractor,
      testID,
      onViewableItemsChanged,
      extraData,
      ListHeaderComponent,
      ListFooterComponent,
      ListEmptyComponent,
      onScroll,
      onContentSizeChange,
      onLayout,
      contentContainerStyle,
      stickyHeaderIndices,
      refreshControl,
    }: {
      data?: readonly unknown[];
      renderItem?: (info: { item: unknown; index: number; target: string }) => unknown;
      keyExtractor?: (item: unknown, index: number) => string;
      testID?: string;
      onViewableItemsChanged?: (info: { viewableItems: unknown[] }) => void;
      extraData?: unknown;
      ListHeaderComponent?: unknown;
      ListFooterComponent?: unknown;
      ListEmptyComponent?: unknown;
      onScroll?: unknown;
      onContentSizeChange?: unknown;
      onLayout?: unknown;
      contentContainerStyle?: unknown;
      stickyHeaderIndices?: unknown;
      refreshControl?: unknown;
    },
    ref: unknown,
  ) {
    // Imperative scroll methods the screens call (no-ops: the real list is device-verified).
    React.useImperativeHandle(ref as never, () => ({
      scrollToOffset: (a: unknown) => {
        flashCalls.push({ fn: 'scrollToOffset', args: a });
      },
      scrollToIndex: (a: unknown) => {
        flashCalls.push({ fn: 'scrollToIndex', args: a });
        return Promise.resolve();
      },
      scrollToTop: () => undefined,
    }));
    const items = (data ?? []).map((item: unknown, index: number) => {
      const key = keyExtractor ? keyExtractor(item, index) : String(index);
      return React.createElement(
        View,
        { key },
        renderItem ? renderItem({ item, index, target: 'Cell' }) : null,
      );
    });
    // Surface `onViewableItemsChanged` + `extraData` on the host element's props
    // so tests can drive viewability and assert the re-render trigger. (This mock
    // re-renders every item each render and does NOT model recycling, so the
    // `extraData` wiring — which is what makes the real FlashList re-render its
    // materialized cells when external state changes — can only be guarded here
    // by asserting the prop. The recycle behavior itself is device-verified.)
    // Header, footer and the empty component render around the rows, and the
    // scroll props sit on the host so tests can drive scrolling and measuring.
    return React.createElement(
      View,
      {
        testID,
        onViewableItemsChanged,
        extraData,
        onScroll,
        onContentSizeChange,
        onLayout,
        contentContainerStyle,
        stickyHeaderIndices,
        refreshControl,
      },
      renderPart(ListHeaderComponent),
      (data ?? []).length === 0 ? renderPart(ListEmptyComponent) : null,
      items,
      renderPart(ListFooterComponent),
    );
  });
  (FlashList as unknown as { calls: typeof flashCalls }).calls = flashCalls;
  return { __esModule: true, FlashList };
});

// `react-native-webview` ships native code that cannot run in jest. Mock the
// `WebView` to a plain View that surfaces the `source` / `injectedJavaScript` /
// `onMessage` props so tests can assert the resource URI + auth headers and
// drive `onMessage` events. Real rendering + JS injection is device-verified.
// Injected JS is normally a no-op in jest (the mock forwarded no ref). To let
// tests assert imperative navigation (e.g. the MOBI foliate `goToHref`), the
// ref now implements `injectJavaScript`, recording each call into this log.
// Suites that assert against it clear it in `beforeEach`.
(globalThis as { __webviewInjectLog?: string[] }).__webviewInjectLog = [];
jest.mock('react-native-webview', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const WebView = React.forwardRef(function WebView(props: Record<string, unknown>, ref: unknown) {
    React.useImperativeHandle(ref, () => ({
      injectJavaScript: (js: string) => {
        (globalThis as { __webviewInjectLog?: string[] }).__webviewInjectLog?.push(js);
      },
    }));
    return React.createElement('RNCWebView', { testID: 'webview', ...props });
  });
  return { __esModule: true, WebView };
});

// `@react-native-community/blur` is a native view (iOS only; excluded from
// Android autolinking). Render it as a plain host element that keeps its props
// (blurType / blurAmount) so kit tests can assert glass surfaces blur.
jest.mock('@react-native-community/blur', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  const BlurView = React.forwardRef(function BlurView(
    props: Record<string, unknown>,
    ref: unknown,
  ) {
    return React.createElement('BlurView', { ...props, ref });
  });
  return { __esModule: true, BlurView, VibrancyView: BlurView };
});

// `react-native-pdf` ships native code. Mock the default-exported component to a
// plain View that surfaces `source` + `onPageChanged` so tests can assert the
// pdf serving URI + auth header and drive page changes. Real rendering is
// device-verified.
jest.mock('react-native-pdf', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  function Pdf(props: Record<string, unknown>) {
    return React.createElement('RNCPdf', { testID: 'pdf-view', ...props });
  }
  return { __esModule: true, default: Pdf };
});

// `react-native-image-picker` is a TurboModule (no native side in jest). The
// default resolves as a cancelled pick; suites drive a pick with
// `(launchImageLibrary as jest.Mock).mockResolvedValueOnce({ assets: [...] })`.
jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: jest.fn(async () => ({ didCancel: true })),
  launchCamera: jest.fn(async () => ({ didCancel: true })),
}));

// `react-native-track-player` ships native code (an audio playback service)
// that cannot run in jest. Mock the default-exported player API + the hooks the
// AudioReader consumes so components render and transport calls are assertable.
// Functions resolve promises; `useProgress`/`usePlaybackState`/`useActiveTrack`
// return stable stubs. Real playback + lock-screen behaviour is device/CI-only.
// A mutable playback-state holder so suites can drive `usePlaybackState` (e.g.
// to exercise the AudioReader's play/pause sync with the native player). Default
// is `undefined` (not playing). Reset to undefined in suites that mutate it.
(globalThis as { __rntpState?: string | undefined }).__rntpState = undefined;
jest.mock('react-native-track-player', () => {
  const player = {
    setupPlayer: jest.fn(async () => undefined),
    updateOptions: jest.fn(async () => undefined),
    registerPlaybackService: jest.fn(),
    add: jest.fn(async () => undefined),
    reset: jest.fn(async () => undefined),
    play: jest.fn(async () => undefined),
    pause: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
    seekTo: jest.fn(async () => undefined),
    seekBy: jest.fn(async () => undefined),
    setRate: jest.fn(async () => undefined),
    skip: jest.fn(async () => undefined),
    skipToNext: jest.fn(async () => undefined),
    skipToPrevious: jest.fn(async () => undefined),
    getProgress: jest.fn(async () => ({ position: 0, duration: 0, buffered: 0 })),
    getActiveTrackIndex: jest.fn(async () => 0),
    updateMetadataForTrack: jest.fn(async () => undefined),
    isServiceRunning: jest.fn(async () => false),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  };
  return {
    __esModule: true,
    default: player,
    ...player,
    useProgress: () => ({ position: 0, duration: 0, buffered: 0 }),
    usePlaybackState: () => ({
      state: (globalThis as { __rntpState?: string | undefined }).__rntpState,
    }),
    useActiveTrack: () => undefined,
    // Suites fire player events through globalThis.__rntpEmit(event, payload).
    useTrackPlayerEvents: (events: string[], handler: (e: { type: string }) => void) => {
      const g = globalThis as {
        __rntpHandlers?: { events: string[]; handler: (e: { type: string }) => void }[];
      };
      g.__rntpHandlers = g.__rntpHandlers ?? [];
      g.__rntpHandlers.push({ events, handler });
    },
    State: { None: 'none', Ready: 'ready', Playing: 'playing', Paused: 'paused' },
    Capability: {
      Play: 1,
      Pause: 3,
      Stop: 4,
      SeekTo: 5,
      JumpForward: 9,
      JumpBackward: 10,
    },
    Event: {
      RemotePlay: 'remote-play',
      RemotePause: 'remote-pause',
      RemoteSeek: 'remote-seek',
      RemoteJumpForward: 'remote-jump-forward',
      RemoteJumpBackward: 'remote-jump-backward',
      PlaybackQueueEnded: 'playback-queue-ended',
    },
    AppKilledPlaybackBehavior: {
      ContinuePlayback: 'continue-playback',
      StopPlaybackAndRemoveNotification: 'stop-playback-and-remove-notification',
    },
  };
});

// Centralized mock for `@react-native-firebase/messaging`. The actual mock
// implementation (and helpers like `__resetFirebaseMessaging`) lives in
// `tests/mocks/firebase-messaging.ts` so suites can import the helpers
// directly to drive the mocked state.
jest.mock('@react-native-firebase/messaging', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./mocks/firebase-messaging');
});

// @react-native-documents/picker is a TurboModule (getEnforcing at import), so
// any test importing the series sheets would crash without it. Tests that pick
// a file set `pick` / `keepLocalCopy` results per case.
jest.mock('@react-native-documents/picker', () => {
  const errorCodes = {
    OPERATION_CANCELED: 'OPERATION_CANCELED',
    IN_PROGRESS: 'ASYNC_OP_IN_PROGRESS',
    UNABLE_TO_OPEN_FILE_TYPE: 'UNABLE_TO_OPEN_FILE_TYPE',
    NULL_PRESENTER: 'NULL_PRESENTER',
  };
  return {
    errorCodes,
    isErrorWithCode: (e: unknown) => !!e && typeof e === 'object' && 'code' in e,
    types: { allFiles: '*/*' },
    pick: jest.fn(async () => {
      throw Object.assign(new Error('cancelled'), { code: errorCodes.OPERATION_CANCELED });
    }),
    keepLocalCopy: jest.fn(async (o: { files: { uri: string; fileName: string }[] }) =>
      o.files.map((f) => ({
        status: 'success',
        sourceUri: f.uri,
        localUri: `file:///cache/${f.fileName}`,
      })),
    ),
  };
});

// `react-native-blob-util` ships native file-I/O code that cannot run in jest.
// The controllable mock (and `__*` helpers to assert URLs/headers/paths and
// drive progress/completion) lives in `tests/mocks/blob-util.ts`; suites import
// the helpers directly. Real download + filesystem behaviour is device/CI-only.
jest.mock('react-native-blob-util', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./mocks/blob-util');
});

// NetInfo is a native module (no JS impl in jest). Default to a Wi-Fi connection
// so the Wi-Fi-only download gate doesn't block in tests; suites can override.
// `addEventListener` captures the latest callback into a module-scoped var and
// returns a no-op unsubscribe; tests drive emissions through the exported
// `__emitNetInfo(state)` handle (mirrors the FlashList prop-passthrough idiom
// for surfacing mock handles). `fetch` still resolves a connected state so the
// existing Wi-Fi-only download gate keeps working.
jest.mock('@react-native-community/netinfo', () => {
  let cb: ((state: { isConnected?: boolean; isInternetReachable?: boolean }) => void) | null = null;
  return {
    __esModule: true,
    default: {
      fetch: jest.fn().mockResolvedValue({ type: 'wifi', isConnected: true }),
      addEventListener: jest.fn((listener: typeof cb) => {
        cb = listener;
        return () => {
          cb = null;
        };
      }),
    },
    __emitNetInfo: (state: { isConnected?: boolean; isInternetReachable?: boolean }) => {
      cb?.(state);
    },
  };
});

// Global react-navigation mock — most tests render screens directly without
// wrapping in a NavigationContainer. The mock returns stable jest.fn()s so
// tests can override per-suite if they need to assert navigation calls.
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      reset: jest.fn(),
      replace: jest.fn(),
      push: jest.fn(),
      pop: jest.fn(),
      setOptions: jest.fn(),
      setParams: jest.fn(),
      getParent: jest.fn(() => ({
        navigate: jest.fn(),
        goBack: jest.fn(),
        reset: jest.fn(),
      })),
      addListener: jest.fn(() => () => undefined),
      removeListener: jest.fn(),
      isFocused: () => true,
      canGoBack: () => false,
    }),
    useRoute: () => ({ params: {}, key: 'mock-route', name: 'MockRoute' }),
    useFocusEffect: (cb: () => void | (() => void)) => {
      cb();
    },
    useNavigationState: () => undefined,
    useIsFocused: () => true,
  };
});

// The device is a phone unless a test says otherwise (the jest Dimensions mock
// is a 750x1334 "screen", which would read as a tablet on Android).
jest.mock('@/responsive/deviceKind', () => ({
  isTabletDevice: jest.fn(() => false),
  // Tests simulate tablets by window size on a (mock) iOS device with no iPad idiom, so
  // the iPhone rule (a wide window is the Duo) is off unless a test turns it on.
  isIPhone: jest.fn(() => false),
}));

// `react-native-reanimated` ships a worklet runtime + a Babel plugin that the
// node jest environment can't execute. Mock the slice the reader consumes:
// `Animated.View` renders to a plain View (forwarding style), shared values are
// plain mutable holders, `useAnimatedStyle` runs its factory eagerly, and
// `runOnJS` returns the function unchanged. Real worklet/UI-thread behavior is
// device-verified.
jest.mock('react-native-reanimated', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { View, ScrollView } = require('react-native');
  const AnimatedView = React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
    React.createElement(View, { ref, ...props }),
  );
  AnimatedView.displayName = 'Animated.View';
  return {
    __esModule: true,
    default: { View: AnimatedView, ScrollView },
    View: AnimatedView,
    ScrollView,
    // The UI-thread scroll handler becomes a plain onScroll that hands the
    // native event's payload to the worklet, so scroll tests keep working.
    useAnimatedScrollHandler:
      (h: { onScroll?: (e: unknown) => void }) => (e: { nativeEvent?: unknown }) =>
        h.onScroll?.(e?.nativeEvent ?? e),
    // One holder per hook call site, like the real hook (it survives re-renders).
    useSharedValue: (init: unknown) => React.useRef({ value: init }).current,
    useAnimatedStyle: (factory: () => unknown) => factory(),
    withTiming: (v: unknown) => v,
    withSpring: (v: unknown) => v,
    withRepeat: (v: unknown) => v,
    withSequence: (...vs: unknown[]) => vs[vs.length - 1],
    runOnJS: (fn: (...a: unknown[]) => unknown) => fn,
    Easing: {
      inOut: (_e: unknown) => _e,
      ease: 0,
      linear: 0,
      quad: 0,
      cubic: 0,
      bezier: () => 0,
      in: (_e: unknown) => _e,
      out: (_e: unknown) => _e,
    },
  };
});

// `react-native-gesture-handler` needs its native module + a host root. Mock
// the modern `Gesture` builder + `GestureDetector` to inert pass-throughs:
// `GestureDetector` renders its children, and every gesture builder method is
// chainable and returns the gesture. The component's gesture WIRING is
// device-verified; jest only asserts it renders the active page.
jest.mock('react-native-gesture-handler', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // Legacy `Swipeable` (used by SwipeToDelete): render the row content; the
  // swipe gesture + revealed actions are device-verified. forwardRef so the
  // component's `ref` (for `.close()`) doesn't trigger a function-ref warning.
  const Swipeable = React.forwardRef(
    ({ children }: { children: unknown }, _ref: unknown) => children,
  );
  Swipeable.displayName = 'Swipeable';
  const makeGesture = () => {
    const g: Record<string, (...a: unknown[]) => unknown> = {};
    const chain = () => g;
    for (const m of [
      'onBegin',
      'onStart',
      'onUpdate',
      'onChange',
      'onEnd',
      'onFinalize',
      'enabled',
      'minPointers',
      'maxPointers',
      'activateAfterLongPress',
      'minDistance',
      'shouldCancelWhenOutside',
      'numberOfTaps',
      'maxDelay',
      'direction',
      'simultaneousWithExternalGesture',
      'requireExternalGestureToFail',
    ]) {
      g[m] = chain;
    }
    return g;
  };
  return {
    __esModule: true,
    Swipeable,
    Directions: { RIGHT: 1, LEFT: 2, UP: 4, DOWN: 8 },
    GestureDetector: ({ children }: { children: unknown }) => children,
    GestureHandlerRootView: ({ children }: { children: unknown }) => children,
    Gesture: {
      Pinch: makeGesture,
      Pan: makeGesture,
      Tap: makeGesture,
      Fling: makeGesture,
      Simultaneous: (...gs: unknown[]) => gs[0],
      Race: (...gs: unknown[]) => gs[0],
      Exclusive: (...gs: unknown[]) => gs[0],
    },
  };
});

// gesture-handler v3's `ReanimatedSwipeable` (subpath import, used by
// SwipeToDelete): render the row content; the swipe gesture + revealed actions
// are device-verified. forwardRef so the `.close()` ref doesn't warn.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react');
  // Render the row content AND the revealed right-actions (the destructive
  // delete Pressable carries the `swipe-delete-<id>` testID + `onDelete`), so a
  // test can `fireEvent.press(getByTestId('swipe-delete-<id>'))` to exercise the
  // delete path synchronously. The swipe gesture itself is device-verified.
  const ReanimatedSwipeable = React.forwardRef(
    (
      { children, renderRightActions }: { children: unknown; renderRightActions?: () => unknown },
      _ref: unknown,
    ) =>
      React.createElement(
        React.Fragment,
        null,
        children,
        renderRightActions ? renderRightActions() : null,
      ),
  );
  ReanimatedSwipeable.displayName = 'ReanimatedSwipeable';
  return { __esModule: true, default: ReanimatedSwipeable };
});

// Default to phone-size viewport for all tests so existing phone-mode
// layouts keep rendering as they did pre-M5. Tablet-specific tests
// override this via their own jest.mock at the top of the file.
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 402, height: 874 }),
}));

// Silence two known framework warnings that flood the suite without
// indicating real test bugs:
//
// 1. react-test-renderer 19's `warnIfUpdatesNotWrappedWithActDEV`
//    fires on every async state settle even when @testing-library/
//    react-native already wraps the render in `act()`. Meta has
//    deprecated react-test-renderer for React 19 and recommends RNTL
//    going forward, so this is upstream noise we can't fix here.
//
// 2. `SafeAreaView has been deprecated and will be removed in a future
//    release` — emitted by react-native core when any component still
//    imports it from `react-native`. The migration to
//    react-native-safe-area-context is tracked separately.
//
// All other console.error/warn output still surfaces unchanged.
const realConsoleError = console.error;
const realConsoleWarn = console.warn;
console.error = (...args: unknown[]) => {
  const msg = typeof args[0] === 'string' ? args[0] : '';
  if (msg.includes('not wrapped in act')) return;
  realConsoleError(...args);
};
console.warn = (...args: unknown[]) => {
  const msg = typeof args[0] === 'string' ? args[0] : '';
  if (msg.includes('SafeAreaView has been deprecated')) return;
  realConsoleWarn(...args);
};

beforeAll(() => server.listen({ onUnhandledRequest: 'warn' }));

// Pin connectivity ONLINE before every test. `useConnectivity` is a
// module-global zustand store that persists across test files within a Jest
// worker, and nothing resets it — so an offline-mode suite that sets
// `serverReachable: false` (and doesn't restore it) leaves later suites
// derived offline, flipping online-flow integration tests into the new offline
// branches (e.g. SeriesOverview's offline state has no Move-to-group sheet).
// Defaulting every test online here makes that the explicit opt-out: the
// connectivity/offline suites set their own state in their own (file-level)
// `beforeEach`, which runs AFTER this one, so this does not disturb them.
beforeEach(() => {
  useConnectivity.setState({ deviceOnline: true, serverReachable: true, lastPingAt: 0 });
});

afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// React Query keeps an inactive query for `gcTime` (5 minutes) with a real
// timer, which holds a Jest worker open after the suite ends ("Jest did not exit
// one second after the test run has completed"). Tests never need that
// garbage collection: a client built in a test keeps its queries until the test
// file ends, and a test that sets its own `gcTime` keeps it.
jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  class TestQueryClient extends actual.QueryClient {
    constructor(config: Record<string, unknown> = {}) {
      const defaults = (config.defaultOptions ?? {}) as { queries?: Record<string, unknown> };
      super({
        ...config,
        defaultOptions: {
          ...defaults,
          queries: { gcTime: Infinity, ...(defaults.queries ?? {}) },
        },
      });
    }
  }
  return { ...actual, QueryClient: TestQueryClient };
});
