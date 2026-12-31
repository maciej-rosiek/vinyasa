import { timeAgo } from '@vinyasa/lists';
import { FileText, Paperclip } from 'lucide-react';
import { useRef } from 'react';
import { useRecord } from '../replica/index.ts';
import { imageUrl } from '../rich-text/rich-text-view.tsx';
import { Button } from '../ui/button.tsx';
import { viewImage } from './image-viewer.tsx';

export function Attachments({ taskId, onFiles }: { taskId: string; onFiles(files: File[]): void }) {
  const attachments = useRecord('thread', taskId)?.attachments ?? [];
  const images = attachments.filter(({ isImage }) => isImage);
  const input = useRef<HTMLInputElement>(null);
  return (
    <section className="mt-2" aria-label="Attachments">
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = '';
        }}
      />
      <Button variant="ghost" className="-ml-2.5" onClick={() => input.current?.click()}>
        <Paperclip size={14} /> Attach files
      </Button>
      {attachments.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {attachments.map(({ id, name, isImage, createdAt }) => (
            <li key={id}>
              <a
                href={imageUrl(id)}
                target="_blank"
                rel="noreferrer"
                onClick={(event) => {
                  if (isImage && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
                    event.preventDefault();
                    viewImage(id, images);
                  }
                }}
                className="flex h-13 w-60 items-center gap-3 overflow-hidden rounded-lg border border-line-strong pr-3 hover:bg-hover"
              >
                {isImage ? (
                  <img src={imageUrl(id)} alt="" loading="lazy" className="size-13 object-cover" />
                ) : (
                  <span className="flex size-13 items-center justify-center bg-hover text-ink-muted">
                    <FileText size={18} />
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate">{name}</span>
                  <span className="block text-mini text-ink-faint">{timeAgo(createdAt)}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
