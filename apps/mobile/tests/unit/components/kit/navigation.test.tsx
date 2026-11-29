import { Text } from 'react-native';
import { fireEvent } from '@testing-library/react-native';
import { MoreVertical } from 'lucide-react-native';
import {
  ActivityButton,
  BackButton,
  BarIconButton,
  PushBar,
  Screen,
  SearchBarButton,
  TabBar,
  activityLabel,
} from '@/components/kit';
import { renderKit, styleOf, T } from './helpers';

describe('BackButton', () => {
  it('iOS is a 44px glass circle', async () => {
    const onBack = jest.fn();
    const { getByTestId } = await renderKit(<BackButton onBack={onBack} label="Back to Library" />);
    const b = getByTestId('back-button');
    expect(b.props.accessibilityLabel).toBe('Back to Library');
    // The 44px circle is a Glass surface: a real blur under the glass tint.
    const blur = getByTestId('back-button-glass-blur', { includeHiddenElements: true });
    expect(blur.props.blurType).toBe('ultraThinMaterialDark');
    await fireEvent.press(b);
    expect(onBack).toHaveBeenCalled();
  });

  it('Android is a 48px plain button, filled over media', async () => {
    const { getByTestId } = await renderKit(
      <BarIconButton
        icon={MoreVertical}
        label="More"
        onPress={() => undefined}
        overMedia
        testID="m"
      />,
      'android',
    );
    expect(styleOf(getByTestId('m'))).toMatchObject({ width: 48, backgroundColor: T.elevated });
  });
});

describe('PushBar', () => {
  it('iOS hides the title until scrolled', async () => {
    const { getByTestId } = await renderKit(
      <PushBar
        backLabel="Library"
        onBack={() => undefined}
        title="Vinland Saga"
        scrolled={false}
      />,
    );
    // Hidden from accessibility until it fades in.
    const hidden = getByTestId('push-bar-title', { includeHiddenElements: true });
    expect(styleOf(hidden).opacity).toBe(0);
    const r = await renderKit(
      <PushBar backLabel="Library" onBack={() => undefined} title="Vinland Saga" scrolled />,
    );
    expect(styleOf(r.getByTestId('push-bar-title')).opacity).toBe(1);
  });

  it('Android always shows the title and fills when scrolled', async () => {
    const { getByTestId } = await renderKit(
      <PushBar backLabel="Library" onBack={() => undefined} title="Vinland Saga" scrolled />,
      'android',
    );
    expect(styleOf(getByTestId('push-bar-title')).opacity).toBeUndefined();
    expect(styleOf(getByTestId('push-bar')).backgroundColor).toBe(T.elevated);
  });
});

describe('Screen', () => {
  it('dragging the page dismisses the keyboard (forms have no other way out)', async () => {
    const ios = await renderKit(
      <Screen title="Account" testID="kb">
        <Text>body</Text>
      </Screen>,
      'ios',
    );
    expect(ios.getByTestId('kb-scroll').props.keyboardDismissMode).toBe('interactive');
    const android = await renderKit(
      <Screen title="Account" testID="kba">
        <Text>body</Text>
      </Screen>,
      'android',
    );
    expect(android.getByTestId('kba-scroll').props.keyboardDismissMode).toBe('on-drag');
  });

  it('tab root renders the large title, eyebrow and body', async () => {
    const { getByTestId, getByText, queryByTestId } = await renderKit(
      <Screen title="Library" eyebrow="142 series" tabRoot>
        <Text>body</Text>
      </Screen>,
    );
    expect(getByTestId('large-title')).toBeTruthy();
    expect(getByText('142 series')).toBeTruthy();
    expect(getByText('body')).toBeTruthy();
    expect(queryByTestId('push-bar')).toBeNull();
    expect(getByTestId('compact-title-bar', { includeHiddenElements: true })).toBeTruthy();
  });

  it('pushed on Android: PushBar carries the title, no large title', async () => {
    const onPress = jest.fn();
    const { getByTestId, queryByTestId } = await renderKit(
      <Screen title="Account" back={{ label: 'Settings', onPress }}>
        <Text>body</Text>
      </Screen>,
      'android',
    );
    expect(getByTestId('push-bar')).toBeTruthy();
    expect(queryByTestId('large-title')).toBeNull();
    await fireEvent.press(getByTestId('back-button'));
    expect(onPress).toHaveBeenCalled();
  });

  it('pushed on iOS keeps the large title in the content', async () => {
    const { getByTestId } = await renderKit(
      <Screen title="Account" back={{ label: 'Settings', onPress: () => undefined }}>
        <Text>body</Text>
      </Screen>,
    );
    expect(getByTestId('push-bar')).toBeTruthy();
    expect(getByTestId('large-title')).toBeTruthy();
  });
});

describe('TabBar', () => {
  it('iOS: four tabs plus a Search button', async () => {
    const onChange = jest.fn();
    const onSearch = jest.fn();
    const { getByTestId } = await renderKit(
      <TabBar active="home" onChange={onChange} onSearch={onSearch} />,
    );
    expect(getByTestId('tab-home').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(getByTestId('tab-discover'));
    expect(onChange).toHaveBeenCalledWith('discover');
    await fireEvent.press(getByTestId('tab-search'));
    expect(onSearch).toHaveBeenCalled();
  });

  it('Android: no Search button (search lives in the top bar)', async () => {
    const { queryByTestId, getByTestId } = await renderKit(
      <TabBar active="library" onChange={() => undefined} />,
      'android',
    );
    expect(queryByTestId('tab-search')).toBeNull();
    expect(getByTestId('tab-library').props.accessibilityState).toMatchObject({ selected: true });
  });
});

describe('ActivityButton', () => {
  it.each([
    [{ failed: 2, active: 1 }, 'Activity, 2 failed', '2'],
    [{ failed: 0, active: 3 }, 'Activity, 3 downloading', '3'],
  ])('shows state %j', async (state, label, count) => {
    const { getByTestId, getByText } = await renderKit(
      <ActivityButton state={state} onPress={() => undefined} />,
    );
    expect(getByTestId('activity-button').props.accessibilityLabel).toBe(label);
    expect(getByText(count)).toBeTruthy();
  });

  it('idle has no count badge', async () => {
    const { queryByTestId } = await renderKit(
      <ActivityButton state={{ failed: 0, active: 0 }} onPress={() => undefined} />,
    );
    expect(queryByTestId('activity-button-count')).toBeNull();
    expect(activityLabel({ failed: 0, active: 0 })).toBe('Activity, nothing in progress');
  });
});

describe('SearchBarButton', () => {
  it('opens search', async () => {
    const onOpen = jest.fn();
    const { getByTestId, getByText } = await renderKit(
      <SearchBarButton onOpen={onOpen} />,
      'android',
    );
    expect(getByText('Search your library')).toBeTruthy();
    await fireEvent.press(getByTestId('search-bar'));
    expect(onOpen).toHaveBeenCalled();
  });
});
