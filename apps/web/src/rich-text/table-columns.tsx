import type { RichNode } from '@vinyasa/core';
import type { ReactNode } from 'react';

export const MIN_CELL_PX = 80;

export function SizedTable({ node, children }: { node: RichNode; children: ReactNode }) {
  const widths = (node.content?.[0]?.content ?? []).flatMap(widthsOf);
  const total = widths.reduce<number>((sum, width) => sum + (width ?? MIN_CELL_PX), 0);
  const isSized = widths.every((width) => width !== null);
  return (
    <div className="tableWrapper">
      <table style={isSized ? { width: total } : { minWidth: total }}>
        <colgroup>
          {widths.map((width, index) => (
            <col key={index} style={width === null ? { minWidth: MIN_CELL_PX } : { width }} />
          ))}
        </colgroup>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function widthsOf({ attrs }: RichNode): (number | null)[] {
  const { colspan, colwidth } = attrs ?? {};
  return Array.isArray(colwidth) ? colwidth : Array.from({ length: typeof colspan === 'number' ? colspan : 1 }, () => null);
}
