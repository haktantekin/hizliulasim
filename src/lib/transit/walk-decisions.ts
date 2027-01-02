import { readFile } from 'node:fs/promises';
import { parseWalkPoint, type WalkPoint, type WalkDecisions } from './walk-report.ts';

// The person submitting the observation selected one profile. A physical
// obstruction at the point applies to both. Conflicting reports fail closed.
export function decisionIndex(input: unknown, scope?: string): WalkDecisions | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid walk decisions');
  const points = new Map<string, WalkPoint[]>();
  for (const record of Object.values(input)) {
    if (record?.status === 'rejected' || record?.status === 'pending') continue;
    if (record?.status !== 'approved') throw Error('Invalid walk decision');
    if (record.scope !== undefined && (!scope || record.scope !== scope)) continue;
    const point = parseWalkPoint(record);
    if (!point) throw Error('Invalid walk point');
    const key = point.street.normalize('NFC');
    const entries = points.get(key) ?? [];
    entries.push(point);
    points.set(key, entries);
  }
  return points.size ? points : undefined;
}

export async function readDecisions(path: string, scope?: string) {
  try {
    return decisionIndex(JSON.parse(await readFile(path, 'utf8')), scope);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
}
