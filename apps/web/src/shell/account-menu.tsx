import { Bot, Building2, Keyboard, LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { useLocation } from 'wouter';
import { useReplica } from '../replica/index.ts';
import { signOut } from '../session.ts';
import { useSharedValue } from '../ui/keyed-state.ts';
import { Menu } from '../ui/menu.tsx';
import type { MenuOption } from '../ui/menu.tsx';
import { THEMES, theme } from '../ui/theme.ts';
import { helpIsOpen } from './help.tsx';

const SIZE = 15;
const THEME_ICON = { light: <Sun size={SIZE} />, dark: <Moon size={SIZE} />, system: <Monitor size={SIZE} /> };

export function AccountMenu({ anchor, onClose }: { anchor: Element; onClose(): void }) {
  const replica = useReplica();
  const { session } = replica;
  const [, navigate] = useLocation();
  const chosenTheme = useSharedValue(theme);
  const options: MenuOption[] = [
    { id: 'workspaces', label: 'Workspaces', icon: <Building2 size={SIZE} /> },
    ...THEMES.map(({ value, label }, index) => ({
      id: `theme/${value}`,
      label: `${label} theme`,
      icon: THEME_ICON[value],
      checked: value === chosenTheme,
      separated: index === 0,
    })),
    ...(session.hasAgents ? [{ id: 'agents', label: 'Connected agents', icon: <Bot size={SIZE} />, separated: true }] : []),
    { id: 'shortcuts', label: 'Keyboard shortcuts', icon: <Keyboard size={SIZE} />, hint: '?', separated: !session.hasAgents },
    { id: 'signOut', label: 'Sign out', icon: <LogOut size={SIZE} />, separated: true },
  ];

  async function choose(id: string): Promise<void> {
    const [kind, value] = id.split('/');
    const chosen = THEMES.find((candidate) => candidate.value === value);
    if (kind === 'theme' && chosen) {
      theme.set(chosen.value);
    } else if (kind === 'workspaces') {
      navigate('/workspaces');
    } else if (kind === 'agents') {
      navigate('/agents');
    } else if (kind === 'shortcuts') {
      helpIsOpen.set(true);
    } else if (kind === 'signOut') {
      await signOut();
      replica.stop();
      location.assign('/');
    }
  }

  return <Menu anchor={anchor} options={options} placeholder={session.person.email} onChoose={(id) => void choose(id)} onClose={onClose} />;
}
