/**
 * Full-page navigation (a seam for tests). Used after sign-in so the next page
 * loads with the new session cookie, and for `bookkeeprr://` hand-offs to the
 * mobile app.
 */
export function hardNavigate(url: string): void {
  window.location.assign(url);
}
