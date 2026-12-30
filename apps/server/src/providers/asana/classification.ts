import type { Priority, ProjectHealth, StatusKind } from '@vinyasa/core';

const STATUS_RULES: [RegExp, StatusKind][] = [
  [/\bnot (yet )?(started|done)\b/i, 'unstarted'],
  [/cancel|won.?t (do|fix)|duplicate|reject|archive|abandon|declined|obsolete/i, 'canceled'],
  [/\b(done|completed?|shipped|released|closed|resolved|finished|merged|deployed|live|launched)\b/i, 'completed'],
  [/progress|\bdoing\b|\bstarted\b|active|review|test|\bqa\b|verif|develop|building|implement|\bwip\b|staging|blocked|waiting/i, 'started'],
  [/triage|incoming|\binbox\b|new requests?/i, 'triage'],
  [/backlog|icebox|\blater\b|someday|\bideas?\b|parking lot|future|on hold|deferred|no status/i, 'backlog'],
];

export function statusKindOf(name: string): StatusKind {
  return STATUS_RULES.find(([pattern]) => pattern.test(name))?.[1] ?? 'unstarted';
}

export function looksLikeWorkflow(names: string[]): boolean {
  const kinds = new Set(names.map(statusKindOf));
  return kinds.has('started') || kinds.has('completed');
}

const PRIORITY_RULES: [RegExp, Priority][] = [
  [/urgent|critical|highest|blocker|\bp0\b/i, 1],
  [/lowest|\blow\b|minor|trivial|\bp[34]\b/i, 4],
  [/high|major|\bp1\b/i, 2],
  [/med|normal|moderate|\bp2\b/i, 3],
];

export function priorityOf(name: string): Priority {
  return PRIORITY_RULES.find(([pattern]) => pattern.test(name))?.[1] ?? 0;
}

const HEALTH: Record<string, ProjectHealth> = {
  green: 'onTrack',
  yellow: 'atRisk',
  red: 'offTrack',
  blue: 'onHold',
  complete: 'complete',
};

export function healthOf(statusColor: string): ProjectHealth | null {
  return HEALTH[statusColor] ?? null;
}

const COLORS: [RegExp, string][] = [
  [/hot-pink|magenta|pink/, '#e25e9f'],
  [/red|coral/, '#eb5757'],
  [/orange|brown|sand/, '#f2994a'],
  [/yellow/, '#f2c94c'],
  [/green|teal|aqua/, '#4cb782'],
  [/blue|indigo/, '#5e9ad2'],
  [/purple|plum|violet/, '#9b7bea'],
];

const NO_COLOR = '#95a2b3';

export function colorOf(asanaColor: string | null): string {
  return COLORS.find(([pattern]) => pattern.test(asanaColor ?? ''))?.[1] ?? NO_COLOR;
}
