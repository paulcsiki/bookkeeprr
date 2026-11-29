import { fireEvent } from '@testing-library/react-native';
import { Settings as SettingsIcon, Clock, Shield } from 'lucide-react-native';
import {
  Badge,
  Banner,
  Card,
  CardHeader,
  Chip,
  DotLabel,
  EmptyState,
  InfoChip,
  ListGroup,
  ListRow,
  OfflineBanner,
  ProgressBar,
  Section,
  SeeAll,
  TypePill,
} from '@/components/kit';
import { renderKit, styleOf, T } from './helpers';

describe('TypePill', () => {
  it('is a solid type fill with the dark status ink and the full label', async () => {
    const { getByTestId, getByText } = await renderKit(<TypePill type="novel" />);
    expect(getByText('Light novel')).toBeTruthy();
    expect(styleOf(getByTestId('type-pill-novel')).backgroundColor).toBe(T.novel);
    expect(styleOf(getByText('Light novel')).color).toBe(T.statusFg);
  });

  it('xs uses the short label', async () => {
    const { getByText } = await renderKit(<TypePill type="audio" size="xs" />);
    expect(getByText('Audio')).toBeTruthy();
  });
});

describe('Badge', () => {
  it.each([
    ['ok', 'ok', 'statusFg'],
    ['err', 'err', 'statusFg'],
    ['warn', 'warn', 'warnOn'],
    ['primary', 'primary', 'primaryFg'],
  ] as const)('%s tone is a solid fill with its paired ink', async (tone, bg, fg) => {
    const { getByTestId, getByText } = await renderKit(
      <Badge tone={tone} testID="b">
        3 / 12
      </Badge>,
    );
    expect(styleOf(getByTestId('b')).backgroundColor).toBe(T[bg]);
    expect(styleOf(getByText('3 / 12')).color).toBe(T[fg]);
  });

  it('DotLabel renders its label', async () => {
    const { getByText } = await renderKit(<DotLabel tone="ok">Ongoing</DotLabel>);
    expect(getByText('Ongoing')).toBeTruthy();
  });
});

describe('ProgressBar', () => {
  it('clamps and reports its value', async () => {
    const { getByTestId } = await renderKit(<ProgressBar pct={140} />);
    const bar = getByTestId('progress-bar');
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 100 });
    expect(styleOf(getByTestId('progress-bar-fill')).width).toBe('100%');
    expect(styleOf(bar).backgroundColor).toBe(T.elevated2);
  });

  it('treats NaN as 0', async () => {
    const { getByTestId } = await renderKit(<ProgressBar pct={Number.NaN} />);
    expect(styleOf(getByTestId('progress-bar-fill')).width).toBe('0%');
  });
});

describe('Card family', () => {
  it('Card renders a settings-style title + desc, danger tone borders red', async () => {
    const { getByText, getByTestId } = await renderKit(
      <Card title="Delete account" desc="This cannot be undone." tone="danger" testID="c">
        <SeeAll onPress={() => undefined} />
      </Card>,
    );
    expect(getByText('Delete account')).toBeTruthy();
    expect(getByText('This cannot be undone.')).toBeTruthy();
    expect(styleOf(getByTestId('c')).borderColor).toBe(T.err);
  });

  it('CardHeader shows the sub, SeeAll fires', async () => {
    const onPress = jest.fn();
    const { getByText, getByTestId } = await renderKit(
      <CardHeader
        icon={Clock}
        title="Continue reading"
        sub="7"
        action={<SeeAll onPress={onPress} testID="see-all" />}
      />,
    );
    expect(getByText(/Continue reading/)).toBeTruthy();
    expect(getByText(' · 7')).toBeTruthy();
    await fireEvent.press(getByTestId('see-all'));
    expect(onPress).toHaveBeenCalled();
  });

  it('Section renders an eyebrow title', async () => {
    const { getByText } = await renderKit(
      <Section title="Volumes">
        <></>
      </Section>,
    );
    expect(getByText('Volumes')).toBeTruthy();
  });
});

