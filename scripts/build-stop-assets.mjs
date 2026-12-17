import { createHash } from 'node:crypto';
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mib = 1024 ** 2;
const digestPattern = /^[a-f0-9]{64}$/u;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const decode = bytes => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

async function download(fetcher, url, limit, signal) {
  const response = await fetcher(url, {
    redirect: 'error', signal, headers: { 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache' },
  });
  if (!response.ok || !response.body || (response.headers.get('content-encoding') ?? 'identity') !== 'identity'
      || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('Asset unavailable');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > limit) throw new Error('Asset too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

// Only immutable, digest-named bytes go into the server bundle. The runtime still reads
// current.json from the origin and performs its full manifest and shard validation.
export async function prepareStopAssets({ root, env, fetcher = fetch }) {
  const folder = join(root, 'build', 'stop-assets');
  await mkdir(folder, { recursive: true });
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isFile() && /^[a-f0-9]{64}\.bin$/u.test(entry.name)) await unlink(join(folder, entry.name));
  }
  async function prepare(endpoint, file, manifestLimit, fileLimit) {
    if (!endpoint) return;
    const base = new URL(endpoint.trim());
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) return;
    if (!base.pathname.endsWith('/')) base.pathname += '/';
    const signal = AbortSignal.timeout(18_000);
    const read = (path, limit) => download(fetcher, new URL(path, base), limit, signal);
    const pointer = decode(await read('current.json', 4096));
    const { version, manifestSha256 } = pointer;
    if (Object.keys(pointer).length !== 2 || typeof version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(version)
        || typeof manifestSha256 !== 'string' || !digestPattern.test(manifestSha256)) return;
    const prefix = 'versions/' + version + '/';
    const bytes = await read(prefix + 'manifest.json', manifestLimit);
    if (digest(bytes) !== manifestSha256) return;
    const manifest = decode(bytes);
    if (manifest.version !== version) return;
    const metadata = manifest.files?.[file];
    if (!Number.isSafeInteger(metadata?.bytes) || metadata.bytes <= 0 || metadata.bytes > fileLimit
        || typeof metadata.sha256 !== 'string' || !digestPattern.test(metadata.sha256)) return;
    await writeFile(join(folder, manifestSha256 + '.bin'), bytes, { flag: 'wx' });
    const asset = await read(prefix + file, metadata.bytes);
    if (asset.length !== metadata.bytes || digest(asset) !== metadata.sha256) return;
    await writeFile(join(folder, metadata.sha256 + '.bin'), asset, { flag: 'wx' });
  }
  await Promise.allSettled([
    prepare(env.IETT_STATIC_BASE_URL, 'directory.json.gz', 16 * mib, 16 * mib),
    prepare(env.TRANSIT_DATA_BASE_URL, 'content-links.json.gz', 12 * mib, 24 * mib),
  ]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { default: nextEnv } = await import('@next/env');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const { combinedEnv } = nextEnv.loadEnvConfig(root, false, { info() {}, error() {} });
  await prepareStopAssets({ root, env: combinedEnv });
}
