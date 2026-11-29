/**
 * A fresh, random install id for a sign-in (see Credentials.installId). Not a
 * secret; it only tells one sign-in on this phone from another. Kept out of
 * token-store so tests that replace that module still get it.
 */
export function newInstallId(): string {
  const rand = () => Math.random().toString(36).slice(2, 10);
  return `${Date.now().toString(36)}-${rand()}${rand()}`;
}
