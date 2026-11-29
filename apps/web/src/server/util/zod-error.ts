import type { z } from 'zod';

/**
 * A readable one-line message for a failed safeParse: each issue as
 * `path: message`, joined with "; ". Zod's own `error.message` is a JSON dump
 * of the issues, which reads badly in a toast.
 */
export function zodErrorMessage(err: z.ZodError): string {
  return err.issues
    .map((i) => (i.path.length > 0 ? `${i.path.join('.')}: ${i.message}` : i.message))
    .join('; ');
}
