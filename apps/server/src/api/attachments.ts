import type { Context } from 'hono';
import { ProviderError } from '../providers/port.ts';
import type { StoredAttachment } from '../providers/port.ts';
import type { Member } from '../sync/index.ts';

const SHOWN_TYPE = /^image\/(png|jpeg|gif|webp|avif)$/;
const DOWNLOAD_TYPE = 'application/octet-stream';

export async function attachmentAnswer(context: Context, members: readonly Member[], id: string): Promise<Response> {
  const attachment = await findAttachment(members, id);
  if (!attachment) {
    return context.notFound();
  }
  if (attachment.kind === 'link') {
    return context.redirect(attachment.url);
  }
  const { content, name, type } = attachment;
  const isShown = SHOWN_TYPE.test(type);
  return context.body(content.stream(), 200, {
    'content-type': isShown ? type : DOWNLOAD_TYPE,
    'content-length': String(content.size),
    'content-disposition': `${isShown ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    'cache-control': 'private, max-age=31536000, immutable',
  });
}

async function findAttachment(members: readonly Member[], id: string): Promise<StoredAttachment | null> {
  let failure: unknown = null;
  for (const { connection } of members) {
    try {
      const attachment = await connection.attachment(id);
      if (attachment) {
        return attachment;
      }
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
      failure = error.failure === 'unavailable' ? error : failure;
    }
  }
  if (failure !== null) {
    throw failure;
  }
  return null;
}
