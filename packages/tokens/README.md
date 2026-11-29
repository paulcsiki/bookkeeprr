# @bookkeeprr/tokens

Design tokens for bookkeeprr — colors, theme variants, radius, font-family hooks.

## Web (Next.js, Vite, anything CSS-aware)

```ts
// In your global stylesheet entry
import '@bookkeeprr/tokens/tokens.css';
import '@bookkeeprr/tokens/themes.css';
```

Reference values as CSS custom properties: `var(--color-primary)`, `var(--color-manga)`, etc. Tailwind v4 picks them up via the embedded `@theme` block.

## React Native

```ts
import { colors, themes, type ThemeName } from '@bookkeeprr/tokens';

const styles = StyleSheet.create({
  pill: { backgroundColor: colors.primary },
});
```

The JS mirror is hand-maintained in lockstep with the CSS. See `src/tokens.ts`.

## Conventions

- **Content-type accents** (`--color-manga` … `--color-audio`) are FIXED across themes.
- **Primary/ring** change per theme variant (`.theme-violet` … `.theme-mono`).
- **Light-accent themes** (amber, lime, mono) flip `--color-primary-foreground` to dark ink.

## Reader fonts (OpenDyslexic, Geist)

`@bookkeeprr/tokens/reader-fonts` exports `readerFontStack(key)` and `readerFontFaceCss(key)` (keys `book`, `serif`, `sans`, `mono`, `dys` / `dyslexic`; `book` has an empty stack and no face) plus `dyslexicFontFaceCss()` (the `@font-face` rules with the font as `data:` URLs, license included as a comment) and `DYSLEXIC_FONT_STACK`. It is the one approved exception to the three-font rule: it is only injected into book text in the EPUB / MOBI / AZW3 readers on web and mobile, as the Dyslexic text option, never used for app UI.

Sans and Mono are Geist and Geist Mono (latin subsets of the variable fonts from Google Fonts, SIL OFL 1.1, in `fonts/geist/` with `OFL.txt`); they are the app's own UI faces, embedded only because a book document cannot see the app's font variables. The Dyslexic font files and their license live in `fonts/opendyslexic/` (SIL Open Font License 1.1, `OFL.txt`). `src/reader-fonts.generated.ts` embeds them; regenerate with `node packages/tokens/scripts/build-reader-fonts.mjs` after changing the files.

Source: the two WOFF2 files are the unmodified upstream builds from `compiled/` in the OpenDyslexic repository (github.com/antijingoist/opendyslexic, last changed upstream in commit `77bda89f`, 2025-04-10). They are byte-identical to upstream, so the Reserved Font Name "OpenDyslexic" applies as shipped. SHA-256:

- `OpenDyslexic-Regular.woff2`: `0441bc21071e42db57c217f93fbc48d3b55a2987c02814c94dc93621c42e8695`
- `OpenDyslexic-Bold.woff2`: `b534a0b84ef3cca941ebdb506ce3f4e0010aa4ef881271bac8b6959dbf694fbf`

Never convert, subset or edit these files locally: a modified version may not use the name OpenDyslexic. To update, copy the new upstream WOFF2 files as-is and record the new commit and checksums here.
