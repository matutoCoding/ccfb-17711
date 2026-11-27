export interface ToastMessage {
  id: number;
  kind: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export function toast(kind: ToastMessage['kind'], title: string, description?: string) {
  window.dispatchEvent(new CustomEvent<Omit<ToastMessage, 'id'>>('hydro-toast', { detail: { kind, title, description } }));
}
