import { autoUpdate, flip, offset, shift, size, useFloating } from '@floating-ui/react';
import type { Placement, VirtualElement } from '@floating-ui/react';
import { useEffect, useLayoutEffect } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useShortcuts } from './shortcuts.ts';
import { swallowClick } from './swallow-click.ts';

const FOCUSABLE = 'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), a[href]';
const PANEL = 'panel';

export type Anchor = Element | VirtualElement | null;

export interface PopoverProps {
  anchor: Anchor;
  placement?: Placement;
  onClose(): void;
  children: ReactNode;
  className?: string;
  isPassive?: boolean;
  takesFocus?: boolean;
}

export function Popover({
  anchor,
  placement = 'bottom-start',
  onClose,
  children,
  className = '',
  isPassive = false,
  takesFocus = false,
}: PopoverProps) {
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

  useShortcuts(isPassive ? {} : { escape: onClose }, { isModal: !isPassive });

  useEffect(() => {
    const panel = refs.floating.current;
    if (!takesFocus || !panel) {
      return;
    }
    const before = document.activeElement;
    panel.querySelector<HTMLElement>(FOCUSABLE)?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && document.activeElement === document.body) {
        before.focus({ preventScroll: true });
      }
    };
  }, [takesFocus, refs]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const { target } = event;
      if (!(target instanceof Element) || isInFront(target, refs.floating.current)) {
        return;
      }
      onClose();
      if (target.closest('[data-task-id]') !== null && target.closest('button, a, input') === null) {
        event.preventDefault();
        event.stopPropagation();
        const stop = swallowClick();
        window.addEventListener('pointerup', () => setTimeout(stop), { once: true });
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [onClose, refs]);

  const style = anchor === null ? { position: 'fixed' as const, top: '18vh', left: '50%', translate: '-50% 0' } : floatingStyles;
  return createPortal(
    <div
      ref={refs.setFloating}
      data-popover={PANEL}
      onKeyDown={takesFocus ? keepTabInside : undefined}
      style={{ ...style, opacity: anchor === null || isPositioned ? 1 : 0 }}
      className="z-[70]"
    >
      <div className={`appear origin-top overflow-hidden rounded-lg bg-raised shadow-popover ${className}`}>{children}</div>
    </div>,
    document.body,
  );
}

function isInFront(target: Element, panel: HTMLElement | null): boolean {
  const popover = target.closest<HTMLElement>('[data-popover]');
  if (popover === null || panel === null) {
    return false;
  }
  const isBehind = (panel.compareDocumentPosition(popover) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
  return popover.dataset.popover !== PANEL || !isBehind;
}

function keepTabInside(event: KeyboardEvent<HTMLElement>): void {
  if (event.key !== 'Tab' || !(event.target instanceof Node) || !event.currentTarget.contains(event.target)) {
    return;
  }
  const controls = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const end = event.shiftKey ? controls[0] : controls.at(-1);
  if (event.target === end) {
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
}
