const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const UNSAFE_PROTOCOLS = new Set(['javascript:', 'data:', 'vbscript:', 'file:', 'blob:', 'about:', 'view-source:', 'ws:', 'wss:', 'ftp:']);

export function isLocalHost(hostname: string): boolean {
  return LOCAL_HOSTS.has(hostname);
}

export function isRedirectUrl(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, hostname, hash, username, password } = new URL(value);
  if (hash !== '' || username !== '' || password !== '' || UNSAFE_PROTOCOLS.has(protocol)) {
    return false;
  }
  return protocol !== 'http:' || isLocalHost(hostname);
}

export function acceptsRedirect(registered: readonly string[], requested: string): boolean {
  return isRedirectUrl(requested) && registered.some((url) => url === requested || isSameExceptPort(url, requested));
}

export function hostOf(redirectUrl: string): string {
  const { protocol, hostname } = new URL(redirectUrl);
  return protocol === 'http:' || protocol === 'https:' ? hostname : protocol.slice(0, -1);
}

export function returnsToThisComputer(redirectUrl: string): boolean {
  const { protocol, hostname } = new URL(redirectUrl);
  return protocol !== 'https:' || isLocalHost(hostname);
}

function isSameExceptPort(registered: string, requested: string): boolean {
  const [left, right] = [new URL(registered), new URL(requested)];
  if (left.protocol !== 'http:' || !isLocalHost(left.hostname)) {
    return false;
  }
  left.port = '';
  right.port = '';
  return left.href === right.href;
}
