/**
 * Scroll a tall page before turning it: when `el` still has content below
 * (`next`) or above (`prev`), scroll by most of a viewport and report that the
 * key press was used; otherwise report false so the caller turns the page.
 */
export function scrollBeforeTurn(
  el: Pick<HTMLElement, 'scrollTop' | 'clientHeight' | 'scrollHeight' | 'scrollBy'> | null,
  dir: 'next' | 'prev',
): boolean {
  if (!el) return false;
  const step = Math.max(1, Math.floor(el.clientHeight * 0.9));
  if (dir === 'next') {
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) return false;
    el.scrollBy({ top: step });
    return true;
  }
  if (el.scrollTop <= 0) return false;
  el.scrollBy({ top: -step });
  return true;
}
