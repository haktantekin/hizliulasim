import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import nextConstants from 'next/constants.js';
import nextConfigLoader from 'next/dist/server/config.js';
import nextRequestLogger from 'next/dist/server/dev/log-requests.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const config = await nextConfigLoader.default(nextConstants.PHASE_DEVELOPMENT_SERVER, root, { silent: true });

test('hides shared planner query data while keeping the coordinate-free route API visible', () => {
  const shouldIgnore = (url) => nextRequestLogger.ignoreLoggingIncomingRequests({ url }, config.logging);

  assert.equal(shouldIgnore('/yol-tarifi?o=41,29&d=41.1,29'), true);
  assert.equal(shouldIgnore('/yol-tarifi/?d=41.1%2C29'), true);
  assert.equal(shouldIgnore('/yol-tarifi?_rsc=x&o=41,29'), true);
  assert.equal(shouldIgnore('/api/transit/route'), false);
  assert.equal(shouldIgnore('/yol-tarifi'), false);
  assert.equal(shouldIgnore('/yol-tarifi-ornegi?o=41,29'), false);
  assert.equal(shouldIgnore('/yol-tarifi/detay?o=41,29'), false);
  assert.equal(shouldIgnore('/arama?q=otobus'), false);
});

test('keeps shared route details out of browser referrers', async () => {
  const rules = await config.headers();
  const referrerPolicy = (path) => rules.find(({ source }) => source === path)
    ?.headers.find(({ key }) => key.toLowerCase() === 'referrer-policy')?.value;

  assert.equal(referrerPolicy('/yol-tarifi'), 'strict-origin');
  assert.equal(referrerPolicy('/canli-yolculuk'), 'no-referrer');
});
