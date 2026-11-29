/** Full-page navigation to the agent's redirect URI (a seam for tests). */
export function navigateTo(url: string): void {
  window.location.assign(url);
}
