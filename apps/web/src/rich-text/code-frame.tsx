import { Copy, WrapText } from 'lucide-react';
import type { ReactNode } from 'react';
import { IconButton } from '../ui/button.tsx';
import { copyText } from '../ui/copy.ts';
import { useSharedValue } from '../ui/keyed-state.ts';
import { storedFlag } from '../ui/storage.ts';

const codeIsWrapped = storedFlag('wrap-code', false);

export function CodeFrame({ text, children }: { text: string; children: ReactNode }) {
  const isWrapped = useSharedValue(codeIsWrapped);
  return (
    <div className="group/code relative">
      <pre data-wrapped={isWrapped}>{children}</pre>
      <div
        contentEditable={false}
        onMouseDown={(event) => event.preventDefault()}
        className="absolute top-1.5 right-1.5 flex rounded-md border border-line bg-raised opacity-0 transition-opacity select-none group-focus-within/code:opacity-100 group-hover/code:opacity-100 pointer-coarse:opacity-100 [&_svg]:pointer-events-none"
      >
        <IconButton label="Wrap long lines" aria-pressed={isWrapped} onClick={() => codeIsWrapped.set(!isWrapped)}>
          <WrapText size={14} />
        </IconButton>
        <IconButton label="Copy the code" onClick={() => copyText(text, 'Code copied')}>
          <Copy size={14} />
        </IconButton>
      </div>
    </div>
  );
}
