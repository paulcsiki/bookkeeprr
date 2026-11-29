import { toast } from '@/state/toastStore';

/** How long a toast with an Undo stays up (plain toasts: 3 s default). */
export const UNDO_TOAST_MS = 3400;

/**
 * A toast with an Undo action (tkit `useToast(msg, undo)`): iPad shows the
 * centred glass pill, Android the leading-edge snackbar (see `ToastHost`).
 * Pressing Undo runs `undo` and dismisses the toast.
 */
export function toastUndo(message: string, undo: () => void): void {
  toast({ message, durationMs: UNDO_TOAST_MS, action: { label: 'Undo', onPress: undo } });
}
