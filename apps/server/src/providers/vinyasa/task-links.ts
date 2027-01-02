const LINK = /https?:\/\/[^\s)\]"'<>]+/g;
const TASK_PATH = /^\/issue\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(?![^/?#])/;

export function taskLinksOf(origin: string): (text: string) => string[] {
  return (text) => {
    const ownLinks = [...text.matchAll(LINK)].flatMap(([link]) => (link.startsWith(`${origin}/`) ? [link.slice(origin.length)] : []));
    return [...new Set(ownLinks.flatMap((path) => TASK_PATH.exec(path)?.[1] ?? []))];
  };
}
