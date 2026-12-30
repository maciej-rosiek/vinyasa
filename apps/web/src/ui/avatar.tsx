import type { User } from '@vinyasa/core';
import { memo } from 'react';

const COLORS = ['#c2566b', '#b9703a', '#8a7a2e', '#4d8a57', '#3b8686', '#4b78b8', '#6f67c4', '#9a5aa8'];

const INITIALS_SIZE = 7.5;
const CAP_HEIGHT = 0.727;

function colorOf(id: string): string {
  let hash = 2_166_136_261;
  for (const character of id) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16_777_619) >>> 0;
  }
  return COLORS[(hash >>> 7) % COLORS.length] ?? '#6f67c4';
}

function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((word) => word !== '');
  return `${words[0]?.charAt(0) ?? '?'}${words.length > 1 ? (words.at(-1)?.charAt(0) ?? '') : ''}`.toUpperCase();
}

export const Avatar = memo(function Avatar({ user, size = 18 }: { user: User | undefined; size?: number }) {
  if (!user) {
    return (
      <svg width={size} height={size} viewBox="0 0 18 18" fill="none" className="shrink-0 text-ink-faint" aria-label="No assignee">
        <circle cx="9" cy="9" r="7.75" stroke="currentColor" strokeWidth="1.2" strokeDasharray="2 2" />
        <circle cx="9" cy="7.2" r="2.2" fill="currentColor" />
        <path d="M4.9 13.4c.7-1.9 2.2-2.8 4.1-2.8s3.4.9 4.1 2.8" fill="currentColor" />
      </svg>
    );
  }
  if (user.photo !== null) {
    return (
      <img src={user.photo} width={size} height={size} alt={user.name} title={user.name} loading="lazy" className="shrink-0 rounded-full" />
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" role="img" aria-label={user.name} className="shrink-0 font-semibold select-none">
      <title>{user.name}</title>
      <circle cx="9" cy="9" r="9" fill={colorOf(user.id)} />
      <text
        x="9"
        y={9 + (INITIALS_SIZE * CAP_HEIGHT) / 2}
        fontSize={INITIALS_SIZE}
        textAnchor="middle"
        textRendering="geometricPrecision"
        fill="#fff"
      >
        {initialsOf(user.name)}
      </text>
    </svg>
  );
});
