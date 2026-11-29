import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { failureKind, type FailureKind } from '@bookkeeprr/logic';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { Cover } from '@/components/Cover';
import { ContentTypePill } from '@/components/Pill';
import { StatusDot } from '@/components/StatusDot';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import {
  downloadStatusKind,
  downloadTitle,
  downloadCoverUrl,
  downloadCoverHue,
} from './activityMeta';
import type { Download } from '@/api/schemas';

const KIND_LABEL: Record<FailureKind, string> = {
  stalled: 'STALLED',
  health_rejected: 'HEALTH CHECK',
  missing: 'MISSING',
  client_failed: 'CLIENT ERROR',
  other: 'OTHER',
};

/** Reason chip label: the server's classified kind, else classify the raw error. */
export function failureLabel(d: Download): string {
  const k = d.errorKind;
  if (k && k in KIND_LABEL) return KIND_LABEL[k as FailureKind];
  return KIND_LABEL[failureKind(d.error)];
}

/**
 * Screen-reader label for an activity row: title, status, and for failed rows
 * the reason, e.g. "Berserk, failed, STALLED".
 */
export function downloadA11yLabel(d: Download): string {
  const parts = [
    downloadTitle(d),
    d.status === 'superseded' ? 'superseded, replaced by a better release' : d.status,
  ];
  if (d.status === 'failed') parts.push(failureLabel(d));
  return parts.join(', ');
}

interface Props {
  download: Download;
  /** Controlled expanded state, for callers that also toggle it (row a11y action). */
  expanded?: boolean;
  onToggleExpanded?: () => void;
  /**
   * Row testID; defaults to `history-row-<id>`. Pass null when an accessible
   * wrapper (SwipeToDelete) carries it instead, since iOS collapses an
   * accessible element's children out of the UI-test tree.
   */
  testID?: string | null;
}

function ageFrom(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m}M AGO`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}H AGO`;
  return `${Math.round(h / 24)}D AGO`;
}

export function HistoryRow({
  download: d,
  expanded: expandedProp,
  onToggleExpanded,
  testID,
}: Props) {
  const t = useTokens();
  const [expandedState, setExpandedState] = useState(false);
  const expanded = expandedProp ?? expandedState;
  const toggleExpanded = onToggleExpanded ?? (() => setExpandedState((v) => !v));
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const coverUri = resolveAssetUri(serverUrl, downloadCoverUrl(d));
  const coverHue = downloadCoverHue(d, t);
  const failed = d.status === 'failed';
  const imported = d.status === 'imported';
  const superseded = d.status === 'superseded';
  const noteColor = imported ? t.ok : t.textMuted;
  const title = downloadTitle(d);
  const releaseTitle = d.release?.title;
  const contentType = d.series?.contentType;
  const note = imported
    ? 'IMPORTED'
    : superseded
      ? 'SUPERSEDED · REPLACED BY A BETTER RELEASE'
      : d.status.toUpperCase();
  const when = imported && d.importedAt ? ageFrom(d.importedAt) : ageFrom(d.addedAt);
  return (
    <View
      testID={testID === null ? undefined : (testID ?? `history-row-${d.id}`)}
      style={{
        flexDirection: 'row',
        gap: 12,
        paddingHorizontal: 18,
        paddingVertical: 12,
        alignItems: 'center',
        borderBottomWidth: 1,
        borderBottomColor: t.border,
      }}
    >
      <View style={{ width: 32 }}>
        <Cover uri={coverUri} hue={coverHue} size="sm" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <StatusDot kind={downloadStatusKind(d.status)} />
          <Text numberOfLines={1} style={[text.label, { color: t.text, flex: 1 }]}>
            {title}
          </Text>
          {contentType ? <ContentTypePill type={contentType} size="xs" /> : null}
        </View>
        {releaseTitle && releaseTitle !== title ? (
          <Text numberOfLines={1} style={[text.monoSm, { color: t.textMuted }]}>
            {releaseTitle}
          </Text>
        ) : null}
        {failed ? (
          <View style={{ gap: 4, alignItems: 'flex-start' }}>
            <Pressable
              testID={`history-reason-${d.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${failureLabel(d)}, show full error`}
              accessibilityState={{ expanded }}
              accessibilityHint="Shows the full error"
              onPress={toggleExpanded}
              style={{
                alignSelf: 'flex-start',
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: t.surfaceMuted,
                borderWidth: 1,
                borderColor: t.border,
              }}
            >
              <Text style={[text.monoSm, { color: t.err }]}>{failureLabel(d)}</Text>
            </Pressable>
            {expanded ? (
              <Text testID={`history-error-${d.id}`} style={[text.monoSm, { color: t.err }]}>
                {d.error ?? 'FAILED'}
              </Text>
            ) : null}
          </View>
        ) : (
          <Text style={[text.monoSm, { color: noteColor }]}>{note}</Text>
        )}
      </View>
      <Text style={[text.monoSm, { color: t.textMuted }]}>{when}</Text>
    </View>
  );
}
