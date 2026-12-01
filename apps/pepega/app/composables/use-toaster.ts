import { useState } from '#imports'

export interface Toast {
  readonly id: string;
  readonly message: string;
  readonly title?: string;
  readonly duration?: number | null;
}

type ToastParams = Omit<Toast, 'id'>;

const defaultDuration = 5000;

export default function useToaster() {
  const toasts = useState<Toast[]>('toaster', () => []);
  const pendingToasts = useState<Toast[]>('pending-toasts', () => []);

  function addToast({
    message,
    duration = defaultDuration,
    title
  } : ToastParams) {
    // Skip SSR rendering
    if (import.meta.server) {
      return;
    }

    const id = crypto.randomUUID();

    pendingToasts.value.unshift({
      id,
      message,
      title,
      duration
    });
  }

  function showPendingToasts() {
    if (pendingToasts.value.length > 0) {
      toasts.value.unshift(...pendingToasts.value)
      pendingToasts.value = []
    }
  }

  function clearToasts() {
    pendingToasts.value = []
    toasts.value = []
  }

  function removeToast(id: string) {
    const foundIndex = toasts.value.findIndex(toast => toast.id === id);

    if (foundIndex >= 0) {
      toasts.value.splice(foundIndex, 1);
    }
  }

  return {
    toasts,
    addToast,
    showPendingToasts,
    clearToasts,
    removeToast
  }
}
