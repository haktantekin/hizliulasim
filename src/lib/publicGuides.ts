import { readFile } from 'node:fs/promises';
import { gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import path from 'node:path';
import { archiveSnapshot } from './archiveSnapshot.ts';
import { isWPPostDetailArray, toArticle } from '../services/wordpress.ts';

const index = new Map(archiveSnapshot.posts.filter(p => p.url.startsWith('/ulasim-rehberi/'))
  .map(p => [p.url.split('/').at(-1)!, p]));
const inflate = promisify(gunzip);
const week = 7 * 24 * 3600 * 1000;

async function readGuides() {
  const raw = await readFile(path.join(process.cwd(), 'src/data/public-guides.json.gz'));
  const snapshot: { checkedAt: string; posts: unknown } = JSON.parse((await inflate(raw)).toString('utf8'));
  if (!isWPPostDetailArray(snapshot.posts) || !snapshot.posts.every(item =>
    'status' in item && item.status === 'publish')) throw new Error('Invalid public guides');
  return {
    checkedAt: Date.parse(snapshot.checkedAt),
    posts: new Map(snapshot.posts.map(post => [post.slug, post])),
  };
}

let saved: ReturnType<typeof readGuides> | undefined;

export async function savedGuide(slug: string, now = Date.now()) {
  const entry = index.get(slug);
  if (!entry) return null;
  const { checkedAt, posts } = await (saved ??= readGuides());
  const post = posts.get(slug);
  if (!Number.isFinite(checkedAt) || now < checkedAt - 300_000 || now - checkedAt > week ||
      !post || post.id !== entry.id || post.content.protected !== false ||
      post.modified_gmt + 'Z' !== entry.modified || !post.categories.includes(37)) return null;
  return toArticle(post);
}

// An authoritative empty result must stay empty. Only an unavailable CMS may use the saved copy.
export async function articleWithBackup<T>(slug: string, read: (slug: string) => Promise<T | null>) {
  try {
    return await read(slug);
  } catch (error) {
    const fallback = await savedGuide(slug);
    if (!fallback) throw error;
    return fallback;
  }
}
