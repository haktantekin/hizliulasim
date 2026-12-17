import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDepartureBoard } from './read-departure-board.ts';

const pending = { stops: [{ name: 'Çengelköy' }], pending: true };
const final = { stops: [{ name: 'Çengelköy', cancelled: true }] };
function streamed(...rows: unknown[]) {
  const text = rows.map(row => JSON.stringify(row)).join('\r\n');
  return new Response(new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(text)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } });
}

test('a Turkish preview across byte boundaries is superseded by the checked board', async () => {
  const messages: unknown[] = [];
  const data = await readDepartureBoard(streamed(pending, final), p => messages.push(p));
  assert.deepEqual(messages, [pending]);
  assert.deepEqual(data, final);
});

test('a missing cancellation check or interrupted response never marks a preview final', async () => {
  for (const rows of [[pending], [pending, pending], [pending, { error: 'failed' }], []]) {
    await assert.rejects(readDepartureBoard(streamed(...rows), () => {}));
  }
});

test('a final-only stream and older JSON both work without any preview', async () => {
  for (const result of [streamed(final), Response.json(final)]) {
    assert.deepEqual(await readDepartureBoard(result, () => assert.fail()), final);
  }
});
