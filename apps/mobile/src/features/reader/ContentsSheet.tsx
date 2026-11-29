import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { BookmarkCheck, Check, Pause, Play, Trash2 } from 'lucide-react-native';
import { Segmented, Sheet, SheetHeader } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { ReaderSidePanel } from './ReaderSidePanel';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import type { ReaderBookmark } from '@/api/schemas';
import { bookmarkWhen } from './lib/bookmarks';

export type ContentsTab = 'chapters' | 'bookmarks';

/** One chapter / contents entry. */
export interface ContentsRow {
  label: string;
  /** Right-hand fact: `p. 31`, `12%`, `4:05` (mono). */
  detail?: string | undefined;
  /** Nesting depth (0 = top level), indents the row. */
  depth?: number | undefined;
  state: 'past' | 'current' | 'future';
}

export interface ContentsSheetProps {
  open: boolean;
  onClose: () => void;
  /** Sheet title: the book or volume. */
  title: string;
  /** "Contents" (text), "Chapters" (comics, audio) or "Pages" (comics without chapters). */
  chaptersLabel: string;
  /** Row style: numbered (text), plain (comics), or audio (play-state circles). */
  variant: 'text' | 'comics' | 'audio';
  rows: ContentsRow[];
  onJump: (index: number) => void;
  /** Rendered under the current row (comics: that chapter's page thumbnails). */
  currentExtra?: ReactNode;
  /** Replaces the row list (comics without chapters: the page grid). */
  chaptersBody?: ReactNode;
  /** Above the tabs (audio: book progress). */
  header?: ReactNode;
  /** Audio: whether playback is running (current-row glyph). */
  playing?: boolean | undefined;
  /** Scroll the current row into view on open. */
  followCurrent?: boolean | undefined;
  bookmarks: ReaderBookmark[];
  onJumpBookmark: (b: ReaderBookmark) => void;
  onDeleteBookmark: (b: ReaderBookmark) => void;
  initialTab?: ContentsTab | undefined;
}

/**
 * Contents and bookmarks (mock "contents" sheet): a tall kit Sheet with the
 * book title, a Chapters / Bookmarks switch, the chapter list (current entry
 * in primary, finished ones dimmed for text) and the saved bookmarks (jump,
 * delete). Highlights are not offered: there is no highlight model yet.
 */
