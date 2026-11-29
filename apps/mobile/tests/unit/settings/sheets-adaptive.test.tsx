import { fireEvent } from '@testing-library/react-native';
import { ConfirmSheet } from '@/features/settings/server/ConfirmSheet';
import { RevealSheet } from '@/features/settings/personal/RevealSheet';
import { renderKit } from '../components/kit/helpers';

let mockClass: 'phone' | 'tablet' = 'phone';
jest.mock('@/responsive/useLayout', () => {
  const actual = jest.requireActual('@/responsive/useLayout');
  return {
    ...actual,
    useLayout: () => ({
      ...actual.resolveLayout(1180, 820),
      class: mockClass,
      isTablet: mockClass === 'tablet',
    }),
  };
});

const confirm = (onConfirm = jest.fn()) => (
  <ConfirmSheet
    open
    testID="cs"
    title="Turn it off?"
    sub="Nothing uses it afterwards."
    action="Turn off"
    onClose={jest.fn()}
    onConfirm={onConfirm}
  />
);

describe('settings sheets', () => {
  it('phone: the bottom sheet with a drag handle', async () => {
    mockClass = 'phone';
    const { getByTestId, getByText } = await renderKit(confirm());
    expect(getByTestId('cs-handle')).toBeTruthy();
    expect(getByText('Turn it off?')).toBeTruthy();
  });

  it('iPad: a centred form sheet (no drag handle), same content and action', async () => {
    mockClass = 'tablet';
    const onConfirm = jest.fn();
    const { getByTestId, queryByTestId, getByText } = await renderKit(confirm(onConfirm));
    expect(getByTestId('cs-panel')).toBeTruthy();
    expect(queryByTestId('cs-handle')).toBeNull();
    expect(getByText('Turn it off?')).toBeTruthy();
    await fireEvent.press(getByTestId('cs-confirm'));
    expect(onConfirm).toHaveBeenCalled();
  });

  it('Android tablet: a side sheet with the same action', async () => {
    mockClass = 'tablet';
    const { getByTestId, queryByTestId } = await renderKit(confirm(), 'android');
    expect(getByTestId('cs-panel')).toBeTruthy();
    expect(queryByTestId('cs-handle')).toBeNull();
    expect(getByTestId('cs-confirm')).toBeTruthy();
  });

  it('reveal-once sheets adapt too', async () => {
    mockClass = 'tablet';
    const { getByTestId, queryByTestId } = await renderKit(
      <RevealSheet
        open
        testID="rv"
        title="Your new key"
        sub="Shown once."
        value="bk_live_123"
        copyLabel="Copy key"
        onClose={jest.fn()}
      />,
    );
    expect(getByTestId('rv-panel')).toBeTruthy();
    expect(queryByTestId('rv-handle')).toBeNull();
  });
});
