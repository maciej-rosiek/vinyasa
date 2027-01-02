import type { OpenWorkspace } from '@vinyasa/core';

export function WorkspaceChoice(props: { workspaces: OpenWorkspace[]; chosen: string[]; onChange(chosen: string[]): void }) {
  const { workspaces, chosen, onChange } = props;
  if (workspaces.length < 2) {
    return null;
  }
  return (
    <fieldset className="flex flex-col gap-1 rounded-lg border border-line-strong bg-raised p-3">
      <legend className="sr-only">Workspaces</legend>
      <span className="text-ink-muted">In these workspaces:</span>
      {workspaces.map(({ key, name }) => (
        <label key={key} className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={chosen.includes(key)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, key] : chosen.filter((other) => other !== key))}
            className="accent-accent"
          />
          <span className="truncate">{name}</span>
        </label>
      ))}
    </fieldset>
  );
}
