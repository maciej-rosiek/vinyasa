import { HOME, focusSchema } from '@vinyasa/core';
import type { LiveMessage } from '@vinyasa/core';
import { parse } from 'hono/utils/cookie';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import type { Reader, SyncEngine } from '../sync/index.ts';
import { isSameOrigin } from './origin.ts';
import { SESSION_COOKIE } from './sign-in.ts';

const LIVE_PATH = '/api/live';
const PING_MS = 25_000;
const COALESCE_MS = 30;
const MAX_MESSAGE_BYTES = 16_384;

export interface LiveOptions {
  engine: SyncEngine;
  ownOrigin: string;
  readerFor(token: string | undefined, workspaceKey: string): Promise<Reader | null>;
}

export function serveLive(server: Server, { engine, ownOrigin, readerFor }: LiveOptions): { close(): void } {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  async function accept(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const { pathname, searchParams } = new URL(request.url ?? '', ownOrigin);
    const isAllowed = pathname === LIVE_PATH && isSameOrigin(request.headers.origin, request.headers.host, ownOrigin);
    const sessionToken = parse(request.headers.cookie ?? '')[SESSION_COOKIE];
    const member = isAllowed ? await readerFor(sessionToken, searchParams.get('workspace') ?? HOME) : null;
    if (!member) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(request, socket, head, (webSocket) => connect(engine, member, webSocket));
  }

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => socket.destroy());
    accept(request, socket, head).catch((error: unknown) => {
      console.error(error);
      socket.destroy();
    });
  });

  return {
    close() {
      sockets.clients.forEach((client) => client.terminate());
      sockets.close();
    },
  };
}

function connect(engine: SyncEngine, member: Reader, socket: WebSocket): void {
  let isAlive = true;
  let announcement: NodeJS.Timeout | undefined;
  const send = (message: LiveMessage) => socket.send(JSON.stringify(message));

  const presence = engine.join(member, {
    changed: () => {
      announcement ??= setTimeout(() => {
        announcement = undefined;
        send({ type: 'changed' });
      }, COALESCE_MS);
    },
    sessionChanged: () => send({ type: 'sessionChanged' }),
    signedOut: () => {
      send({ type: 'signedOut' });
      socket.close();
    },
  });

  const heartbeat = setInterval(() => {
    if (!isAlive) {
      socket.terminate();
      return;
    }
    isAlive = false;
    socket.ping();
  }, PING_MS);

  socket.on('pong', () => {
    isAlive = true;
  });
  socket.on('message', (content) => {
    const focus = focusSchema.safeParse(parseMessage(content.toString()));
    if (focus.success) {
      presence.focus(focus.data);
    }
  });
  socket.on('error', () => socket.terminate());
  socket.on('close', () => {
    clearInterval(heartbeat);
    clearTimeout(announcement);
    presence.leave();
  });
}

function parseMessage(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
