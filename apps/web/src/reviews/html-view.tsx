import DOMPurify from 'dompurify';
import { memo, useMemo } from 'react';
import type { MouseEvent } from 'react';
import { useLocation } from 'wouter';
import { useStore } from '../replica/index.ts';
import { reviewPath } from './address.ts';

const REVIEW_LINK = /^\/([^/]+\/[^/]+)\/pull\/(\d+)\/?$/;
const HIGHLIGHT_CLASS = /^pl-/;

const purifier = DOMPurify(window);
purifier.addHook('afterSanitizeAttributes', (element) => {
  const classes = [...element.classList].filter((name) => HIGHLIGHT_CLASS.test(name));
  element.removeAttribute('class');
  if (classes.length > 0) {
    element.classList.add(...classes);
  }
  if (element.tagName === 'A') {
    element.setAttribute('target', '_blank');
    element.setAttribute('rel', 'noreferrer');
  }
  if (element.tagName === 'INPUT') {
    element.setAttribute('disabled', '');
  }
});

function safeHtml(html: string): string {
  return purifier.sanitize(html, {
    USE_PROFILES: { html: true, svg: true },
    FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'video', 'audio'],
    FORBID_ATTR: ['style', 'id', 'name'],
  });
}

export const HtmlView = memo(function HtmlView({ html, taskIds = [] }: { html: string; taskIds?: readonly string[] }) {
  const store = useStore();
  const [, navigate] = useLocation();
  const safe = useMemo(() => ({ __html: safeHtml(html) }), [html]);

  const openInside = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey) {
      return;
    }
    const taskId = taskIds.find((id) => link.href.includes(id) && store.has('task', id));
    const [, repository, number] = REVIEW_LINK.exec(link.pathname) ?? [];
    const isKnown = store.all('pullRequest').some(({ url }) => url === link.href);
    if (taskId !== undefined || (isKnown && repository !== undefined)) {
      event.preventDefault();
      navigate(taskId === undefined ? reviewPath({ repository: repository ?? '', number: Number(number) }) : `/issue/${taskId}`);
    }
  };

  return <div className="rich-text html-text" onClick={openInside} dangerouslySetInnerHTML={safe} />;
});
