import {
  colors as pkgColors,
  lightColors as pkgLight,
  themes as pkgThemes,
} from '@bookkeeprr/tokens';
import { mixSolid, toRgbString, withAlpha } from './color';

export const ACCENT_THEMES = [
  'tsundoku',
  'foxed',
  'sakura',
  'endpaper',
  'cyanotype',
  'bookworm',
  'galley',
  'sumi',
] as const;
export type AccentTheme = (typeof ACCENT_THEMES)[number];

/** Display names of the eight accents (the web's picker labels). */
export const ACCENT_LABELS: Record<AccentTheme, string> = {
  tsundoku: 'Tsundoku',
  foxed: 'Kohaku',
  sakura: 'Sakura',
  endpaper: 'Asagi',
  cyanotype: 'Sora',
  bookworm: 'Moegi',
  galley: 'Shiro',
  sumi: 'Sumi',
};

export const COLOR_SCHEMES = ['light', 'dark'] as const;
export type ColorScheme = (typeof COLOR_SCHEMES)[number];

export interface Tokens {
  primary: string;
  primaryFg: string;
  bg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  // Elevation scale (web --color-sunken / -elevated / -elevated-2 / -hover).
  // `sunken` = recessed fields and segmented tracks; `elevated` = chips, icon
  // buttons, action lists; `elevated2` = progress tracks, skeletons, sheet
  // handles, the Android nav indicator base; `hover` = pressed state.
  sunken: string;
  elevated: string;
  elevated2: string;
  hover: string;
  // Form input border (web --color-input).
  input: string;
  manga: string;
  comic: string;
  novel: string;
  ebook: string;
  audio: string;
  ok: string;
  // Foreground for text/icons sitting ON the solid `ok` (green) background.
  // Constant across themes — paired to `ok`, NOT to the accent. Using
  // `primaryFg` here is theme-fragile: accents with a dark primaryFg (amber,
  // lime, mono, sumi) rendered dark-on-green. Matches web's `bg-ok text-white`.
  okFg: string;
  // Foreground for text/icons sitting ON the solid `err` (red) background
  // (error pills, destructive swipe actions). Constant across themes, mapped
  // from web's destructive-foreground (white).
  errOn: string;
  warn: string;
  err: string;
  info: string;
  // Dark ink for text/icons ON a solid status (ok / info / err) or content-type
  // fill (web --color-status-foreground; the mock's --on-type). Constant.
  statusFg: string;
  // Dark ink for text/icons ON a solid `warn` fill (web --color-warn-foreground).
  // NOT the same as `warnFg`, which is the amber text colour of an inline alert.
  warnOn: string;
  // Leaderboard medals (web --color-rank-*). Constant.
  rankGold: string;
  rankSilver: string;
  rankBronze: string;
  // iOS "glass" chrome (Mobile.css `.glass`): the tint laid over a real
  // backdrop blur (kit `Glass`, @react-native-community/blur) on the tab bar,
  // round bar buttons, the docked search field and scope switch.
  // `glass` = card 58%, `glassBorder` = foreground 12% hairline.
  glass: string;
  glassBorder: string;
  // Floating iOS partial sheets: card 86% over the blur.
  glassSheet: string;
  // Compact title bar / scrolled push bar on iOS: background 85% over the blur.
  glassBar: string;
  // Tab-bar selection lens (Mobile.css `.glass-lens`).
  glassLens: string;
  // Selected item inside a glass surface (Mobile.css `.glass-on`).
  glassOn: string;
  // Full-screen search backdrop on iOS: background 92% over the blur.
  glassBackdrop: string;
  // Switch thumb: white in every theme and scheme (iOS / M3 switch).
  switchThumb: string;
  // Inline-alert surface tokens. The base err/warn/info tokens above are
  // oklch() which RN doesn't render reliably for boxed alpha-blended
  // surfaces on iOS, so alert components consume these RGB fallbacks.
  errFg: string;
  errBg: string;
  errLine: string;
  warnFg: string;
  warnBg: string;
  warnLine: string;
  infoFg: string;
  infoBg: string;
  infoLine: string;
  // Fixed surfaces that stay dark in every theme/scheme: cover backdrops are
  // always dark art, and "on-dark" controls sit over covers/images.
  coverBase: string;
  coverTitle: string;
  coverTitleShadow: string;
  onDarkSurface: string;
  onDarkBorder: string;
  // Scrim overlay used by BottomSheet and modal backdrops.
  scrim: string;
  // Background for a disabled accent swatch in the Appearance ThemeSwitcher.
  swatchDisabledBg: string;
  // Track background for the download progress bar overlaid on a cover image.
  // Matches the design's 'hsl(240 5% 22% / 0.6)' dark semi-transparent track.
  coverProgressTrack: string;
  // Pairing QR backing and modules. Fixed across themes and schemes (web's
  // --color-qr-surface): a QR only scans reliably as dark modules on a light
  // backing, so this is a scanner requirement, not a themable choice.
  qrSurface: string;
  qrModule: string;
}

