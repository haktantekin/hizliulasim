import { createLiveJourneyHandler } from './handler';
import { createMemoryLiveJourneyStorage, createWordPressLiveJourneyStorage, getLiveJourneySecret } from './storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const secret = getLiveJourneySecret();
const localOnly = process.env.NODE_ENV === 'development' && !secret;
const storage = secret ? createWordPressLiveJourneyStorage({ secret }) : localOnly ? createMemoryLiveJourneyStorage() : undefined;
const handleLiveJourney = createLiveJourneyHandler({ storage, localOnly });

export const GET = handleLiveJourney;
export const POST = handleLiveJourney;
export const PUT = handleLiveJourney;
export const DELETE = handleLiveJourney;
