import { createReportHandler } from './handler.ts';
import { join } from 'node:path';
import { onWalkServer, walkRoot } from '../../../../lib/transit/walk-storage.ts';

export const runtime = 'nodejs';

const saveReport = createReportHandler(join(walkRoot, 'pending'), onWalkServer);

export function POST(request: Request) {
  if (!onWalkServer && process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 });
  return saveReport(request);
}
