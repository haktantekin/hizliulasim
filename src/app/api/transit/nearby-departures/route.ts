import { createNearbyDeparturesHandler } from './handler.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createNearbyDeparturesHandler();
