import { z } from 'zod';

export const WidgetId = z.enum([
  'continue',
  'personal',
  'goals',
  'leaderboard',
  'format',
  'feed',
  'releases',
  'server',
  'recent',
]);
export type WidgetId = z.infer<typeof WidgetId>;

/**
 * The prefs as the server stores them. `order` is open: a newer server can
 * send widget ids this build doesn't know, which must neither fail the parse
 * (Home would fall back to the default order) nor be dropped on save (the
 * server needs every id in `order`).
 */
export const DashboardPrefs = z.object({
  order: z.array(z.string()),
  enabled: z.record(z.string(), z.boolean()),
});
export type DashboardPrefs = z.infer<typeof DashboardPrefs>;

const KNOWN = new Set<string>(WidgetId.options);

/**
 * `next` (built from the widgets this build knows) with the server's unknown
 * widget ids put back at their old positions and their on/off kept.
 */
export function keepUnknownWidgets(
  next: DashboardPrefs,
  stored: DashboardPrefs | null | undefined,
): DashboardPrefs {
  if (!stored) return next;
  const order = next.order.filter((id) => KNOWN.has(id));
  const enabled: Record<string, boolean> = {};
  stored.order.forEach((id, i) => {
    if (KNOWN.has(id) || order.includes(id)) return;
    order.splice(Math.min(i, order.length), 0, id);
    enabled[id] = stored.enabled[id] !== false;
  });
  return { order, enabled: { ...enabled, ...next.enabled } };
}
