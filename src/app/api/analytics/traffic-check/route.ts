import { checkBotId } from 'botid/server';
import { createTrafficCheckPost } from './handler';

export const POST = createTrafficCheckPost({ checkBotId });
