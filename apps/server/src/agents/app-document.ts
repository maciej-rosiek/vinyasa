import { lookup } from 'node:dns';
import type { LookupAddress } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { isIP } from 'node:net';
import type { LookupFunction } from 'node:net';
import ipaddr from 'ipaddr.js';
import { isLocalHost } from './redirect-urls.ts';

const TIMEOUT_MS = 5_000;
const MAX_BYTES = 64_000;

export function isDocumentUrl(value: string, acceptsLocal: boolean): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const { protocol, hostname, pathname, username, password, hash, href } = new URL(value);
  const isPlain = username === '' && password === '' && hash === '' && pathname !== '/' && href === value;
  return isPlain && (protocol === 'https:' || (acceptsLocal && protocol === 'http:' && isLocalHost(hostname)));
}

export function fetchAppDocument(value: string, acceptsLocal: boolean): Promise<unknown> {
  const url = new URL(value);
  const mayBeLocal = acceptsLocal && isLocalHost(url.hostname);
  const address = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(address) !== 0 && !mayBeLocal && !isPublic(address)) {
    return Promise.reject(new Error('the address is not public'));
  }
  return new Promise((resolve, reject) => {
    const options = {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      agent: false,
      ...(mayBeLocal ? {} : { lookup: publicLookup }),
    } as const;
    const receive = (answer: http.IncomingMessage) => {
      if (answer.statusCode !== 200) {
        answer.destroy();
        reject(new Error(`the server answered with ${answer.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      answer.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          answer.destroy();
          reject(new Error('the document is too large'));
          return;
        }
        chunks.push(chunk);
      });
      answer.on('error', reject);
      answer.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (error) {
          reject(error);
        }
      });
    };
    (url.protocol === 'https:' ? https.get(url, options, receive) : http.get(url, options, receive)).on('error', reject);
  });
}

const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
    const [first] = addresses ?? [];
    if (error || !first) {
      callback(error ?? new Error('the address was not found'), '');
      return;
    }
    if (!addresses.every(({ address }) => isPublic(address))) {
      callback(new Error('the address is not public'), '');
      return;
    }
    if (options.all) {
      callback(null, addresses);
    } else {
      callback(null, first.address, first.family);
    }
  });
};

function isPublic(address: string): boolean {
  return ipaddr.process(address).range() === 'unicast';
}
