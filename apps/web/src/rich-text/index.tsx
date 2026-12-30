import { isEmptyDocument } from '@vinyasa/core';
import { Suspense, lazy, startTransition, useEffect, useState } from 'react';
import type { RichTextEditorProps } from './rich-text-editor.tsx';
import { RichTextView } from './rich-text-view.tsx';

const loadEditor = () => import('./rich-text-editor.tsx');
const LazyEditor = lazy(loadEditor);

export { RichTextView } from './rich-text-view.tsx';

export function preloadEditor(): void {
  setTimeout(() => void loadEditor(), 300);
}

export function RichTextEditor(props: RichTextEditorProps) {
  const [isAwake, setAwake] = useState(props.autoFocus === true);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setTimeout(() => startTransition(() => setAwake(true))));
    return () => cancelAnimationFrame(frame);
  }, []);
  const sleeping = <SleepingEditor {...props} />;
  return isAwake ? (
    <Suspense fallback={sleeping}>
      <LazyEditor {...props} />
    </Suspense>
  ) : (
    sleeping
  );
}

function SleepingEditor({ body, placeholder }: RichTextEditorProps) {
  return isEmptyDocument(body) ? (
    <div className="rich-text text-ink-faint">
      <p>{placeholder}</p>
    </div>
  ) : (
    <RichTextView body={body} />
  );
}
