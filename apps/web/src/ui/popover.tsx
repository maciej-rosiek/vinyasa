import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react';
import type { Placement, VirtualElement } from '@floating-ui/react';
import { useEffect, useLayoutEffect } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type Anchor = Element | VirtualElement | null;

export interface PopoverProps {
  anchor: Anchor;
  placement?: Placement;
  onClose(): void;
  children: ReactNode;
  className?: string;
}

export function Popover({ anchor, placement = 'bottom-start', onClose, children, className = '' }: PopoverProps) {
  const { refs, floatingStyles, isPositioned } = useFloating({
    placement,
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(5),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply({ availableHeight, elements }) {
          elements.floating.style.setProperty('--available-height', `${availableHeight}px`);
        },
      }),
    ],
  });

  useLayoutEffect(() => {
    if (anchor instanceof Element) {
      refs.setReference(anchor);
    } else if (anchor) {
      refs.setPositionReference(anchor);
    }
  }, [anchor, refs]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const { target } = event;
      const isInside = target instanceof Element && target.closest('[data-popover]') !== null;
      if (!isInside) {
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [onClose]);

  const style = anchor === null ? { position: 'fixed' as const, top: '18vh', left: '50%', translate: '-50% 0' } : floatingStyles;
  return createPortal(
    <div ref={refs.setFloating} data-popover="" style={{ ...style, opacity: anchor === null || isPositioned ? 1 : 0 }} className="z-[70]">
      <div className={`appear origin-top overflow-hidden rounded-lg bg-raised shadow-popover ${className}`}>{children}</div>
    </div>,
    document.body,
  );
}
