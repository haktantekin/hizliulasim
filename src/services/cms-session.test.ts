import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCmsProfile, readRefreshResponse } from './cms-session.ts';

test('a gateway page is neither a session nor proof of expiry', async () => {
  for (const status of [200, 403, 503]) {
    const html = () => new Response('<title>Checking your browser</title>', {
      headers: { 'content-type': 'text/html' }, status,
    });
    assert.equal((await readCmsProfile('https://cms.example', 'sample', async () => html())).status, 503);
    assert.equal(await readRefreshResponse(html()), null);
  }
  assert.equal((await readCmsProfile('https://cms.example', 'sample', async () => Response.json({}))).status, 503);
  assert.equal(await readRefreshResponse(Response.json({}, { status: 503 })), null);
});

test('WordPress profile, expiry and refresh responses remain distinct', async () => {
  const profile = { user: { id: 7 }, favorites: { stops: [] } };
  const tokens = { access_token: 'sample', refresh_token: 'sample-refresh', expires_in: 60 };
  const expired = () => Response.json({ code: 'jwt_expired' }, { status: 401 });
  assert.deepEqual(await readCmsProfile('https://cms.example', 'sample', async () => Response.json(profile)),
    { status: 200, data: profile });
  assert.equal((await readCmsProfile('https://cms.example', 'sample', async () => expired())).status, 401);
  assert.deepEqual(await readRefreshResponse(expired()), { expired: true });
  assert.deepEqual(await readRefreshResponse(Response.json({ tokens })), { expired: false, tokens });
});
