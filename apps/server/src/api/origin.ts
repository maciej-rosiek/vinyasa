export function isSameOrigin(origin: string | undefined, host: string | undefined, ownOrigin: string): boolean {
  if (origin === undefined) {
    return true;
  }
  return origin === ownOrigin || (URL.canParse(origin) && new URL(origin).host === host);
}
