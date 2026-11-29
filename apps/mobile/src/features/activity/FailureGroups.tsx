import { useState, type ReactNode } from 'react';
import { View, Text, Pressable } from 'react-native';
import type { FailureKind } from '@bookkeeprr/logic';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import type { Download } from '@/api/schemas';
import { FAILURE_ORDER, kindOf } from './failureKinds';

const COPY: Record<FailureKind, { label: string; text: string; rule: 'warn' | 'err' }> = {
  stalled: {
    label: 'Stalled',
    text: 'Transfer stayed at zero for the stall window. A re-search usually finds a healthier release.',
    rule: 'warn',
  },
  health_rejected: {
    label: 'Health check rejected',
    text: 'Downloaded, but failed validation after download (empty or corrupt file).',
    rule: 'err',
  },
  missing: {
    label: 'Missing from client',
    text: 'The download disappeared from the download client.',
    rule: 'warn',
  },
  client_failed: {
    label: 'Client error',
    text: 'The download client reported a failure.',
    rule: 'err',
  },
  other: {
    label: 'Other',
    text: 'Failed for another reason. Open the row for details.',
    rule: 'warn',
  },
};

interface GroupProps {
  kind: FailureKind;
  rows: Download[];
  /** Retry one kind's rows; omitted for members (no Retry all button). */
  onRetryKind?: ((kind: FailureKind, rows: Download[]) => void) | undefined;
  retryPending?: boolean | undefined;
  renderRow: (d: Download) => ReactNode;
}

function Group({ kind, rows, onRetryKind, retryPending, renderRow }: GroupProps) {
  const t = useTokens();
  const [open, setOpen] = useState(true);
  const c = COPY[kind];
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <View
      style={{
        marginHorizontal: 14,
        marginBottom: 12,
        borderRadius: 8,
        borderLeftWidth: 2,
        borderLeftColor: c.rule === 'err' ? t.err : t.warn,
        backgroundColor: t.surface,
        overflow: 'hidden',
      }}
    >
      <View style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable
            testID={`failure-group-toggle-${kind}`}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            accessibilityLabel={open ? `Collapse ${c.label}` : `Expand ${c.label}`}
            hitSlop={8}
            onPress={() => setOpen((o) => !o)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
          >
            <Chevron size={16} color={t.textMuted} strokeWidth={2} />
            <Text testID="failure-group-label" style={[text.monoSm, { color: t.text }]}>
              {c.label}
            </Text>
            <Text testID="failure-group-count" style={[text.monoSm, { color: t.textMuted }]}>
              {rows.length}
            </Text>
          </Pressable>
          {onRetryKind ? (
            <Pressable
              testID={`failure-group-retry-${kind}`}
              accessibilityRole="button"
              accessibilityLabel={`Retry all ${c.label}`}
              accessibilityState={{ disabled: !!retryPending }}
              disabled={retryPending}
              onPress={() => onRetryKind(kind, rows)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surfaceMuted,
                opacity: retryPending ? 0.5 : 1,
              }}
            >
              <RefreshCw size={13} color={t.text} strokeWidth={2} />
              <Text style={[text.monoSm, { color: t.text }]}>Retry all</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={[text.bodySm, { color: t.textMuted }]}>{c.text}</Text>
      </View>
      {open ? <View>{rows.map((r) => renderRow(r))}</View> : null}
    </View>
  );
}

export function FailureGroups({
  rows,
  onRetryKind,
  retryPending,
  renderRow,
}: Omit<GroupProps, 'kind' | 'rows'> & { rows: Download[] }) {
  return (
    <View style={{ paddingTop: 12 }}>
      {FAILURE_ORDER.map((kind) => {
        const inKind = rows.filter((r) => kindOf(r) === kind);
        if (inKind.length === 0) return null;
        return (
          <Group
            key={kind}
            kind={kind}
            rows={inKind}
            onRetryKind={onRetryKind}
            retryPending={retryPending}
            renderRow={renderRow}
          />
        );
      })}
    </View>
  );
}
