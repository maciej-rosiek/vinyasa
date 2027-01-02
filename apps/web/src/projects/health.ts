import type { ProjectHealth } from '@vinyasa/core';

export const HEALTH: Record<ProjectHealth, { label: string; color: string }> = {
  onTrack: { label: 'On track', color: '#4aa564' },
  atRisk: { label: 'At risk', color: '#d9a22b' },
  offTrack: { label: 'Off track', color: '#d9534f' },
  onHold: { label: 'On hold', color: '#6f8fc9' },
  complete: { label: 'Complete', color: '#5b62d6' },
};
