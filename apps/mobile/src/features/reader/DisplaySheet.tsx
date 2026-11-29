import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { BookOpen, Columns2, Minus, Moon, Plus, Sun, type LucideIcon } from 'lucide-react-native';
import {
  Chip,
  Segmented,
  Sheet,
  SheetHeader,
  TabletPopover,
  TabletSheet,
  Toggle,
  useKitPlatform,
} from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { READER_THEME_KEYS, readerSwatch, type ReaderThemeKey } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';
import { ReaderSlider } from './ReaderSlider';
import { READER_TEXT_FONTS, READER_TEXT_FONT_LABELS, type ReaderTextFont } from './lib/reader-font';

export const THEME_LABELS: Record<ReaderThemeKey, string> = {
  paper: 'Paper',
  sepia: 'Sepia',
  dark: 'Dark',
  oled: 'OLED',
};

export type TextFlow = 'pages' | 'scroll';
export type ComicsLayout = 'paged' | 'scroll';
export type PagesPerScreen = 'auto' | 'single' | 'double';
/** Page fit: the whole page (height), or fill the width and scroll. */
export type ReaderFit = 'height' | 'width';

/**
 * The face each font chip's label is set in. Sans and Mono preview
 * themselves (Geist and Geist Mono are the app's own faces); Book, Serif and
 * Dyslexic use the UI sans, because app UI uses only the three app fonts (the
 * system serif and OpenDyslexic are for book text only).
 */
const FONT_CHIP_FACE: Record<ReaderTextFont, string> = {
  book: fonts.sans.medium,
  serif: fonts.sans.medium,
  sans: fonts.sans.medium,
  mono: fonts.mono.medium,
  dyslexic: fonts.sans.medium,
};

/** Text options: size in px (the mock's "pt"), line height, page flow. */
export interface DisplayTextOptions {
  fontPx: number;
  setFontPx: (v: number) => void;
  minPx: number;
  maxPx: number;
  lineHeight: number;
  setLineHeight: (v: number) => void;
  flow: TextFlow;
  setFlow: (v: TextFlow) => void;
  /** Book (the book's own fonts), Serif, Sans, Mono or Dyslexic. */
  font?: ReaderTextFont | undefined;
  setFont?: ((v: ReaderTextFont) => void) | undefined;
  /** Tablet only: "Two columns in landscape" (shown while the flow is Pages). */
  twoColumns?: { on: boolean; setOn: (v: boolean) => void } | undefined;
}

/** Comics options: paged vs webtoon scroll, and the paged reading direction. */
export interface DisplayPagesOptions {
  layout: ComicsLayout;
  setLayout: (v: ComicsLayout) => void;
  direction: 'ltr' | 'rtl';
  setDirection: (v: 'ltr' | 'rtl') => void;
  /** Tablet only: Auto / Single / Spread pages per screen. */
  perScreen?: { value: PagesPerScreen; setValue: (v: PagesPerScreen) => void } | undefined;
  /** Paged layout: fit the page height, or fill the width and scroll. */
  fit?: ReaderFit | undefined;
  setFit?: ((v: ReaderFit) => void) | undefined;
  /** Two-page spreads start with the cover on its own (default on). */
  coverAlone?: boolean | undefined;
  setCoverAlone?: ((v: boolean) => void) | undefined;
}

/** PDF page options: fit the whole page, or fill the width and scroll. */
export interface DisplayFitOptions {
  fit: ReaderFit;
  setFit: (v: ReaderFit) => void;
}

/** A label + toggle row in the sheet's card style. */
function ToggleRow({
  Icon,
  label,
  sub,
  on,
  onChange,
  testID,
}: {
  Icon: LucideIcon;
  label: string;
  sub?: string | undefined;
  on: boolean;
  onChange: (v: boolean) => void;
  testID: string;
}) {
  const t = useTokens();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.elevated,
        padding: 12,
        paddingLeft: 16,
      }}
    >
      <Icon size={16} color={t.textMuted} />
      <View style={{ flex: 1 }}>
        <Text style={[text.body, { fontSize: 14.5, color: t.text }]}>{label}</Text>
        {sub ? <Text style={[text.rowSub, { color: t.textMuted }]}>{sub}</Text> : null}
      </View>
      <Toggle testID={testID} accessibilityLabel={label} on={on} onChange={onChange} />
    </View>
  );
}

