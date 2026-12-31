import { useEffect, useLayoutEffect, useRef, useState } from 'react';

function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = '0';
  field.style.height = `${field.scrollHeight}px`;
}

export function TitleField({ title: saved, onSave }: { title: string; onSave(title: string): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const title = draft ?? saved;
  useLayoutEffect(() => {
    if (field.current) {
      fitHeight(field.current);
    }
  }, [title]);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      if (field.current) {
        fitHeight(field.current);
      }
    });
    if (field.current) {
      observer.observe(field.current);
    }
    return () => observer.disconnect();
  }, []);
  const save = () => {
    const next = draft?.trim() ?? '';
    if (next !== '' && next !== saved) {
      onSave(next);
    }
    setDraft(null);
  };
  return (
    <textarea
      ref={field}
      rows={1}
      aria-label="Title"
      value={title}
      onChange={(event) => setDraft(event.target.value.replaceAll('\n', ' '))}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.stopPropagation();
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
      className="block w-full resize-none overflow-hidden bg-transparent text-2xl leading-8 font-semibold tracking-tight"
    />
  );
}
