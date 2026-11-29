import { Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { tokens } from '@/theme/tokens';
import {
  CompactTitleBar,
  Glass,
  KitPlatformProvider,
  PushBar,
  SearchField,
  Segmented,
  Sheet,
  TabBar,
  ToastHost,
  toast,
} from '@/components/kit';
import { useToasts } from '@/state/toastStore';
import { renderKit, styleOf, T } from './helpers';

// Mobile.css reconciliation: glass surfaces blur on iOS and are solid on
// Android; token values, sheet, toast and segmented geometry follow the CSS.

describe('Glass', () => {
  it('iOS: blur under the glass tint', async () => {
    const { getByTestId } = await renderKit(
      <Glass testID="g" radius={20}>
        <Text>x</Text>
      </Glass>,
    );
    const blur = getByTestId('g-blur', { includeHiddenElements: true });
    expect(blur.props.blurType).toBe('ultraThinMaterialDark');
    expect(blur.props.blurAmount).toBe(22);
    expect(blur.props.reducedTransparencyFallbackColor).toBe(T.elevated);
  });

  it('Android: never blurs, solid elevated (or the given solid)', async () => {
    const { getByTestId, queryByTestId } = await renderKit(
      <Glass testID="g" solid={T.elevated2}>
        <Text>x</Text>
      </Glass>,
      'android',
    );
    expect(queryByTestId('g-blur', { includeHiddenElements: true })).toBeNull();
    expect(styleOf(getByTestId('g')).backgroundColor).toBe(T.elevated2);
  });
});

describe('glass tokens', () => {
  it('match Mobile.css (card 58%, foreground 12%, lens background 72%)', () => {
    expect(T.glass).toBe('rgba(14, 14, 17, 0.58)');
    expect(T.glassBorder).toBe('rgba(242, 242, 242, 0.12)');
    expect(T.glassLens).toBe('rgba(9, 9, 11, 0.72)');
    expect(T.glassSheet).toBe('rgba(14, 14, 17, 0.86)');
  });

  it('light mode uses the mobile elevation steps and a solid lens', () => {
    const L = tokens.tsundoku.light;
    expect(L.elevated).toBe('hsl(240 20% 98.5%)');
    expect(L.elevated2).toBe('hsl(240 10% 93%)');
    expect(L.sunken).toBe('hsl(240 14% 95%)');
    expect(L.hover).toBe('hsl(240 12% 95%)');
    expect(L.glassLens.startsWith('rgb(')).toBe(true);
  });
});

describe('iOS chrome uses glass', () => {
  it('tab bar capsule and search button blur', async () => {
    const { getAllByTestId, getByTestId } = await renderKit(
      <TabBar active="home" onChange={() => undefined} onSearch={() => undefined} />,
    );
    expect(getByTestId('tab-search')).toBeTruthy();
    expect(getAllByTestId('tab-bar-glass-blur', { includeHiddenElements: true })).toHaveLength(1);
    expect(getAllByTestId('tab-search-glass-blur', { includeHiddenElements: true })).toHaveLength(
      1,
    );
  });

  it('search field is glass on iOS', async () => {
    const { getByTestId } = await renderKit(
      <SearchField value="" onChangeText={() => undefined} placeholder="Search" />,
    );
    expect(getByTestId('search-field-blur', { includeHiddenElements: true })).toBeTruthy();
  });

  it('search field is solid elevated2 on Android', async () => {
    const { getByTestId } = await renderKit(
      <SearchField value="" onChangeText={() => undefined} placeholder="Search" />,
      'android',
    );
    expect(styleOf(getByTestId('search-field')).backgroundColor).toBe(T.elevated2);
  });

  it('push bar gets a hairline once scrolled', async () => {
    const { getByTestId } = await renderKit(
      <PushBar backLabel="Home" onBack={() => undefined} title="Calendar" scrolled />,
    );
    expect(styleOf(getByTestId('push-bar')).borderBottomColor).toBe(T.border);
  });

  it('Android compact title bar: solid elevated, 20px left-aligned title', async () => {
    const { getByTestId, getByText } = await renderKit(
      <CompactTitleBar title="Library" visible />,
      'android',
    );
    expect(styleOf(getByTestId('compact-title-bar')).backgroundColor).toBe(T.elevated);
    expect(styleOf(getByText('Library')).fontSize).toBe(20);
  });
});

describe('Sheet per platform', () => {
  it('iOS partial sheets float inset on glass with radius 34', async () => {
    const { getByTestId } = await renderKit(
      <Sheet open label="Sort" onClose={() => undefined}>
        <Text>body</Text>
      </Sheet>,
    );
    expect(getByTestId('sheet-panel-blur', { includeHiddenElements: true })).toBeTruthy();
    expect(styleOf(getByTestId('sheet')).marginLeft).toBe(8);
    expect(styleOf(getByTestId('sheet')).marginRight).toBe(8);
    expect(styleOf(getByTestId('sheet-panel')).borderRadius).toBe(34);
  });

  it('Android sheets dock on a solid elevated surface without a border', async () => {
    const { getByTestId } = await renderKit(
      <Sheet open label="Sort" onClose={() => undefined}>
        <Text>body</Text>
      </Sheet>,
      'android',
    );
    const panel = styleOf(getByTestId('sheet-panel'));
    expect(panel.backgroundColor).toBe(T.elevated);
    expect(panel.borderTopLeftRadius).toBe(28);
    expect(panel.borderTopWidth).toBeUndefined();
  });
});

it('Android segmented buttons are 40dp at every size', async () => {
  const { getByTestId } = await renderKit(
    <Segmented
      label="Period"
      size="sm"
      value="week"
      onChange={() => undefined}
      options={[
        { value: 'week', label: 'Week' },
        { value: 'month', label: 'Month' },
      ]}
    />,
    'android',
  );
  expect(styleOf(getByTestId('segmented')).height).toBe(40);
});

it('Android snackbar: 12px margins, 6px corners', async () => {
  useToasts.setState({ toasts: [] });
  const { getByTestId } = await render(
    <ThemeProvider>
      <KitPlatformProvider platform="android">
        <ToastHost />
      </KitPlatformProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    toast({ message: 'Series removed' });
  });
  expect(styleOf(getByTestId('toast-card'))).toMatchObject({
    marginHorizontal: 12,
    borderRadius: 6,
  });
});
