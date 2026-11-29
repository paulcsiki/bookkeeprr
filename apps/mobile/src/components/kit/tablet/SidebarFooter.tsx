import { Pressable, Text, View } from 'react-native';
import { CircleCheck, CircleArrowUp, FileCode2 } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { formatSpeed } from '@/features/activity/activityMeta';
import type { ShellDownloadStatus } from '@/features/shell/downloadStatus';
import { ProgressBar } from '../ProgressBar';

/**
 * Sidebar / rail footer (tkit `SideFooter`), exactly the web sidebar footer and
 * nothing else (no server or online line):
 *  - the download-client status card: N downloading + speed + the first title
 *    and its progress; idle (client connected, queue empty); unreachable; or no
 *    client (links to the download client settings).
 *  - the version card: up-to-date check (or an update dot), version, commit and
 *    the API reference button.
 * testIDs: `sidebar-downloads`, `sidebar-version`, `sidebar-api-reference`.
 */
export function SidebarFooter({
  status,
  version,
  commit,
  updateAvailable,
  onOpenActivity,
  onOpenClients,
  onOpenApiReference,
}: {
  status: ShellDownloadStatus;
  version: string;
  commit: string;
  updateAvailable: boolean;
  onOpenActivity: () => void;
  onOpenClients: () => void;
  onOpenApiReference: () => void;
}) {
  const t = useTokens();
  const card = {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.surface,
  };
  const dot = (color: string) => (
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
  );
  const name = { fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text };
  const mono = { fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted };

  let body;
  if (status.state === 'active') {
    const pct = status.progress == null ? null : Math.round(status.progress * 100);
    body = (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {dot(t.ok)}
          <Text style={[name, { flex: 1 }]}>{`${status.count} downloading`}</Text>
          {status.speed > 0 ? <Text style={mono}>{formatSpeed(status.speed)}</Text> : null}
        </View>
        {status.title ? (
          <Text
            numberOfLines={1}
            style={{
              marginTop: 10,
              fontFamily: fonts.sans.regular,
              fontSize: 12.5,
              color: t.textMuted,
            }}
          >
            {status.title}
          </Text>
        ) : null}
        {pct != null ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
            <ProgressBar
              pct={pct}
              height={6}
              style={{ flex: 1 }}
              testID="sidebar-downloads-progress"
            />
            <Text style={[mono, { fontSize: 11 }]}>{`${pct}%`}</Text>
          </View>
        ) : null}
      </>
    );
  } else if (status.state === 'idle') {
    body = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {dot(t.ok)}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={name}
          >{`${status.clientName ?? 'Download client'} connected`}</Text>
          <Text style={mono}>Idle · queue empty</Text>
        </View>
      </View>
    );
  } else {
    body = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {dot(t.warn)}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={name}>
            {status.state === 'down' ? 'Download client unreachable' : 'No download client'}
          </Text>
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.primary }}>
            {status.state === 'down' ? 'Check the connection' : 'Connect a client'}
          </Text>
        </View>
      </View>
    );
  }

  const VersionIcon = updateAvailable ? CircleArrowUp : CircleCheck;
  return (
    <View testID="sidebar-footer" style={{ gap: 10 }}>
      <Pressable
        testID="sidebar-downloads"
        accessibilityRole="button"
        accessibilityLabel={
          status.state === 'active'
            ? `${status.count} downloading, open Activity`
            : status.state === 'none' || status.state === 'down'
              ? 'Open download client settings'
              : 'Open Activity'
        }
        onPress={
          status.state === 'none' || status.state === 'down' ? onOpenClients : onOpenActivity
        }
        style={({ pressed }) => [
          card,
          { padding: 14, backgroundColor: pressed ? t.hover : t.surface },
        ]}
      >
        {body}
      </Pressable>
      <View
        testID="sidebar-version"
        accessibilityLabel={updateAvailable ? 'Update available' : 'Up to date'}
        style={[
          card,
          {
            height: 48,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            paddingLeft: 14,
            paddingRight: 6,
          },
        ]}
      >
        <VersionIcon size={16} color={updateAvailable ? t.primary : t.ok} />
        <Text style={name}>{`v${version}`}</Text>
        <Text numberOfLines={1} style={[mono, { flex: 1 }]}>
          {commit}
        </Text>
        <Pressable
          testID="sidebar-api-reference"
          accessibilityRole="button"
          accessibilityLabel="API reference"
          onPress={onOpenApiReference}
          style={({ pressed }) => ({
            width: 36,
            height: 36,
            borderRadius: 8,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? t.hover : undefined,
          })}
        >
          <FileCode2 size={16} color={t.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}
