import { Dimensions, Platform } from 'react-native';

const actual = jest.requireActual(
  '@/responsive/deviceKind',
) as typeof import('@/responsive/deviceKind');

describe('isTabletDevice', () => {
  const screen = (width: number, height: number) =>
    jest.spyOn(Dimensions, 'get').mockReturnValue({ width, height, scale: 2, fontScale: 1 });
  afterEach(() => jest.restoreAllMocks());

  it('iOS follows the iPad idiom, never the window', () => {
    const os = Platform.OS;
    (Platform as { OS: string }).OS = 'ios';
    try {
      jest.spyOn(Platform as { isPad: boolean }, 'isPad', 'get').mockReturnValue(true);
      expect(actual.isTabletDevice()).toBe(true);
      jest.spyOn(Platform as { isPad: boolean }, 'isPad', 'get').mockReturnValue(false);
      expect(actual.isTabletDevice()).toBe(false);
    } finally {
      (Platform as { OS: string }).OS = os;
    }
  });

  it('Android: a tablet screen is a tablet, a phone or a near-square foldable inner screen is not', () => {
    const os = Platform.OS;
    (Platform as { OS: string }).OS = 'android';
    try {
      screen(1280, 800);
      expect(actual.isTabletDevice()).toBe(true);
      screen(800, 1280);
      expect(actual.isTabletDevice()).toBe(true);
      screen(412, 915);
      expect(actual.isTabletDevice()).toBe(false);
      screen(832, 880);
      expect(actual.isTabletDevice()).toBe(false);
    } finally {
      (Platform as { OS: string }).OS = os;
    }
  });
});

describe('isIPhone', () => {
  const withOs = (os: string, pad: boolean | undefined, fn: () => void) => {
    const before = Platform.OS;
    (Platform as { OS: string }).OS = os;
    const spy = jest
      .spyOn(Platform as { isPad: boolean }, 'isPad', 'get')
      .mockReturnValue(pad as boolean);
    try {
      fn();
    } finally {
      spy.mockRestore();
      (Platform as { OS: string }).OS = before;
    }
  };
  afterEach(() => jest.restoreAllMocks());

  it('an iOS device without the pad idiom is an iPhone, the Duo included', () => {
    withOs('ios', false, () => expect(actual.isIPhone()).toBe(true));
    // The idiom is read once at module start; an unset value is not the iPad idiom either.
    withOs('ios', undefined, () => expect(actual.isIPhone()).toBe(true));
  });

  it('an iPad and anything on Android are not', () => {
    withOs('ios', true, () => expect(actual.isIPhone()).toBe(false));
    withOs('android', false, () => expect(actual.isIPhone()).toBe(false));
  });
});