export function ContentsSheet({
  open,
  onClose,
  title,
  chaptersLabel,
  variant,
  rows,
  onJump,
  currentExtra,
  chaptersBody,
  header,
  playing,
  followCurrent = true,
  bookmarks,
  onJumpBookmark,
  onDeleteBookmark,
  initialTab = 'chapters',
}: ContentsSheetProps) {
  const t = useTokens();
  const { isTablet } = useLayout();
  const [tab, setTab] = useState<ContentsTab>(initialTab);
  const scrollRef = useRef<ScrollView>(null);
  const currentY = useRef<number | null>(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const scrollToCurrent = () => {
    if (!followCurrent || currentY.current === null) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, currentY.current - 120), animated: false });
  };

  const chapterRow = (r: ContentsRow, i: number) => {
    const current = r.state === 'current';
    const past = r.state === 'past';
    let lead: ReactNode = null;
    if (variant === 'text') {
      lead = (
        <Text
          style={{ width: 26, fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
        >
          {String(i + 1).padStart(2, '0')}
        </Text>
      );
    } else if (variant === 'audio') {
      lead = (
        <View
          style={{
            width: 32,
            height: 32,
            borderRadius: 16,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: current ? t.primary : past ? t.elevated2 : undefined,
          }}
        >
          {current ? (
            playing ? (
              <Pause size={14} color={t.primaryFg} fill={t.primaryFg} />
            ) : (
              <Play size={14} color={t.primaryFg} fill={t.primaryFg} />
            )
          ) : past ? (
            <Check size={14} color={t.primary} strokeWidth={3} />
          ) : (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
              {i + 1}
            </Text>
          )}
        </View>
      );
    }
    return (
      <View
        key={i}
        onLayout={
          current
            ? (e) => {
                currentY.current = e.nativeEvent.layout.y;
                scrollToCurrent();
              }
            : undefined
        }
        style={{ borderBottomWidth: 1, borderBottomColor: t.border }}
      >
        <Pressable
          testID={`reader-toc-item-${i}`}
          accessibilityRole="button"
          accessibilityState={{ selected: current }}
          onPress={() => onJump(i)}
          style={({ pressed }) => ({
            minHeight: variant === 'audio' ? 56 : 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingLeft: (r.depth ?? 0) * 16,
            backgroundColor: pressed ? t.hover : undefined,
            opacity: variant === 'text' && past ? 0.55 : 1,
          })}
        >
          {lead}
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: current ? fonts.sans.semibold : fonts.sans.regular,
              fontSize: 15,
              color: current ? t.primary : t.text,
            }}
          >
            {r.label}
          </Text>
          {r.detail ? (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
              {r.detail}
            </Text>
          ) : null}
        </Pressable>
        {current && currentExtra ? <View style={{ paddingBottom: 12 }}>{currentExtra}</View> : null}
      </View>
    );
  };

  const now = new Date();
  const content = (
    <>
      {header ? <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>{header}</View> : null}
      <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
        <Segmented
          testID="reader-contents-tabs"
          size="sm"
          label="Panel"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'chapters', label: chaptersLabel },
            { value: 'bookmarks', label: `Bookmarks ${bookmarks.length}` },
          ]}
        />
      </View>
      <ScrollView
        ref={scrollRef}
        style={isTablet ? { flex: 1 } : { flexGrow: 0, flexShrink: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16 }}
      >
        {tab === 'chapters' ? (
          (chaptersBody ??
          (rows.length > 0 ? (
            rows.map(chapterRow)
          ) : (
            <Text
              style={[text.body, { color: t.textMuted, paddingVertical: 24, textAlign: 'center' }]}
            >
              This book has no table of contents.
            </Text>
          )))
        ) : bookmarks.length === 0 ? (
          <View
            testID="reader-bookmarks-empty"
            style={{ paddingVertical: 24, alignItems: 'center' }}
          >
            <Text style={[text.body, { color: t.text }]}>No bookmarks yet</Text>
            <Text style={[text.bodySm, { color: t.textMuted, marginTop: 4, textAlign: 'center' }]}>
              Tap the bookmark button to save this place. Bookmarks sync to your other devices.
            </Text>
          </View>
        ) : (
          <View style={{ gap: 8 }}>
            {bookmarks.map((b) => (
              <View
                key={b.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 12,
                  borderRadius: 16,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: t.elevated,
                  padding: 14,
                }}
              >
                <BookmarkCheck size={16} color={t.primary} style={{ marginTop: 2 }} />
                <Pressable
                  testID={`reader-bookmark-${b.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Go to bookmark ${b.label}`}
                  onPress={() => onJumpBookmark(b)}
                  style={{ flex: 1, minWidth: 0 }}
                >
                  <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
                    {b.label}
                  </Text>
                  {b.excerpt ? (
                    <Text numberOfLines={1} style={[text.bodySm, { color: t.textMuted }]}>
                      {b.excerpt}
                    </Text>
                  ) : null}
                  {b.note ? (
                    <Text
                      style={[
                        text.bodySm,
                        {
                          marginTop: 8,
                          borderRadius: 8,
                          backgroundColor: t.surface,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          color: t.text,
                        },
                      ]}
                    >
                      {b.note}
                    </Text>
                  ) : null}
                  <Text
                    style={{
                      marginTop: 6,
                      fontFamily: fonts.mono.regular,
                      fontSize: 11,
                      color: t.textMuted,
                    }}
                  >
                    {[bookmarkWhen(b.createdAt, now), b.deviceName].filter(Boolean).join(' · ')}
                  </Text>
                </Pressable>
                <Pressable
                  testID={`reader-bookmark-delete-${b.id}`}
                  accessibilityRole="button"
                  accessibilityLabel="Delete bookmark"
                  onPress={() => onDeleteBookmark(b)}
                  style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Trash2 size={16} color={t.textMuted} />
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </>
  );
  // Tablets: a leading side panel over the page; phones: the tall bottom sheet.
  if (isTablet) {
    return (
      <ReaderSidePanel
        testID="reader-toc-panel"
        open={open}
        onClose={onClose}
        title={title}
        label="Contents and bookmarks"
      >
        {content}
      </ReaderSidePanel>
    );
  }
  return (
    <Sheet
      selfScrolling
      testID="reader-toc-panel"
      open={open}
      onClose={onClose}
      label="Contents and bookmarks"
      tall
    >
      <SheetHeader title={title} onClose={onClose} />
      {content}
    </Sheet>
  );
}
