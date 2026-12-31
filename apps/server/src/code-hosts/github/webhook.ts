import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { CodeHostNews } from '../port.ts';

const payloadSchema = z.object({
  repository: z.object({ node_id: z.string() }).optional(),
  pull_request: z.object({ node_id: z.string() }).optional(),
  issue: z.object({ node_id: z.string(), pull_request: z.unknown() }).optional(),
  check_suite: z.object({ head_sha: z.string() }).optional(),
  sha: z.string().optional(),
});

export function readGitHubWebhook(secret: string | null, header: (name: string) => string | undefined, body: string): CodeHostNews | null {
  if (secret === null || !isSignedWith(secret, body, header('x-hub-signature-256') ?? '')) {
    return null;
  }
  const { repository, pull_request: pullRequest, issue, check_suite: checks, sha } = payloadSchema.parse(JSON.parse(body));
  const discussed = issue?.pull_request === undefined ? undefined : issue.node_id;
  return {
    accessChanged: header('x-github-event')?.startsWith('installation') === true,
    repositoryId: repository?.node_id ?? null,
    pullRequestIds: [pullRequest?.node_id, discussed].filter((id) => id !== undefined),
    commits: [checks?.head_sha, sha].filter((commit) => commit !== undefined),
  };
}

function isSignedWith(secret: string, body: string, signature: string): boolean {
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const actual = Buffer.from(signature);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
