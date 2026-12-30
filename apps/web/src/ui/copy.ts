import { showToast } from './toasts.tsx';

export function copyText(text: string, title: string): void {
  void navigator.clipboard.writeText(text).then(
    () => showToast({ title }),
    () => showToast({ title: 'The browser refused to copy' }),
  );
}
