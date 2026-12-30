import { createHmac, timingSafeEqual } from 'node:crypto';
import type { WebhookAnswer, WebhookDelivery } from '../port.ts';

export function receiveAsanaWebhook({ header, body, secret }: WebhookDelivery): WebhookAnswer {
  const offeredSecret = header('x-hook-secret');
  if (offeredSecret !== undefined && secret === null) {
    return { status: 200, headers: { 'x-hook-secret': offeredSecret }, secret: offeredSecret, changed: false };
  }
  if (secret === null || !isSignedWith(secret, body, header('x-hook-signature') ?? '')) {
    return { status: 401, headers: {}, secret, changed: false };
  }
  return { status: 200, headers: {}, secret, changed: true };
}

function isSignedWith(secret: string, body: string, signature: string): boolean {
  const expected = createHmac('sha256', secret).update(body).digest();
  const actual = Buffer.from(signature, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
