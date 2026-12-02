/**
 * A volume's title, or null when it only restates the number ("Volume 112",
 * "Vol. 112", "#51", "Chapter 7", "112"). Metadata providers often fill the
 * title with such placeholders, which then read twice next to the unit label
 * ("Vol. 112 · Volume 112").
 */
export function meaningfulVolumeTitle(
  title: string | null | undefined,
  number: number | null | undefined,
): string | null {
  const t = (title ?? '').trim();
  if (!t) return null;
  if (number == null) return t;
  const m =
    /^(?:(?:vol(?:ume)?|ch(?:apter)?|issue|book|no|part)\.?\s*|#\s*)?0*(\d+(?:\.\d+)?)$/i.exec(t);
  if (m && Number(m[1]) === number) return null;
  return t;
}
