import type { PushSubscription } from 'web-push';
import { approachMessage, inAlertWindow, matchApproaches, validStopRule, type ArrivalTrack, type LiveBoard, type StopRule } from '../lib/transit/stop-alerts.ts';
import { validPush } from './stop-alerts.ts';

export type AlertJob = {
  id: number; rule: StopRule; tracks: ArrivalTrack[]; subscription: PushSubscription; name: string;
};
type Dependencies = {
  load: (stopCode: string, limit: number) => Promise<LiveBoard>;
  send: (sub: PushSubscription, message: ReturnType<typeof approachMessage>, ttl: number) => Promise<unknown>;
  now?: () => number;
};
type Result = { id: number; tracks?: ArrivalTrack[]; remove?: boolean; expired?: boolean };

export async function dispatchStopAlerts(jobs: AlertJob[], { load, send, now = Date.now }: Dependencies) {
  const boards = new Map<string, Promise<LiveBoard>>();
  const results: Result[] = [];
  const deadline = now() + 35000;
  let sent = 0;
  let failed = 0;
  let cursor = 0;
  async function run() {
    while (cursor < jobs.length && now() < deadline) {
      const { id, name, subscription, rule, tracks } = jobs[cursor++];
      if (!validStopRule(rule) || !validPush(subscription)) {
        results.push({ id, remove: true });
        continue;
      }
      if (!inAlertWindow(rule, now())) continue;
      try {
        let board = boards.get(rule.stopCode);
        if (!board) {
          board = load(rule.stopCode, Infinity);
          boards.set(rule.stopCode, board);
        }
        const match = matchApproaches(rule, await board, tracks, now());
        if (!match) continue;
        const result: Result = { id, tracks: match.tracks };
        for (const row of match.due) {
          const time = now();
          const ttl = Math.min(60, Math.floor((row.eta - time) / 1000));
          if (time >= deadline || !inAlertWindow(rule, time)) break;
          if (ttl <= 0) continue;
          try {
            await send(subscription, approachMessage(rule, name, row, time), ttl);
            row.sent = true;
            sent++;
            if (!rule.weekdays) result.remove = true;
          } catch (error) {
            const status = (error as { statusCode?: number })?.statusCode;
            failed++;
            if (status === 404 || status === 410) {
              result.expired = true;
              break;
            }
          }
        }
        results.push(result);
      } catch {
        // Leave both the rule and its previous matches intact when İETT is unavailable.
        failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs.length, 10) }, run));
  return { results, stats: { stops: boards.size, sent, failed, deferred: jobs.length - cursor } };
}