// Constants — same across every theme, sourced from @bookkeeprr/tokens.
// Resolved to rgb() because these tokens are oklch() in the package and RN on
// iOS won't render oklch color strings passed directly to a color prop (it
// renders them as the default/black). withAlpha() also consumes the resolved
// rgb for translucent tints.
const CONTENT_TYPES = {
  manga: toRgbString(pkgColors.manga),
  novel: toRgbString(pkgColors.novel),
  comic: toRgbString(pkgColors.comic),
  ebook: toRgbString(pkgColors.ebook),
  audio: toRgbString(pkgColors.audio),
} as const;

const STATUS = {
  ok: toRgbString(pkgColors.ok),
  // White text on the green `ok` badge, matching web's `bg-ok text-white`.
  okFg: 'hsl(0 0% 100%)',
  warn: toRgbString(pkgColors.warn),
  err: toRgbString(pkgColors.err),
  info: toRgbString(pkgColors.info),
  statusFg: toRgbString(pkgColors.statusForeground),
  warnOn: toRgbString(pkgColors.warnForeground),
  rankGold: toRgbString(pkgColors.rankGold),
  rankSilver: toRgbString(pkgColors.rankSilver),
  rankBronze: toRgbString(pkgColors.rankBronze),
  // RGB fallbacks (matching the design system bundle's
  // "tones backed by direct values to dodge oklch(from ...) at small sizes"
  // pattern). Used by InlineAlert and any other boxed/banner status surface.
  errFg: 'rgb(248, 113, 113)',
  errBg: 'rgba(220, 38, 38, 0.10)',
  errLine: 'rgba(220, 38, 38, 0.40)',
  warnFg: 'rgb(251, 191, 36)',
  warnBg: 'rgba(217, 119, 6, 0.10)',
  warnLine: 'rgba(217, 119, 6, 0.45)',
  infoFg: 'rgb(96, 165, 250)',
  infoBg: 'rgba(56, 132, 224, 0.10)',
  infoLine: 'rgba(56, 132, 224, 0.40)',
} as const;

// Constant dark surfaces (covers + on-dark controls), theme/scheme-independent.
const FIXED_DARK = {
  coverBase: 'hsl(240 10% 6%)',
  coverTitle: 'hsl(0 0% 92%)',
  coverTitleShadow: 'rgba(7, 7, 13, 0.7)',
  onDarkSurface: 'rgba(255, 255, 255, 0.06)',
  onDarkBorder: 'rgba(255, 255, 255, 0.08)',
} as const;

// Tokens that are constant across every theme and scheme.
const CONSTANT = {
  scrim: 'rgba(0,0,0,0.65)',
  swatchDisabledBg: 'rgba(128,128,128,0.18)',
  coverProgressTrack: 'rgba(28,28,36,0.6)',
  qrSurface: 'hsl(0 0% 100%)',
  qrModule: 'hsl(0 0% 0%)',
  // White on the solid `err` fill, matching web's destructive-foreground.
  errOn: 'hsl(0 0% 100%)',
  switchThumb: 'hsl(0 0% 100%)',
} as const;

// Mobile supports light + dark schemes. Dark neutrals come from
// @bookkeeprr/tokens `colors`; light ones from `lightColors` (the JS mirror of
// web's [data-mode='light'] block), so both apps flip identically.
type NeutralSource = Record<
  | 'background'
  | 'card'
  | 'muted'
  | 'border'
  | 'foreground'
  | 'mutedForeground'
  | 'sunken'
  | 'elevated'
  | 'elevated2'
  | 'hover'
  | 'input',
  string
>;

function neutrals(src: NeutralSource, scheme: ColorScheme) {
  const white = 'hsl(0 0% 100%)';
  return {
    bg: src.background,
    surface: src.card,
    surfaceMuted: src.muted,
    border: src.border,
    text: src.foreground,
    textMuted: src.mutedForeground,
    sunken: src.sunken,
    elevated: src.elevated,
    elevated2: src.elevated2,
    hover: src.hover,
    input: src.input,
    glass: withAlpha(src.card, 0.58),
    glassBorder: withAlpha(src.foreground, 0.12),
    glassSheet: withAlpha(src.card, 0.86),
    glassBar: withAlpha(src.background, 0.85),
    glassLens:
      scheme === 'dark' ? withAlpha(src.background, 0.72) : mixSolid(src.background, white, 0.8),
    glassOn: withAlpha(src.foreground, 0.11),
    glassBackdrop: withAlpha(src.background, 0.92),
  };
}

