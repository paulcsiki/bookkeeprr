/**
 * The quality profile an add should use when the user has not picked one: the
 * profile marked default, else the first. Shared by quick add and every
 * configure sheet so "Add" and "Add & configure" agree.
 */
export function pickDefaultProfile<T extends { id: number; isDefault?: boolean }>(
  profiles: T[] | undefined,
): T | null {
  if (!profiles || profiles.length === 0) return null;
  return profiles.find((p) => p.isDefault === true) ?? profiles[0]!;
}
