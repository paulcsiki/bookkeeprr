import { cn } from './utils';
import type { ContentType } from '@bookkeeprr/types';

/**
 * Content-type → CSS accent token. These accents are FIXED across themes
 * (manga is always warm rose, etc.). Canonical source — reused by
 * `<ContentTypePill>`, `<Cover>`, and anywhere a type needs its colour.
 */
export const CONTENT_TYPE_VAR: Record<ContentType, string> = {
  manga: '--color-manga',
  comic: '--color-comic',
  light_novel: '--color-novel',
  ebook: '--color-ebook',
  audiobook: '--color-audio',
};

/** Content-type → short human label used on chips and fallback covers. */
export const CONTENT_TYPE_LABEL: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comic',
  light_novel: 'Novel',
  ebook: 'eBook',
  audiobook: 'Audio',
};

const TYPE_VAR = CONTENT_TYPE_VAR;
const TYPE_LABEL = CONTENT_TYPE_LABEL;

type Props = {
  type: ContentType;
  className?: string;
  /**
   * `outline` (default): card fill, type-tinted text + border. `solid`: the
   * type accent as the fill with dark ink, for pills laid over covers and dense
   * dashboard rows.
   */
  variant?: 'outline' | 'solid';
  /** `xs` is the compact pill used on small covers and list rows. */
  size?: 'sm' | 'xs';
};

/**
 * Content-type chip - fixed accent per type, independent of the user's
 * picked theme. Glance at a card and you know what shape it is. Both variants
 * have an opaque background (never translucent).
 *
 * Colors live as OKLCH tokens (`--color-manga` etc.) in @bookkeeprr/tokens.
 */
export function ContentTypePill({
  type,
  className,
  variant = 'outline',
  size = 'sm',
}: Props): React.JSX.Element {
  const cssVar = TYPE_VAR[type];
  const solid = variant === 'solid';
  return (
    <span
      data-variant={variant}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-mono uppercase',
        size === 'xs'
          ? 'h-[18px] px-1.5 text-[9.5px] font-semibold tracking-[0.1em]'
          : 'h-[22px] px-2.5 text-[10.5px] font-medium tracking-[0.10em]',
        solid && 'font-semibold',
        className,
      )}
      style={
        solid
          ? {
              backgroundColor: `var(${cssVar})`,
              borderColor: `var(${cssVar})`,
              color: 'var(--color-status-foreground)',
            }
          : {
              backgroundColor: 'var(--color-card)',
              color: `var(${cssVar})`,
              borderColor: `oklch(from var(${cssVar}) l c h / 0.5)`,
            }
      }
    >
      {TYPE_LABEL[type]}
    </span>
  );
}