describe('ListGroup / ListRow', () => {
  it('renders title, foot, label, sub, value and badge', async () => {
    const { getByText } = await renderKit(
      <ListGroup title="Account" foot="Signed in with a password.">
        <ListRow
          icon={Shield}
          tint="primary"
          label="Two-factor"
          sub="Off"
          value="Set up"
          badge={{ label: 'NEW', tone: 'primary' }}
          last
        />
      </ListGroup>,
    );
    for (const s of ['Account', 'Signed in with a password.', 'Two-factor', 'Off', 'Set up', 'NEW'])
      expect(getByText(s)).toBeTruthy();
  });

  it('fires onPress; disabledReason blocks it and replaces sub', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await renderKit(
      <ListRow icon={SettingsIcon} label="Naming" onPress={onPress} testID="row" />,
    );
    await fireEvent.press(getByTestId('row'));
    expect(onPress).toHaveBeenCalledTimes(1);

    const blocked = jest.fn();
    const r = await renderKit(
      <ListRow
        label="Backups"
        sub="Daily"
        onPress={blocked}
        disabledReason="Admins only"
        testID="row2"
      />,
    );
    expect(r.getByText('Admins only')).toBeTruthy();
    await fireEvent.press(r.getByTestId('row2'));
    expect(blocked).not.toHaveBeenCalled();
  });

  it('danger paints the label red', async () => {
    const { getByText } = await renderKit(
      <ListRow label="Sign out everywhere" danger onPress={() => undefined} />,
    );
    expect(styleOf(getByText('Sign out everywhere')).color).toBe(T.err);
  });
});

describe('Banner', () => {
  it('OfflineBanner uses the solid warn fill and fires its action', async () => {
    const onDownloads = jest.fn();
    const { getByTestId, getByText } = await renderKit(<OfflineBanner onDownloads={onDownloads} />);
    expect(styleOf(getByTestId('offline-banner')).backgroundColor).toBe(T.warn);
    expect(getByText(/saved on this iPhone/)).toBeTruthy();
    await fireEvent.press(getByTestId('offline-banner-action'));
    expect(onDownloads).toHaveBeenCalled();
  });

  it('err tone is an alert', async () => {
    const { getByTestId } = await renderKit(
      <Banner tone="err" title="Can't reach that server.">
        Check the address.
      </Banner>,
    );
    expect(getByTestId('banner').props.accessibilityRole).toBe('alert');
  });
});

describe('Chip / InfoChip', () => {
  it('active chip is a solid primary fill; inactive is elevated', async () => {
    const { getByTestId } = await renderKit(
      <>
        <Chip active testID="on" count={4}>
          All
        </Chip>
        <Chip testID="off">Manga</Chip>
      </>,
    );
    expect(styleOf(getByTestId('on')).backgroundColor).toBe(T.primary);
    expect(styleOf(getByTestId('off')).backgroundColor).toBe(T.elevated);
  });

  it('active typed chip uses the solid type colour', async () => {
    const { getByTestId } = await renderKit(
      <Chip active kind="comic" testID="c">
        Comic
      </Chip>,
    );
    expect(styleOf(getByTestId('c')).backgroundColor).toBe(T.comic);
  });

  it('InfoChip is pressable when given onPress', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await renderKit(
      <InfoChip icon={Clock} onPress={onPress} testID="ic">
        3h this week
      </InfoChip>,
    );
    await fireEvent.press(getByTestId('ic'));
    expect(onPress).toHaveBeenCalled();
  });
});

describe('EmptyState', () => {
  it('inline layout has a dashed frame; screen layout has none', async () => {
    const { getByTestId } = await renderKit(
      <>
        <EmptyState icon={Clock} title="Nothing in progress" testID="inline" />
        <EmptyState icon={Clock} title="Not in your library" layout="screen" testID="screen" />
      </>,
    );
    expect(styleOf(getByTestId('inline')).borderStyle).toBe('dashed');
    expect(styleOf(getByTestId('screen')).borderStyle).toBeUndefined();
  });
});
