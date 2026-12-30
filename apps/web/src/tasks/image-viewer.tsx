import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'wouter';
import { imageUrl } from '../rich-text/rich-text-view.tsx';
import { IconButton, IconLink } from '../ui/button.tsx';
import { SharedValue, useSharedValue } from '../ui/keyed-state.ts';
import { useShortcuts } from '../ui/shortcuts.ts';

const MIN_ZOOM = 2;

export interface ViewedImage {
  id: string;
  name: string;
}

interface Viewing {
  images: ViewedImage[];
  index: number;
}

interface Zoom {
  width: number;
  point: { x: number; y: number };
  target: { x: number; y: number };
}

const viewing = new SharedValue<Viewing | null>(null);

const close = () => viewing.set(null);

export function viewImage(id: string, images: ViewedImage[]): void {
  const index = images.findIndex((image) => image.id === id);
  viewing.set(index < 0 ? { images: [{ id, name: '' }], index: 0 } : { images, index });
}

export function ImageViewerHost() {
  const opened = useSharedValue(viewing);
  const [path] = useLocation();
  useEffect(() => close, [path]);
  const image = opened?.images[opened.index];
  return opened && image ? <ImageViewer image={image} {...opened} /> : null;
}

function ImageViewer({ image, images, index }: Viewing & { image: ViewedImage }) {
  const panel = useRef<HTMLDivElement>(null);
  const go = (step: number) => viewing.set({ images, index: (index + step + images.length) % images.length });
  useShortcuts({ escape: close, arrowleft: () => go(-1), arrowright: () => go(1) }, { isModal: true });
  useEffect(() => {
    const before = document.activeElement;
    panel.current?.focus();
    return () => {
      if (before instanceof HTMLElement) {
        before.focus({ preventScroll: true });
      }
    };
  }, []);

  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label="Image viewer"
      tabIndex={-1}
      className="dark fixed inset-0 z-[75] flex flex-col bg-black/95 text-white outline-none"
    >
      <header className="flex h-12 shrink-0 items-center gap-1 px-4">
        <span className="min-w-0 flex-1 truncate font-medium">{image.name}</span>
        {images.length > 1 && (
          <span className="px-2 text-mini text-white/60 tabular-nums">
            {index + 1} / {images.length}
          </span>
        )}
        <IconLink label="Open in a new tab" href={imageUrl(image.id)} className={ON_BLACK}>
          <ExternalLink size={16} />
        </IconLink>
        <IconButton label="Close" className={ON_BLACK} onClick={close}>
          <X size={18} />
        </IconButton>
      </header>
      <div className="relative min-h-0 flex-1">
        <ZoomableImage key={image.id} image={image} />
        {images.length > 1 && (
          <>
            <Step label="Previous image" className="left-3" onClick={() => go(-1)}>
              <ChevronLeft size={22} />
            </Step>
            <Step label="Next image" className="right-3" onClick={() => go(1)}>
              <ChevronRight size={22} />
            </Step>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

const ON_BLACK = 'text-white/70 hover:bg-white/15 hover:text-white';

function Step({ label, className, onClick, children }: { label: string; className: string; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white/80 hover:bg-black/80 hover:text-white ${className}`}
    >
      {children}
    </button>
  );
}

function ZoomableImage({ image: { id, name } }: { image: ViewedImage }) {
  const area = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);
  const [isBroken, setBroken] = useState(false);

  useLayoutEffect(() => {
    const image = area.current?.querySelector('img');
    if (zoom && area.current && image) {
      const bounds = image.getBoundingClientRect();
      area.current.scrollLeft += bounds.left + bounds.width * zoom.point.x - zoom.target.x;
      area.current.scrollTop += bounds.top + bounds.height * zoom.point.y - zoom.target.y;
    }
  }, [zoom]);

  function toggleZoom({ currentTarget, clientX: x, clientY: y }: MouseEvent<HTMLImageElement>): void {
    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    setZoom(
      zoom
        ? null
        : {
            width: Math.max(currentTarget.naturalWidth, width * MIN_ZOOM),
            point: { x: (x - left) / width, y: (y - top) / height },
            target: { x, y },
          },
    );
  }

  return (
    <div
      ref={area}
      onClick={(event) => event.target === event.currentTarget && close()}
      className={`flex h-full ${zoom ? 'overflow-auto' : 'overflow-hidden px-16 pb-6'}`}
    >
      {isBroken ? (
        <p className="m-auto text-white/70">This image cannot be shown here. Open it in a new tab.</p>
      ) : (
        <img
          src={imageUrl(id)}
          alt={name}
          onClick={toggleZoom}
          onError={() => setBroken(true)}
          style={zoom ? { width: zoom.width } : undefined}
          className={`m-auto bg-white ${zoom ? 'max-w-none shrink-0 cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in rounded object-contain'}`}
        />
      )}
    </div>
  );
}
