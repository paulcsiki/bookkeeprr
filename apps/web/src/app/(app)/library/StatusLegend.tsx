const ITEMS = [
  { label: 'Releasing', color: 'var(--color-ok)' },
  { label: 'Hiatus', color: 'var(--color-warn)' },
  { label: 'Cancelled', color: 'var(--color-err)' },
] as const;

/** Grid-view key for the publication-status dot on each card. */
export function StatusLegend(): React.JSX.Element {
  return (
    <div
      className="text-muted-foreground flex items-center gap-3 font-mono text-[10.5px]"
      aria-label="Status legend"
    >
      {ITEMS.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span
            data-testid="legend-dot"
            className="inline-block rounded-full"
            style={{ width: 6, height: 6, background: i.color }}
          />
          {i.label}
        </span>
      ))}
    </div>
  );
}
