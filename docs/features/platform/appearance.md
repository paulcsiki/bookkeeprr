# Appearance (mode and accent theme)

## What it is

Each browser picks a mode (Light, Dark, Match system) and one of eight accent themes: Tsundoku, Kohaku, Sakura, Asagi, Sora, Moegi, Shiro (dark mode only) and Sumi (light mode only). A theme retints only the primary accent; neutrals, content-type colours and status colours never change.

## User flow (web)

- **Account > Appearance** (`/account/appearance`, `components/AppearanceSection.tsx`): mode cards with previews, an accent grid; accents that do not work in the current mode are disabled with a tooltip.
- The account menu's **Appearance** dialog (`packages/ui/src/AppearanceDialog.tsx`) offers the same choices.

## How it works

- Accent: `packages/ui/src/ThemeProvider.tsx` wraps `next-themes` with the eight keys (`violet`, `amber`, `rose`, `teal`, `sky`, `lime`, `mono`, `ink`) mapped to `theme-*` classes on `<html>`, stored in localStorage `bookkeeprr-theme`, default `violet`. The CSS lives in `packages/tokens/themes.css`.
- Mode: `packages/ui/src/mode.tsx` (`ModeProvider`, `useMode`) stores `bookkeeprr-mode` in localStorage and sets `data-mode` on `<html>`; light overrides for the neutral tokens are under `[data-mode='light']` in `apps/web/src/app/globals.css`. In "Match system" it follows `prefers-color-scheme` live.
- When the effective mode becomes one a mode-locked accent does not support, the accent falls back to Tsundoku: on picking a mode, and also when "Match system" follows the OS from dark to light or back (`packages/ui/src/AccentModeLock.tsx`, rendered once in the root layout inside both providers; it waits until the stored mode has been read).

## Data

Browser localStorage only (`bookkeeprr-theme`, `bookkeeprr-mode`); nothing is stored per account on the server. The mobile app has its own Light, Dark or System pick and accent, stored on the device. On iOS and Android the pick is also handed to the system (`Appearance.setColorScheme`), so native chrome (the iPhone tab bar's glass, the Android system navigation bar, alerts, pickers and the keyboard) follows it and not only the phone's setting; the navigation theme (`navigation/navTheme.ts`) is built from the same scheme. The launch screen follows the phone's light or dark setting on iOS, since the pick is not known that early.

## Content-type differences

Content-type accents (`--color-manga`, `--color-comic`, `--color-novel`, `--color-ebook`, `--color-audio`) are fixed and unaffected by the theme.

## Edge cases and invariants

- Only these eight accents exist; never add another theme-aware accent.
- Shiro must not be active in light mode, Sumi not in dark mode.

## Related

- [account.md](account.md), [settings-hub-and-shell.md](settings-hub-and-shell.md)
- [docs/use.md - Appearance: mode and themes](../../use.md#appearance-mode-and-themes)
