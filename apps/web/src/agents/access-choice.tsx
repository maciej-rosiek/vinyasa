import type { AgentAccess } from '@vinyasa/core';

export const ACCESS_LABEL: Record<AgentAccess, string> = { read: 'Read', write: 'Read and change' };

const CHOICES: { value: AgentAccess; help: string }[] = [
  { value: 'read', help: 'See the issues, comments, projects and people that you see.' },
  { value: 'write', help: 'Also create, change and move issues, and comment, under your name. It cannot delete.' },
];

export function AccessChoice({ value, onChange }: { value: AgentAccess; onChange(access: AgentAccess): void }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Access</legend>
      {CHOICES.map((choice) => (
        <label
          key={choice.value}
          className="flex gap-3 rounded-lg border border-line-strong bg-raised p-3 hover:bg-active has-checked:border-accent has-checked:bg-selected"
        >
          <input
            type="radio"
            name="access"
            aria-label={ACCESS_LABEL[choice.value]}
            checked={choice.value === value}
            onChange={() => onChange(choice.value)}
            className="mt-0.5 self-start accent-accent"
          />
          <span>
            <span className="block font-medium">{ACCESS_LABEL[choice.value]}</span>
            <span className="block text-ink-muted">{choice.help}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
