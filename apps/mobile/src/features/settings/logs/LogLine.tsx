import { Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import type { Tokens } from '@/theme/tokens';
import { fonts } from '@/theme/typography';

/** Canonical level labels, in descending severity. */
export const LOG_LEVELS = ['FATL', 'ERR', 'WARN', 'INFO', 'DBG', 'TRCE'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** The four level toggles: fatal counts as ERR, trace as DBG. */
export const LEVEL_BUCKETS = ['ERR', 'WARN', 'INFO', 'DBG'] as const;
export type LevelBucket = (typeof LEVEL_BUCKETS)[number];

export function bucketOf(level: LogLevel): LevelBucket {
  if (level === 'FATL') return 'ERR';
  if (level === 'TRCE') return 'DBG';
  return level;
}

/** Map a pino numeric level to its short badge label. */
function levelLabel(level: number): LogLevel {
  if (level >= 60) return 'FATL';
  if (level >= 50) return 'ERR';
  if (level >= 40) return 'WARN';
  if (level >= 30) return 'INFO';
  if (level >= 20) return 'DBG';
  return 'TRCE';
}

interface ParsedLine {
  time?: number;
  level?: number;
  component?: string;
  msg?: string;
}

function parse(line: string): ParsedLine | null {
  try {
    const raw: unknown = JSON.parse(line);
    if (raw && typeof raw === 'object') {
      const o = raw as Record<string, unknown>;
      return {
        ...(typeof o.time === 'number' ? { time: o.time } : {}),
        ...(typeof o.level === 'number' ? { level: o.level } : {}),
        ...(typeof o.component === 'string' ? { component: o.component } : {}),
        ...(typeof o.msg === 'string' ? { msg: o.msg } : {}),
      };
    }
  } catch {
    /* not JSON: shown as it is */
  }
  return null;
}

/**
 * Parse a raw pino JSON line and return its level label, or null if the line
 * isn't parseable / carries no numeric level. Used for client-side filtering.
 */
export function levelOf(line: string): LogLevel | null {
  const p = parse(line);
  return p?.level === undefined ? null : levelLabel(p.level);
}

function clock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** A line as plain text ("HH:MM:SS LEVL component message"), for filtering and sharing. */
export function logLineText(line: string): string {
  const p = parse(line);
  if (p === null || p.level === undefined) return line;
  return [
    p.time !== undefined ? clock(p.time) : null,
    levelLabel(p.level).padEnd(4, ' '),
    p.component ?? null,
    p.msg ?? null,
  ]
    .filter((x) => x !== null)
    .join(' ');
}

function levelColor(t: Tokens, level: LogLevel): string {
  switch (level) {
    case 'FATL':
    case 'ERR':
      return t.err;
    case 'WARN':
      return t.warn;
    case 'INFO':
      return t.text;
    case 'DBG':
    case 'TRCE':
      return t.textMuted;
  }
}

/**
 * One log line, mono, on one line unless `wrap` (design `Logs` row): time,
 * a coloured level, the component in the accent and the message. Error lines
 * sit on a faint band. Lines that are not JSON show verbatim and muted.
 */
export function LogLine({ line, wrap }: { line: string; wrap?: boolean | undefined }) {
  const t = useTokens();
  const p = parse(line);
  const lines = wrap ? undefined : 1;
  const base = { fontFamily: fonts.mono.regular, fontSize: 11, lineHeight: 18 } as const;

  if (p === null || p.level === undefined) {
    return (
      <View testID="log-line" style={{ paddingHorizontal: 12 }}>
        <Text numberOfLines={lines} style={[base, { color: t.textMuted }]}>
          {line}
        </Text>
      </View>
    );
  }

  const label = levelLabel(p.level);
  const isError = label === 'ERR' || label === 'FATL';
  return (
    <View
      testID="log-line"
      style={{ paddingHorizontal: 12, backgroundColor: isError ? t.hover : undefined }}
    >
      <Text numberOfLines={lines} style={[base, { color: t.text }]}>
        {p.time !== undefined ? (
          <Text style={{ color: t.textMuted }}>{`${clock(p.time)} `}</Text>
        ) : null}
        <Text style={{ fontFamily: fonts.mono.medium, color: levelColor(t, label) }}>
          {`${label.padEnd(4, ' ')} `}
        </Text>
        {p.component ? <Text style={{ color: t.primary }}>{`${p.component} `}</Text> : null}
        {p.msg ?? ''}
      </Text>
    </View>
  );
}