function Group({
  label,
  right,
  children,
}: {
  label: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  const t = useTokens();
  return (
    <View style={{ marginTop: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, minHeight: 31 }}>
        <Text style={[text.eyebrow, { flex: 1, color: t.textMuted }]}>{label}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

/** The mock's reader stepper: label left, round minus / value / plus. */
function RowStepper({
  label,
  value,
  onMinus,
  onPlus,
  minusLabel,
  plusLabel,
  testID,
}: {
  label: ReactNode;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusLabel: string;
  plusLabel: string;
  testID: string;
}) {
  const t = useTokens();
  const round = {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.surface,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.elevated,
        padding: 8,
        paddingLeft: 16,
      }}
    >
      <View style={{ flex: 1 }}>{label}</View>
      <Pressable
        testID={`${testID}-dec`}
        accessibilityRole="button"
        accessibilityLabel={minusLabel}
        onPress={onMinus}
        style={round}
      >
        <Minus size={16} color={t.text} />
      </Pressable>
      <Text
        testID={`${testID}-value`}
        style={{
          width: 56,
          textAlign: 'center',
          fontFamily: fonts.mono.medium,
          fontSize: 14,
          color: t.text,
        }}
      >
        {value}
      </Text>
      <Pressable
        testID={`${testID}-inc`}
        accessibilityRole="button"
        accessibilityLabel={plusLabel}
        onPress={onPlus}
        style={round}
      >
        <Plus size={16} color={t.text} />
      </Pressable>
    </View>
  );
}

function LightSlider({
  Left,
  Right,
  value,
  onChange,
  label,
  testID,
}: {
  Left: LucideIcon;
  Right: LucideIcon;
  value: number;
  onChange: (v: number) => void;
  label: string;
  testID: string;
}) {
  const t = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Left size={16} color={t.textMuted} />
      <View style={{ flex: 1 }}>
        <ReaderSlider
          testID={testID}
          value={value}
          onChange={onChange}
          accessibilityLabel={label}
        />
      </View>
      <Right size={20} color={t.textMuted} />
    </View>
  );
}

export interface DisplaySheetProps {
  open: boolean;
  onClose: () => void;
  textOptions?: DisplayTextOptions | undefined;
  pagesOptions?: DisplayPagesOptions | undefined;
  /** PDF: the Page group with Fit. */
  fitOptions?: DisplayFitOptions | undefined;
}

/**
 * Display settings (mock "display" sheet): Theme (four page swatches, Match
 * system), Text (size, line spacing, page flow) for books or Pages (paged vs
 * webtoon scroll, direction) for comics, and Light (brightness, warmth).
 * Font (EPUB / MOBI / AZW3) is Book (the book's own fonts), Serif, Sans, Mono
 * or Dyslexic, the same list as the web reader. Comics add Fit and "Show the
 * cover on its own"; PDFs get Fit alone.
 */
