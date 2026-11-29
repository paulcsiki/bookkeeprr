/**
 * Design tokens for bookkeeprr — JS mirror of tokens.css.
 *
 * Web consumers: use the CSS file (`import '@bookkeeprr/tokens/tokens.css'`)
 * and reference the values as CSS custom properties (`var(--color-primary)`).
 * React Native consumers: use this JS object (RN has no CSS variables).
 *
 * When you change a value, change it in BOTH files. Drift is caught by
 * code review — the set is small enough that we don't need codegen.
 */
export const colors = {
  // neutrals
  background: 'hsl(240 10% 4%)',
  foreground: 'hsl(0 0% 95%)',
  card: 'hsl(240 10% 6%)',
  cardForeground: 'hsl(0 0% 95%)',
  popover: 'hsl(240 10% 6%)',
  popoverForeground: 'hsl(0 0% 95%)',
  secondary: 'hsl(240 6% 12%)',
  secondaryForeground: 'hsl(0 0% 95%)',
  muted: 'hsl(240 6% 12%)',
  mutedForeground: 'hsl(240 5% 65%)',
  accent: 'hsl(240 6% 14%)',
  accentForeground: 'hsl(0 0% 95%)',
  destructive: 'hsl(0 70% 50%)',
  destructiveForeground: 'hsl(0 0% 100%)',
  border: 'hsl(240 5% 16%)',
  input: 'hsl(240 5% 18%)',

  // elevation scale - constant across accent themes (tokens.css
  // --color-sunken / --color-elevated / --color-elevated-2 / --color-hover).
  sunken: 'hsl(240 6% 5%)',
  elevated: 'hsl(240 8% 7%)',
  elevated2: 'hsl(240 8% 11%)',
  hover: 'hsl(240 6% 9%)',

  // primary — themable; default violet
  primary: 'hsl(263 70% 60%)',
  primaryForeground: 'hsl(0 0% 100%)',
  ring: 'hsl(263 70% 60%)',

  // content-type accents — fixed across themes
  manga: 'oklch(0.72 0.17 18)',
  novel: 'oklch(0.78 0.13 220)',
  comic: 'oklch(0.8 0.16 75)',
  ebook: 'oklch(0.74 0.14 160)',
  audio: 'oklch(0.72 0.16 305)',

  // status
  ok: 'oklch(0.74 0.14 152)',
  warn: 'oklch(0.8 0.15 78)',
  /** Dark ink for text on a solid `warn` fill. */
  warnForeground: 'oklch(0.25 0.06 78)',
  err: 'oklch(0.66 0.2 24)',
  info: 'oklch(0.74 0.12 235)',
  /** Dark ink for text on a solid status (`ok` / `info` / `err`) or content-type fill. */
  statusForeground: 'oklch(0.2 0.02 260)',

  // leaderboard medals - constant across themes and modes. CSS source:
  // apps/web/src/app/globals.css (--color-rank-gold / -silver / -bronze).
  rankGold: 'oklch(0.82 0.15 85)',
  rankSilver: 'oklch(0.78 0.02 250)',
  rankBronze: 'oklch(0.66 0.11 50)',
} as const;

/**
 * Light-mode neutral overrides - JS mirror of the `[data-mode='light']` block
 * in apps/web/src/app/globals.css. Only neutrals and the elevation scale flip;
 * the accent, content-type and status colours stay constant across modes.
 */
export const lightColors = {
  background: 'hsl(240 24% 97%)',
  foreground: 'hsl(240 10% 8%)',
  card: 'hsl(0 0% 100%)',
  popover: 'hsl(0 0% 100%)',
  popoverForeground: 'hsl(240 10% 8%)',
  muted: 'hsl(240 8% 92%)',
  mutedForeground: 'hsl(240 6% 32%)',
  secondary: 'hsl(240 6% 92%)',
  secondaryForeground: 'hsl(240 10% 12%)',
  accent: 'hsl(240 6% 90%)',
  accentForeground: 'hsl(240 10% 12%)',
  border: 'hsl(240 6% 86%)',
  input: 'hsl(240 6% 84%)',
  sunken: 'hsl(240 16% 95%)',
  elevated: 'hsl(240 20% 98%)',
  elevated2: 'hsl(240 10% 92%)',
  hover: 'hsl(240 10% 94%)',
} as const satisfies Partial<Record<keyof typeof colors, string>>;

export type ColorToken = keyof typeof colors;

/** Theme variants — name → primary/ring/primaryForeground overrides. */
export const themes = {
  violet: { primary: 'hsl(263 70% 60%)', ring: 'hsl(263 70% 60%)' },
  amber: {
    primary: 'hsl(38 82% 58%)',
    ring: 'hsl(38 82% 58%)',
    primaryForeground: 'hsl(38 30% 10%)',
  },
  rose: { primary: 'hsl(348 80% 62%)', ring: 'hsl(348 80% 62%)' },
  teal: { primary: 'hsl(174 70% 50%)', ring: 'hsl(174 70% 50%)' },
  sky: { primary: 'hsl(208 90% 62%)', ring: 'hsl(208 90% 62%)' },
  lime: {
    primary: 'hsl(96 62% 56%)',
    ring: 'hsl(96 62% 56%)',
    primaryForeground: 'hsl(96 30% 10%)',
  },
  mono: {
    primary: 'hsl(0 0% 90%)',
    ring: 'hsl(0 0% 90%)',
    primaryForeground: 'hsl(240 10% 6%)',
  },
} as const;

export type ThemeName = keyof typeof themes;

export const radius = '0.5rem';
