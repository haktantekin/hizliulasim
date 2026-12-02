import type { NextRequest } from 'next/server';
import { createSavedTransitHandlers } from './handler';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const handlers = createSavedTransitHandlers();

export function GET(request: NextRequest) {
  return handlers.get(request, request.cookies.get('auth_token')?.value);
}

export function POST(request: NextRequest) {
  return handlers.post(request, request.cookies.get('auth_token')?.value);
}
