import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './button.tsx';
import { useShortcuts } from './shortcuts.ts';

export interface DialogProps {
  label: string;
  onClose(): void;
  children: ReactNode;
  className?: string;
  hasCloseButton?: boolean;
}

export function Dialog({ label, onClose, children, className = 'w-[42rem]', hasCloseButton = false }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useShortcuts({ escape: onClose }, { isModal: true });
  useEffect(() => {
    const before = document.activeElement;
    if (!panelRef.current?.contains(before)) {
      panelRef.current?.focus();
    }
    return () => {
      if (before instanceof HTMLElement) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/20 px-4 pt-[14vh] dark:bg-black/45"
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`appear relative max-h-[76vh] max-w-full overflow-hidden rounded-xl bg-raised shadow-popover ${className}`}
      >
        {hasCloseButton && (
          <IconButton label="Close" className="absolute top-3 right-3" onClick={onClose}>
            <X size={15} />
          </IconButton>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}
