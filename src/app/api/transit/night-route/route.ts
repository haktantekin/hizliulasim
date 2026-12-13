import { createTransitRouteHandler } from '../route/handler.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = createTransitRouteHandler({ night: true });
