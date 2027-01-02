import type { InputHTMLAttributes } from 'react';

export const TEXT_FIELD =
  'h-8 min-w-0 rounded-md border border-line-strong bg-raised px-2.5 placeholder:text-ink-faint focus:border-accent disabled:opacity-60';

export function SavedField(props: {
  label: string;
  value: string;
  className?: string;
  maxLength?: number;
  disabled?: boolean;
  type?: InputHTMLAttributes<HTMLInputElement>['type'];
  isOptional?: boolean;
  onSave(value: string): void;
}) {
  const { label, value, className = '', maxLength = 200, disabled = false, type = 'text', isOptional = false, onSave } = props;
  return (
    <input
      key={value}
      type={type}
      aria-label={label}
      defaultValue={value}
      maxLength={maxLength}
      disabled={disabled}
      onBlur={(event) => {
        const next = event.target.value.trim();
        if (next === '' && !isOptional) {
          event.target.value = value;
        } else if (next !== value) {
          onSave(next);
        }
      }}
      onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
      className={`${TEXT_FIELD} ${className}`}
    />
  );
}
