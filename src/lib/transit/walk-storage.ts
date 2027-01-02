import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { reviewFile } from './mobility-reviews.ts';

// Only the app service can create inbox files. Only WordPress can replace
// moderation decisions. Neither directory is inside a deploy or public/.
export const onWalkServer = process.env.HU_BUILD_ON_VDS === '1';
export const walkRoot = onWalkServer ? '/var/lib/hu-walk' : '.tmp/walk-reports';
export const decisionsFile = onWalkServer
  ? join(walkRoot, 'moderation/decisions.json') : join(walkRoot, 'decisions.json');
export const activeReview = onWalkServer ? join(walkRoot, 'graph/current.json') : reviewFile;

// An isolated test observation also requires approval. Its decision only
// supplements public decisions for a client holding the same random token.
export function previewScope(request?: Request) {
  const token = request?.headers.get('x-hu-walk-preview');
  if (!token) return;
  if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid walk preview');
  return createHash('sha256').update(token).digest('hex');
}
