import { createContext, useContext } from 'react';
import type { ContentType } from '@/server/content-type';

export type AddTarget = { bookSeriesId: number; contentType: ContentType } | null;
export const AddTargetContext = createContext<AddTarget>(null);

/**
 * The collection a title added in this dialog should join (the missing-book
 * flow of a collection page), or null. Only returned for the collection's own
 * content type, so a different type picked in the dialog is added standalone.
 */
export function useAddTargetBookSeriesId(contentType: string): number | null {
  const t = useContext(AddTargetContext);
  return t !== null && t.contentType === contentType ? t.bookSeriesId : null;
}
