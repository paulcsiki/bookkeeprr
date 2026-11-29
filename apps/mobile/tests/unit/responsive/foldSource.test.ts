import { DeviceEventEmitter, NativeModules } from 'react-native';
import { attachFoldSource, FOLD_EVENT } from '@/responsive/foldSource';
import { useFoldStore } from '@/responsive/foldStore';

const FEATURE = {
  state: 'HALF_OPENED',
  orientation: 'VERTICAL',
  bounds: { left: 420, top: 0, right: 421, bottom: 840 },
  isSeparating: true,
  occlusionType: 'FULL',
};

type Mod = { getCurrent: jest.Mock; addListener?: jest.Mock; removeListeners?: jest.Mock };
const natives = NativeModules as unknown as { BookkeeprrFoldState?: Mod };

beforeEach(() => {
  useFoldStore.getState().setRaw(null);
});
afterEach(() => {
  delete natives.BookkeeprrFoldState;
});

const flush = () => new Promise((r) => setImmediate(r));

describe('attachFoldSource with the native module', () => {
  it('reads the current feature and follows change events', async () => {
    natives.BookkeeprrFoldState = { getCurrent: jest.fn().mockResolvedValue(FEATURE) };
    const detach = attachFoldSource();
    await flush();
    expect(useFoldStore.getState().raw?.state).toBe('HALF_OPENED');
    DeviceEventEmitter.emit(FOLD_EVENT, { ...FEATURE, state: 'FLAT' });
    expect(useFoldStore.getState().raw?.state).toBe('FLAT');
    DeviceEventEmitter.emit(FOLD_EVENT, null);
    expect(useFoldStore.getState().raw).toBeNull();
    detach();
  });

  it('release removes the listener and clears the store', async () => {
    natives.BookkeeprrFoldState = { getCurrent: jest.fn().mockResolvedValue(FEATURE) };
    const detach = attachFoldSource();
    await flush();
    detach();
    expect(useFoldStore.getState().raw).toBeNull();
    DeviceEventEmitter.emit(FOLD_EVENT, FEATURE);
    expect(useFoldStore.getState().raw).toBeNull();
    detach(); // a second release is harmless
  });

  it('shares one subscription between consumers and keeps it until the last release', async () => {
    const getCurrent = jest.fn().mockResolvedValue(null);
    natives.BookkeeprrFoldState = { getCurrent };
    const a = attachFoldSource();
    const b = attachFoldSource();
    expect(getCurrent).toHaveBeenCalledTimes(1);
    a();
    DeviceEventEmitter.emit(FOLD_EVENT, FEATURE);
    expect(useFoldStore.getState().raw?.state).toBe('HALF_OPENED');
    b();
    expect(useFoldStore.getState().raw).toBeNull();
  });

  it('ignores a getCurrent that resolves after the last release', async () => {
    let resolve: (v: unknown) => void = () => undefined;
    natives.BookkeeprrFoldState = {
      getCurrent: jest.fn(() => new Promise((r) => (resolve = r))),
    };
    const detach = attachFoldSource();
    detach();
    resolve(FEATURE);
    await flush();
    expect(useFoldStore.getState().raw).toBeNull();
  });

  it('a late result from an earlier attach does not leak into a later one', async () => {
    let first: (v: unknown) => void = () => undefined;
    const getCurrent = jest
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (first = r)))
      .mockResolvedValueOnce(null);
    natives.BookkeeprrFoldState = { getCurrent };
    attachFoldSource()();
    const detach = attachFoldSource();
    await flush();
    first(FEATURE);
    await flush();
    expect(useFoldStore.getState().raw).toBeNull();
    detach();
  });

  it('survives a rejected getCurrent', async () => {
    natives.BookkeeprrFoldState = { getCurrent: jest.fn().mockRejectedValue(new Error('x')) };
    const detach = attachFoldSource();
    await flush();
    expect(useFoldStore.getState().raw).toBeNull();
    detach();
  });

  it('subscribes the native emitter once (iOS only delivers to subscribed emitters) and unsubscribes on the last release', async () => {
    const addListener = jest.fn();
    const removeListeners = jest.fn();
    natives.BookkeeprrFoldState = {
      getCurrent: jest.fn().mockResolvedValue(null),
      addListener,
      removeListeners,
    };
    const a = attachFoldSource();
    const b = attachFoldSource();
    expect(addListener).toHaveBeenCalledTimes(1);
    expect(addListener).toHaveBeenCalledWith(FOLD_EVENT);
    a();
    expect(removeListeners).not.toHaveBeenCalled();
    b();
    expect(removeListeners).toHaveBeenCalledWith(1);
  });

  it('is a no-op without the module (iPhone, iPad, iOS before 27.1)', () => {
    attachFoldSource()();
    expect(useFoldStore.getState().raw).toBeNull();
  });
});
