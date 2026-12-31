const TASK_LINK = /https:\/\/app\.asana\.com\/(?:\d+\/[^\s)\]"'<>]*?\/task\/(\d+)|0\/\d+\/(\d+))/g;

export function taskIdsIn(text: string): string[] {
  const ids = [...text.matchAll(TASK_LINK)].flatMap(([, current, older]) => current ?? older ?? []);
  return [...new Set(ids)];
}
