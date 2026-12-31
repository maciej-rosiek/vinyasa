import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from 'react';

const VARIANTS = {
  primary: 'bg-accent text-accent-ink hover:brightness-110 disabled:opacity-50',
  secondary: 'border border-line-strong bg-raised text-ink hover:bg-active disabled:opacity-50',
  ghost: 'text-ink-muted hover:bg-active hover:text-ink aria-pressed:bg-active aria-pressed:text-ink',
};

const ICON_SHAPE = `inline-flex size-7 shrink-0 items-center justify-center rounded-md disabled:pointer-events-none disabled:opacity-40 ${VARIANTS.ghost}`;

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  ref?: Ref<HTMLButtonElement>;
  children?: ReactNode;
}

export function Button({ variant = 'secondary', className = '', ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`inline-flex h-7 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 font-medium whitespace-nowrap ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}

export function IconButton({ label, className = '', ...props }: ButtonProps & { label: string }) {
  return <button type="button" aria-label={label} title={label} className={`${ICON_SHAPE} ${className}`} {...props} />;
}

export function IconLink({ label, className = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { label: string }) {
  return <a target="_blank" rel="noreferrer" aria-label={label} title={label} className={`${ICON_SHAPE} ${className}`} {...props} />;
}
