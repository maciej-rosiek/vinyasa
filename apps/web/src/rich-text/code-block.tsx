import CodeBlock from '@tiptap/extension-code-block';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { CodeFrame } from './code-frame.tsx';

function EditableCode({ node }: ReactNodeViewProps) {
  return (
    <NodeViewWrapper>
      <CodeFrame text={node.textContent}>
        <NodeViewContent<'code'> as="code" style={{ whiteSpace: 'inherit' }} />
      </CodeFrame>
    </NodeViewWrapper>
  );
}

export const CodeBlockWithTools = CodeBlock.extend({
  addNodeView: () => ReactNodeViewRenderer(EditableCode),
});
