import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface MarkdownBoxProps {
  label: string;
  placeholder?: string;
  initial?: string;
  autoFocus?: boolean;
  minRows?: number;
  onSubmit(text: string): void;
  onCancel?(): void;
  actions(text: string, submit: () => void): ReactNode;
}

export function MarkdownBox(props: MarkdownBoxProps) {
  const { label, placeholder, initial = '', autoFocus = false, minRows = 2, onSubmit, onCancel, actions } = props;
  const [text, setText] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    if (field.current) {
      field.current.style.height = '0';
      field.current.style.height = `${field.current.scrollHeight}px`;
    }
  }, [text]);
  const submit = () => {
    onSubmit(text.trim());
    setText('');
  };
  return (
    <div className="rounded-lg border border-line-strong bg-panel px-3.5 py-3 focus-within:border-ink-faint dark:bg-hover">
      <textarea
        ref={field}
        rows={minRows}
        autoFocus={autoFocus}
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && text.trim() !== '') {
            event.preventDefault();
            submit();
          } else if (event.key === 'Escape' && onCancel) {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
        style={{ minHeight: `${minRows * 1.45}em` }}
        className="block w-full resize-none overflow-hidden bg-transparent placeholder:text-ink-faint"
      />
      <div className="mt-2 flex items-center justify-end gap-2">{actions(text.trim(), submit)}</div>
    </div>
  );
}
