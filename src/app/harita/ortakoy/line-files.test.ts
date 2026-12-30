import assert from 'node:assert/strict';
import test from 'node:test';
import { lineFile, startLineFiles } from './line-files.ts';

test('starts only a valid plan and the preferred road once, before the scene mounts', async (t) => {
  const fetches = t.mock.method(globalThis, 'fetch', async (url: string) => Response.json({ url }));
  const { signal } = new AbortController();
  startLineFiles('/v1', '../500T', 'G');
  assert.equal(fetches.mock.callCount(), 0);
  startLineFiles('/v1', '500T', 'D');
  startLineFiles('/v1', '500T', 'D');
  assert.equal(fetches.mock.callCount(), 2);
  for (const path of ['/v1/routes/500T.json', '/v1/roads/500T_G_D0.json']) {
    assert.deepEqual(await (await lineFile(path, signal)).json(), { url: path });
  }
  assert.equal(fetches.mock.callCount(), 2);
  await lineFile('/v2/routes/500T.json', signal);
  assert.equal(fetches.mock.callCount(), 3);
});

test('a direction change keeps the parent plan and cancels only the wrong road', async (t) => {
  const fetches = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  const controller = new AbortController();
  startLineFiles('/v1', '19V-1', 'G');
  startLineFiles('/v1', '19V-1', 'D');
  assert.equal(fetches.mock.callCount(), 3);
  const [plan, old, current] = fetches.mock.calls;
  assert.equal(plan.arguments[0], '/v1/routes/19V.json');
  assert.equal(old.arguments[1]?.signal?.aborted, true);
  assert.equal(plan.arguments[1]?.signal?.aborted, false);
  await lineFile('/v1/routes/19V.json', controller.signal);
  await lineFile('/v1/roads/19V-1_G_D0.json', controller.signal);
  assert.equal(fetches.mock.callCount(), 3);
  controller.abort();
  assert.equal(current.arguments[1]?.signal?.aborted, true);
});

test('without a direction no road is guessed and a lost connection can be retried', async (t) => {
  const fetches = t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  fetches.mock.mockImplementationOnce(async () => { throw Error('offline'); });
  const { signal } = new AbortController();
  startLineFiles('/v1', '89M');
  assert.equal(fetches.mock.callCount(), 1);
  assert.ok((await lineFile('/v1/routes/89M.json', signal)).ok);
  assert.equal(fetches.mock.callCount(), 2);
});