// The approved mobile designs (Mobile.css, light block) step the light
// elevation scale slightly differently from the web globals that
// `lightColors` mirrors; mobile follows its own design here.
const MOBILE_LIGHT = {
  ...pkgLight,
  sunken: 'hsl(240 14% 95%)',
  elevated: 'hsl(240 20% 98.5%)',
  elevated2: 'hsl(240 10% 93%)',
  hover: 'hsl(240 12% 95%)',
};

const DARK_NEUTRALS = neutrals(pkgColors, 'dark');
const LIGHT_NEUTRALS = neutrals(MOBILE_LIGHT, 'light');

// Map mobile accent-theme names → @bookkeeprr/tokens theme objects.
// Names differ (mobile uses book-themed names; package uses colour names):
//   tsundoku  ↔  violet   hsl(263 70% 60%)
//   foxed     ↔  amber    hsl(38 82% 58%)  NOTE: was hsl(28 85% 58%) locally
//   sakura    ↔  rose     hsl(348 80% 62%)
//   endpaper  ↔  teal     hsl(174 70% 50%)
//   cyanotype ↔  sky      hsl(208 90% 62%)
//   bookworm  ↔  lime     hsl(96 62% 56%)
//   galley    ↔  mono     hsl(0 0% 90%)
const ACCENT_VALUES: Record<
  AccentTheme,
  { primary: string; primaryFgDark: string; primaryFgLight: string }
> = {
  tsundoku: {
    primary: pkgThemes.violet.primary,
    primaryFgDark: 'hsl(0 0% 100%)',
    primaryFgLight: 'hsl(0 0% 100%)',
  },
  foxed: {
    primary: pkgThemes.amber.primary,
    primaryFgDark: pkgThemes.amber.primaryForeground,
    primaryFgLight: pkgThemes.amber.primaryForeground,
  },
  sakura: {
    primary: pkgThemes.rose.primary,
    primaryFgDark: 'hsl(0 0% 100%)',
    primaryFgLight: 'hsl(0 0% 100%)',
  },
  endpaper: {
    primary: pkgThemes.teal.primary,
    primaryFgDark: 'hsl(0 0% 100%)',
    primaryFgLight: 'hsl(0 0% 100%)',
  },
  cyanotype: {
    primary: pkgThemes.sky.primary,
    primaryFgDark: 'hsl(0 0% 100%)',
    primaryFgLight: 'hsl(0 0% 100%)',
  },
  bookworm: {
    primary: pkgThemes.lime.primary,
    primaryFgDark: pkgThemes.lime.primaryForeground,
    primaryFgLight: pkgThemes.lime.primaryForeground,
  },
  galley: {
    primary: pkgThemes.mono.primary,
    primaryFgDark: pkgThemes.mono.primaryForeground,
    primaryFgLight: pkgThemes.mono.primaryForeground,
  },
  // Sumi (ink, near-black) is a light-mode-only accent. The dark entry uses a
  // near-white primary so types stay valid; the Appearance ThemeSwitcher
  // disables it when scheme === 'dark'.
  sumi: {
    primary: '#1f1f25',
    primaryFgDark: pkgThemes.mono.primary, // near-white fallback for dark
    primaryFgLight: '#ffffff',
  },
};

function buildTokens(theme: AccentTheme, scheme: ColorScheme): Tokens {
  const accent = ACCENT_VALUES[theme];
  const neutrals = scheme === 'dark' ? DARK_NEUTRALS : LIGHT_NEUTRALS;
  return {
    primary: accent.primary,
    primaryFg: scheme === 'dark' ? accent.primaryFgDark : accent.primaryFgLight,
    ...neutrals,
    ...CONTENT_TYPES,
    ...STATUS,
    ...FIXED_DARK,
    ...CONSTANT,
  };
}

export const tokens: Record<AccentTheme, Record<ColorScheme, Tokens>> = Object.fromEntries(
  ACCENT_THEMES.map((t) => [t, { light: buildTokens(t, 'light'), dark: buildTokens(t, 'dark') }]),
) as Record<AccentTheme, Record<ColorScheme, Tokens>>;