export function DisplaySheet({
  open,
  onClose,
  textOptions,
  pagesOptions,
  fitOptions,
}: DisplaySheetProps) {
  const t = useTokens();
  const {
    auto,
    effectiveKey: effective,
    brightness,
    warmth,
    setThemeKey,
    setAuto,
    setBrightness,
    setWarmth,
  } = useReaderTheme();

  const { isTablet, class: layoutClass } = useLayout();
  const android = useKitPlatform() === 'android';
  const { height } = useWindowDimensions();

  const groups = (
    <>
      <Group
        label="Theme"
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[text.bodySm, { color: t.textMuted }]}>Match system</Text>
            <Toggle
              testID="reader-theme-auto"
              accessibilityLabel="Match system"
              on={auto}
              onChange={setAuto}
            />
          </View>
        }
      >
        <View style={{ flexDirection: 'row', gap: 8, opacity: auto ? 0.4 : 1 }}>
          {READER_THEME_KEYS.map((key) => {
            const sw = readerSwatch(key);
            const active = effective === key;
            return (
              <Pressable
                key={key}
                testID={`reader-theme-${key}`}
                accessibilityRole="button"
                accessibilityLabel={THEME_LABELS[key]}
                accessibilityState={{ selected: active, disabled: auto }}
                disabled={auto}
                onPress={() => setThemeKey(key)}
                style={{ flex: 1, alignItems: 'center', gap: 6 }}
              >
                <View
                  style={{
                    alignSelf: 'stretch',
                    height: 56,
                    borderRadius: 12,
                    borderWidth: 2,
                    borderColor: active ? t.primary : t.border,
                    backgroundColor: sw.page,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontFamily: fonts.display.medium, fontSize: 18, color: sw.ink }}>
                    Aa
                  </Text>
                </View>
                <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.text }}>
                  {THEME_LABELS[key]}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Group>

      {textOptions ? (
        <Group label="Text">
          <View style={{ gap: 8 }}>
            <RowStepper
              testID="reader-font-size"
              label={
                <Text style={{ color: t.text }}>
                  <Text style={{ fontFamily: fonts.sans.regular, fontSize: 14 }}>A </Text>
                  <Text style={{ fontFamily: fonts.sans.regular, fontSize: 20 }}>A</Text>
                </Text>
              }
              value={`${textOptions.fontPx}pt`}
              minusLabel="Smaller text"
              plusLabel="Larger text"
              onMinus={() =>
                textOptions.setFontPx(Math.max(textOptions.minPx, textOptions.fontPx - 1))
              }
              onPlus={() =>
                textOptions.setFontPx(Math.min(textOptions.maxPx, textOptions.fontPx + 1))
              }
            />
            <RowStepper
              testID="reader-line-height"
              label={<Text style={[text.body, { color: t.text }]}>Line spacing</Text>}
              value={textOptions.lineHeight.toFixed(2)}
              minusLabel="Tighter lines"
              plusLabel="Looser lines"
              onMinus={() =>
                textOptions.setLineHeight(
                  Math.max(1.3, +(textOptions.lineHeight - 0.05).toFixed(2)),
                )
              }
              onPlus={() =>
                textOptions.setLineHeight(
                  Math.min(2.2, +(textOptions.lineHeight + 0.05).toFixed(2)),
                )
              }
            />
            {textOptions.setFont ? (
              <View testID="reader-font" style={{ marginTop: 4, gap: 8 }}>
                <Text style={[text.label, { color: t.textMuted }]}>Font</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {READER_TEXT_FONTS.map((key) => (
                    <Chip
                      key={key}
                      testID={`reader-font-${key}`}
                      accessibilityLabel={`Font ${READER_TEXT_FONT_LABELS[key]}`}
                      active={(textOptions.font ?? 'book') === key}
                      fontFamily={FONT_CHIP_FACE[key]}
                      onPress={() => textOptions.setFont?.(key)}
                    >
                      {READER_TEXT_FONT_LABELS[key]}
                    </Chip>
                  ))}
                </View>
              </View>
            ) : null}
            <View style={{ marginTop: 4 }}>
              <Segmented
                testID="reader-flow"
                label="Page flow"
                value={textOptions.flow}
                onChange={textOptions.setFlow}
                options={[
                  { value: 'pages', label: 'Pages' },
                  { value: 'scroll', label: 'Scroll' },
                ]}
              />
            </View>
            {textOptions.twoColumns && textOptions.flow === 'pages' ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: t.elevated,
                  padding: 12,
                  paddingLeft: 16,
                }}
              >
                <Columns2 size={16} color={t.textMuted} />
                <Text style={[text.body, { flex: 1, fontSize: 14.5, color: t.text }]}>
                  Two columns in landscape
                </Text>
                <Toggle
                  testID="reader-two-columns"
                  accessibilityLabel="Two columns in landscape"
                  on={textOptions.twoColumns.on}
                  onChange={textOptions.twoColumns.setOn}
                />
              </View>
            ) : null}
          </View>
        </Group>
      ) : null}

      {pagesOptions ? (
        <Group label="Pages">
          <View style={{ gap: 10 }}>
            <Segmented
              testID="reader-layout"
              label="Layout"
              value={pagesOptions.layout}
              onChange={pagesOptions.setLayout}
              options={[
                { value: 'paged', label: 'Paged' },
                { value: 'scroll', label: 'Scroll (webtoon)' },
              ]}
            />
            {pagesOptions.layout === 'paged' && pagesOptions.perScreen ? (
              <Segmented
                testID="reader-pages-per-screen"
                label="Pages per screen"
                value={pagesOptions.perScreen.value}
                onChange={pagesOptions.perScreen.setValue}
                options={[
                  { value: 'auto', label: 'Auto' },
                  { value: 'single', label: 'Single' },
                  { value: 'double', label: 'Spread' },
                ]}
              />
            ) : null}
            {pagesOptions.layout === 'paged' && pagesOptions.setFit ? (
              <Segmented
                testID="reader-fit"
                label="Fit"
                value={pagesOptions.fit ?? 'height'}
                onChange={pagesOptions.setFit}
                options={[
                  { value: 'height', label: 'Fit height' },
                  { value: 'width', label: 'Fit width' },
                ]}
              />
            ) : null}
            {pagesOptions.layout === 'paged' ? (
              <Segmented
                testID="reader-direction"
                label="Reading direction"
                value={pagesOptions.direction}
                onChange={pagesOptions.setDirection}
                options={[
                  { value: 'rtl', label: 'Right to left' },
                  { value: 'ltr', label: 'Left to right' },
                ]}
              />
            ) : null}
            {pagesOptions.layout === 'paged' &&
            pagesOptions.setCoverAlone &&
            pagesOptions.perScreen?.value !== 'single' ? (
              <ToggleRow
                testID="reader-cover-alone"
                Icon={BookOpen}
                label="Show the cover on its own"
                sub={isTablet ? undefined : 'Used for two-page spreads in landscape'}
                on={pagesOptions.coverAlone ?? true}
                onChange={pagesOptions.setCoverAlone}
              />
            ) : null}
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}>
              {layoutClass === 'foldable-unfolded'
                ? 'Auto shows two-page spreads on the inner screen and single pages on the cover screen.'
                : isTablet
                  ? 'Auto shows two-page spreads in landscape and single pages in portrait.'
                  : 'Two-page spreads turn on when you rotate to landscape.'}
            </Text>
          </View>
        </Group>
      ) : null}

      {fitOptions ? (
        <Group label="Page">
          <Segmented
            testID="reader-fit"
            label="Fit"
            value={fitOptions.fit}
            onChange={fitOptions.setFit}
            options={[
              { value: 'height', label: 'Fit page' },
              { value: 'width', label: 'Fit width' },
            ]}
          />
        </Group>
      ) : null}

      <Group label="Light">
        <View
          style={{
            gap: 4,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
            paddingHorizontal: 16,
            paddingVertical: 8,
          }}
        >
          <LightSlider
            testID="reader-brightness"
            Left={Moon}
            Right={Sun}
            value={brightness}
            onChange={setBrightness}
            label="Brightness"
          />
          <LightSlider
            testID="reader-warmth"
            Left={Sun}
            Right={Sun}
            value={warmth}
            onChange={setWarmth}
            label="Warmth"
          />
        </View>
      </Group>
    </>
  );
  const scrolled = (
    <ScrollView
      style={isTablet ? { maxHeight: height - 160 } : { flexGrow: 0, flexShrink: 1 }}
      contentContainerStyle={{ paddingHorizontal: isTablet ? 0 : 20, paddingBottom: 24 }}
    >
      {groups}
    </ScrollView>
  );

  // Tablets: an iPad popover under the top-trailing corner, an Android M3 side
  // sheet; phones: the tall bottom sheet.
  if (isTablet) {
    return android ? (
      <TabletSheet
        testID="reader-settings-sheet"
        open={open}
        onClose={onClose}
        label="Display settings"
        title="Display"
      >
        {groups}
      </TabletSheet>
    ) : (
      <TabletPopover
        testID="reader-settings-sheet"
        open={open}
        onClose={onClose}
        label="Display settings"
        width={380}
      >
        {scrolled}
      </TabletPopover>
    );
  }
  return (
    <Sheet
      selfScrolling
      testID="reader-settings-sheet"
      open={open}
      onClose={onClose}
      label="Display settings"
      tall
    >
      <SheetHeader title="Display" onClose={onClose} />
      {scrolled}
    </Sheet>
  );
}
