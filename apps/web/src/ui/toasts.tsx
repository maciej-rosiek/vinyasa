import { X } from 'lucide-react';
import { SharedValue, useSharedValue } from './keyed-state.ts';

const VISIBLE_MS = 5_000;

export interface Toast {
  id: number;
  title: string;
  detail: string;
  action: { label: string; run(): void } | null;
}

const toasts = new SharedValue<Toast[]>([]);
let nextId = 1;

export function showToast({ title, detail = '', action = null }: { title: string; detail?: string; action?: Toast['action'] }): void {
  const id = nextId;
  nextId += 1;
  toasts.set([...toasts.value.slice(-2), { id, title, detail, action }]);
  setTimeout(() => dismiss(id), VISIBLE_MS);
}

function dismiss(id: number): void {
  toasts.set(toasts.value.filter((toast) => toast.id !== id));
}

export function Toasts() {
  const visible = useSharedValue(toasts);
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[80] flex w-80 flex-col gap-2" role="status">
      {visible.map((toast) => (
        <div key={toast.id} className="appear pointer-events-auto flex items-start gap-2 rounded-lg bg-raised p-3 shadow-popover">
          <div className="min-w-0 flex-1">
            <div className="font-medium">{toast.title}</div>
            {toast.detail !== '' && <div className="mt-0.5 break-words text-ink-muted">{toast.detail}</div>}
            {toast.action && (
              <button
                type="button"
                className="mt-1.5 font-medium text-accent"
                onClick={() => {
                  toast.action?.run();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            )}
          </div>
          <button type="button" aria-label="Dismiss" className="text-ink-faint hover:text-ink" onClick={() => dismiss(toast.id)}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
