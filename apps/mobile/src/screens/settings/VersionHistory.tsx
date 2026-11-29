import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { ChevronRight, Gauge } from 'lucide-react-native';
import { Badge, Eyebrow, ListGroup, ListRow, Screen } from '@/components/kit';
import { LogoMark } from '@/components/Logo';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { AppConfig } from '@/lib/appConfig';
import { loadChangelog, type VersionEntry } from '@/lib/changelog';
import { useMe, useServerVersion, useUpdatesSettings } from '@/api/hooks';
import { useIsOnline } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

const WEBSITE = 'https://www.bookkeeprr.com';

/** Settings > About: versions, what's new from the bundled changelog, links. */
export default function VersionHistory() {
  const t = useTokens();
  const navigation = useNavigation<Nav>();
  const { state } = useAuth();
  const online = useIsOnline();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const serverVersion = useServerVersion();
  const updates = useUpdatesSettings({ enabled: isAdmin && online });
  const { versions } = loadChangelog();
  const [open, setOpen] = useState<string | null>(versions[0]?.version ?? null);

  const host =
    state.status === 'authenticated'
      ? state.creds.serverUrl.replace(/^https?:\/\//, '').replace(/\/.*$/, '')
      : null;

  return (
    <Screen
      testID="screen-version-history"
      title="About"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
    >
      <View style={{ alignItems: 'center' }}>
        <LogoMark size={64} />
        <Text
          style={{
            marginTop: 12,
            fontFamily: fonts.display.semibold,
            fontSize: 22,
            color: t.text,
          }}
        >
          bookkeeprr
        </Text>
        <Text
          testID="about-app-version"
          style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
        >
          App {AppConfig.versionLabel}
        </Text>
      </View>

      <ListGroup title="This app and server">
        <ListRow label="App version" value={AppConfig.version} />
        <ListRow
          testID="about-server-version"
          label="Server version"
          value={serverVersion ?? 'Not connected'}
        />
        {host ? <ListRow label="Server" value={host} /> : null}
        {isAdmin ? (
          <ListRow
            testID="row-about-updates"
            icon={Gauge}
            label="Server updates"
            {...(updates.data?.updateAvailable
              ? { badge: { label: 'Update available', tone: 'primary' as const } }
              : {})}
            {...(online ? {} : { disabledReason: 'Needs connection' })}
            onPress={() => navigation.navigate('Updates')}
          />
        ) : null}
      </ListGroup>

      <ListGroup title="What's new" testID="about-whats-new">
        {versions.length === 0 ? (
          <ListRow label="No releases yet." />
        ) : (
          versions.map((v, i) => (
            <Release
              key={v.version}
              entry={v}
              current={i === 0}
              open={open === v.version}
              onToggle={() => setOpen(open === v.version ? null : v.version)}
            />
          ))
        )}
      </ListGroup>

      <ListGroup>
        <ListRow
          testID="row-about-website"
          label="Website and docs"
          onPress={() => void Linking.openURL(WEBSITE)}
        />
      </ListGroup>
    </Screen>
  );
}

function Release({
  entry,
  current,
  open,
  onToggle,
  last,
}: {
  entry: VersionEntry;
  current: boolean;
  open: boolean;
  onToggle: () => void;
  last?: boolean;
}) {
  const t = useTokens();
  return (
    <View
      testID={`version-block-${entry.version}`}
      style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: t.border }}
    >
      <Pressable
        testID={`older-${entry.version}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onToggle}
        style={{
          minHeight: 54,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingHorizontal: 14,
        }}
      >
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15.5, color: t.text }}>
            v{entry.version}
          </Text>
          {current ? <Badge tone="primary">Current</Badge> : null}
        </View>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
          {entry.date}
        </Text>
        <View style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}>
          <ChevronRight size={16} color={t.textMuted} />
        </View>
      </Pressable>
      {open ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 12 }}>
          <Text style={[text.body, { fontSize: 14, color: t.textMuted }]}>{entry.summary}</Text>
          {entry.sections.map((sec, i) => (
            <View key={`${sec.kind}-${i}`} style={{ gap: 6 }}>
              <Eyebrow>
                {sec.label} · {sec.items.length}
              </Eyebrow>
              {sec.items.map((item) => (
                <View key={item} style={{ flexDirection: 'row', gap: 8 }}>
                  <Text style={{ color: t.textMuted, fontSize: 14 }}>•</Text>
                  <Text
                    style={[text.body, { flex: 1, fontSize: 14, lineHeight: 21, color: t.text }]}
                  >
                    {item}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
