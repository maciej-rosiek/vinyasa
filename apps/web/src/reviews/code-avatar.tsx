import type { CodeUser } from '@vinyasa/core';
import { Avatar } from '../ui/avatar.tsx';

export function CodeAvatar({ user: { login, name, photo }, size }: { user: CodeUser; size?: number }) {
  return <Avatar user={{ id: login, name, photo, email: null }} size={size} />;
}
