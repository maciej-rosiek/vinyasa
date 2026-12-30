import { SharedValue } from './keyed-state.ts';
import { readStored, writeStored } from './storage.ts';

export type Theme = 'light' | 'dark' | 'system';

export const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

const systemIsDark = matchMedia('(prefers-color-scheme: dark)');

export const theme = new SharedValue<Theme>(THEMES.find(({ value }) => value === readStored('theme'))?.value ?? 'system');

function applyTheme(): void {
  const isDark = theme.value === 'dark' || (theme.value === 'system' && systemIsDark.matches);
  document.documentElement.classList.toggle('dark', isDark);
}

theme.subscribe(() => {
  writeStored('theme', theme.value);
  applyTheme();
});
systemIsDark.addEventListener('change', applyTheme);
