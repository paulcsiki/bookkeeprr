'use client';

import { useBreadcrumbLabel } from '@/components/shell/BreadcrumbLabels';

/** Names the profile's breadcrumb segment after the member instead of their numeric id. */
export function ProfileBreadcrumbLabel({
  userId,
  name,
}: {
  userId: number;
  name: string | null;
}): null {
  useBreadcrumbLabel(`/profile/${userId}`, name);
  return null;
}
