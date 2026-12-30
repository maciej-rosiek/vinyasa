import { textOf } from '@vinyasa/core';
import type { RichMark, RichNode } from '@vinyasa/core';
import { memo } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'wouter';
import { CodeFrame } from './code-frame.tsx';
import { SizedTable } from './table-columns.tsx';

const SAFE_LINK = /^(https?:|mailto:|\/)/i;

export const RichTextView = memo(function RichTextView({ body }: { body: RichNode }) {
  return <div className="rich-text">{childrenOf(body)}</div>;
});

function childrenOf(node: RichNode): ReactNode[] {
  return (node.content ?? []).map((child, index) => <RichNodeView key={index} node={child} />);
}

function RichNodeView({ node }: { node: RichNode }): ReactNode {
  switch (node.type) {
    case 'text':
      return (node.marks ?? []).reduceRight<ReactNode>(marked, node.text ?? '');
    case 'paragraph':
      return <p>{childrenOf(node)}</p>;
    case 'heading':
      return node.attrs?.level === 1 ? <h1>{childrenOf(node)}</h1> : <h2>{childrenOf(node)}</h2>;
    case 'bulletList':
      return <ul>{childrenOf(node)}</ul>;
    case 'orderedList':
      return <ol>{childrenOf(node)}</ol>;
    case 'listItem':
      return <li>{childrenOf(node)}</li>;
    case 'codeBlock':
      return (
        <CodeFrame text={textOf(node)}>
          <code>{childrenOf(node)}</code>
        </CodeFrame>
      );
    case 'blockquote':
      return <blockquote>{childrenOf(node)}</blockquote>;
    case 'horizontalRule':
      return <hr />;
    case 'hardBreak':
      return <br />;
    case 'mention':
      return <Mention node={node} />;
    case 'image':
      return (
        <img
          src={imageUrl(node.attrs?.id)}
          data-image-id={String(node.attrs?.id ?? '')}
          alt=""
          width={sizeOf(node.attrs?.width)}
          height={sizeOf(node.attrs?.height)}
          style={{ height: 'auto' }}
          loading="lazy"
        />
      );
    case 'table':
      return <SizedTable node={node}>{childrenOf(node)}</SizedTable>;
    case 'tableRow':
      return <tr>{childrenOf(node)}</tr>;
    case 'tableCell':
      return (
        <td colSpan={sizeOf(node.attrs?.colspan)} rowSpan={sizeOf(node.attrs?.rowspan)}>
          {childrenOf(node)}
        </td>
      );
    default:
      return childrenOf(node);
  }
}

function Mention({ node }: { node: RichNode }) {
  const { id, kind, label, href } = node.attrs ?? {};
  if (kind === 'user') {
    return <span className="mention">@{label}</span>;
  }
  if (kind === 'task' || kind === 'project') {
    return (
      <Link href={`/${kind === 'task' ? 'issue' : 'project'}/${id}`} className="mention">
        {label}
      </Link>
    );
  }
  return (
    <a href={safeLink(href)} target="_blank" rel="noreferrer" className="mention">
      {label}
    </a>
  );
}

function marked(children: ReactNode, { type, attrs }: RichMark): ReactNode {
  switch (type) {
    case 'bold':
      return <strong>{children}</strong>;
    case 'italic':
      return <em>{children}</em>;
    case 'underline':
      return <u>{children}</u>;
    case 'strike':
      return <s>{children}</s>;
    case 'code':
      return <code>{children}</code>;
    case 'link':
      return (
        <a href={safeLink(attrs?.href)} target="_blank" rel="noreferrer">
          {children}
        </a>
      );
    default:
      return children;
  }
}

function safeLink(href: unknown): string | undefined {
  return typeof href === 'string' && SAFE_LINK.test(href) ? href : undefined;
}

export function imageUrl(id: unknown): string {
  return `/api/attachments/${encodeURIComponent(String(id))}`;
}

function sizeOf(value: unknown): number | undefined {
  return typeof value === 'number' ? value : undefined;
}
