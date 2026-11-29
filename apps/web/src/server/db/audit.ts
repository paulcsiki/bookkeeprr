import { and, desc, eq, gte, lt, lte, not, or, sql, type SQL, type AnyColumn } from 'drizzle-orm';
import { getDb } from './client';
import { auditEvents, type AuditEventRow } from './schema';
import { withWriteLock } from './write-lock';

export type { AuditEventRow };

export type InsertAuditEventInput = {
  timestamp?: Date;
  actorKind: 'user' | 'system' | 'anonymous';
  actorUserId: number | null;
  actorUsername: string | null;
  action: string;
  targetKind: string | null;
  targetId: string | null;
  metadata: Record<string, unknown> | null;
  peerIp: string | null;
  clientIp: string | null;
  userAgent: string | null;
};

export async function insertAuditEvent(input: InsertAuditEventInput): Promise<AuditEventRow> {
  return withWriteLock(async () => {
    const [row] = await getDb()
      .insert(auditEvents)
      .values({
        ...(input.timestamp !== undefined ? { timestamp: input.timestamp } : {}),
        actorKind: input.actorKind,
        actorUserId: input.actorUserId,
        actorUsername: input.actorUsername,
        action: input.action,
        targetKind: input.targetKind,
        targetId: input.targetId,
        metadataJson: input.metadata === null ? null : JSON.stringify(input.metadata),
        peerIp: input.peerIp,
        clientIp: input.clientIp,
        userAgent: input.userAgent,
      })
      .returning();
    if (!row) throw new Error('insertAuditEvent: insert returned no row');
    return row;
  });
}

export type AuditEventFilter = {
  actorUserId?: number | null;
  action?: string;
  /** One prefix, or several (an event matches any of them). */
  actionPrefix?: string | string[];
  /** The action contains any of these substrings. */
  actionContains?: string[];
  /** The action contains none of these substrings. */
  actionNotContains?: string[];
  /** Free text matched against action, actor, target, metadata and IPs. */
  q?: string;
  from?: Date;
  to?: Date;
};

/** `col LIKE pattern` with `%`, `_` and `\` in the user's text matched literally. */
function likeLiteral(col: AnyColumn, before: string, text: string, after: string): SQL {
  const escaped = text.replace(/[\\%_]/g, (c) => `\\${c}`);
  return sql`${col} LIKE ${before + escaped + after} ESCAPE '\\'`;
}

export async function queryAuditEvents(
  filter: AuditEventFilter,
  opts: {
    limit: number;
    offset: number;
    /**
     * Keyset cursor: only rows strictly older than this one in the
     * (timestamp desc, id desc) order. `total` ignores it (it counts the
     * whole filtered set), so paging stays stable when new events arrive.
     */
    before?: { timestamp: Date; id: number };
  },
): Promise<{ rows: AuditEventRow[]; total: number }> {
  const conditions = [];
  if (filter.actorUserId !== undefined && filter.actorUserId !== null) {
    conditions.push(eq(auditEvents.actorUserId, filter.actorUserId));
  }
  if (filter.action !== undefined) {
    conditions.push(eq(auditEvents.action, filter.action));
  }
  const prefixes = (
    Array.isArray(filter.actionPrefix) ? filter.actionPrefix : [filter.actionPrefix]
  ).filter((p): p is string => p !== undefined && p !== '');
  if (prefixes.length > 0) {
    conditions.push(or(...prefixes.map((p) => likeLiteral(auditEvents.action, '', p, '%')))!);
  }
  const contains = (filter.actionContains ?? []).filter((p) => p !== '');
  if (contains.length > 0) {
    conditions.push(or(...contains.map((p) => likeLiteral(auditEvents.action, '%', p, '%')))!);
  }
  for (const p of (filter.actionNotContains ?? []).filter((p) => p !== '')) {
    conditions.push(not(likeLiteral(auditEvents.action, '%', p, '%')));
  }
  const q = filter.q?.trim() ?? '';
  if (q !== '') {
    conditions.push(
      or(
        ...[
          auditEvents.action,
          auditEvents.actorUsername,
          auditEvents.targetKind,
          auditEvents.targetId,
          auditEvents.metadataJson,
          auditEvents.clientIp,
          auditEvents.peerIp,
        ].map((col) => likeLiteral(col, '%', q, '%')),
      )!,
    );
  }
  if (filter.from !== undefined) {
    conditions.push(gte(auditEvents.timestamp, filter.from));
  }
  if (filter.to !== undefined) {
    conditions.push(lte(auditEvents.timestamp, filter.to));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const before = opts.before;
  const pageWhere =
    before === undefined
      ? whereClause
      : and(
          whereClause,
          or(
            lt(auditEvents.timestamp, before.timestamp),
            and(eq(auditEvents.timestamp, before.timestamp), lt(auditEvents.id, before.id)),
          ),
        );
  const rows = await getDb()
    .select()
    .from(auditEvents)
    .where(pageWhere)
    .orderBy(desc(auditEvents.timestamp), desc(auditEvents.id))
    .limit(opts.limit)
    .offset(opts.offset);

  const [countRow] = await getDb()
    .select({ count: sql<number>`count(*)` })
    .from(auditEvents)
    .where(whereClause);

  return { rows, total: Number(countRow?.count ?? 0) };
}

export async function pruneAuditEvents(olderThan: Date): Promise<number> {
  return withWriteLock(async () => {
    const [before] = await getDb()
      .select({ count: sql<number>`count(*)` })
      .from(auditEvents)
      .where(lt(auditEvents.timestamp, olderThan));
    const count = Number(before?.count ?? 0);
    await getDb().delete(auditEvents).where(lt(auditEvents.timestamp, olderThan));
    return count;
  });
}
