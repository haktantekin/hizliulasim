import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { createReportHandler } from './handler.ts';
import { previewScope } from '../../../../lib/transit/walk-storage.ts';
import { decisionIndex } from '../../../../lib/transit/walk-decisions.ts';

const sample = {
  id: 'cc6f908e-46b2-416a-a981-6e23aac196ac',
  coordinate: [41.034394, 29.17496], street: 'İsimsiz yaya bağlantısı', profile: 'stroller',
  sidewalk: 'unknown', ramp: 'damaged', note: 'Park girişi',
};

function send(data: unknown, headers = {}) {
  return new Request('http://localhost:4387/api/transit/walk-reports', {
    method: 'POST', body: JSON.stringify(data),
    headers: { host: '127.0.0.1:4387', origin: 'http://127.0.0.1:4387', 'content-type': 'application/json', ...headers },
  });
}

async function setup(t: TestContext) {
  const dir = await mkdtemp(resolve(tmpdir(), 'hu-walk-report-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return { dir, save: createReportHandler(dir) };
}

test('only the selected point and observation are queued, never a verification or the itinerary', async t => {
  const { dir, save } = await setup(t);
  const response = await save(send({ ...sample, verified: true, status: 'approved', origin: [41, 29], steps: [1, 2] }));
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { saved: true });
  const item = JSON.parse(await readFile(resolve(dir, sample.id + '.json'), 'utf8'));
  assert.equal(item.status, 'pending');
  assert.deepEqual(item.report, sample);
  assert.ok(Number.isFinite(Date.parse(item.receivedAt)));
  assert.equal((await save(send(sample))).status, 200);
  assert.equal((await save(send({ ...sample, ramp: 'present' }))).status, 409);
  assert.equal((await save(send(sample))).status, 200);
  assert.deepEqual(await readdir(dir), [sample.id + '.json']);
});

test('sidewalk-only reports are allowed for wheelchair users', async t => {
  const { save } = await setup(t);
  const response = await save(send({ ...sample, profile: 'wheelchair', sidewalk: 'interrupted', ramp: 'unknown', note: '' }));
  assert.equal(response.status, 201);
});

test('live inbox checks the real site, rate limits submissions and isolates approved trials', async t => {
  t.mock.method(Date, 'now', () => 1000000);
  const { dir } = await setup(t);
  const save = createReportHandler(dir, true);
  const headers = { host: 'hizliulasim.com', origin: 'https://hizliulasim.com', 'sec-fetch-site': 'same-origin' };
  assert.equal((await save(send(sample))).status, 403);
  assert.equal((await save(send(sample, { ...headers, origin: 'https://elsewhere.example' }))).status, 403);
  const token = 'ab'.repeat(32);
  const req = send(sample, { ...headers, 'x-hu-walk-preview': token });
  assert.equal((await save(req)).status, 201);
  const entry = JSON.parse(await readFile(resolve(dir, sample.id + '.json'), 'utf8'));
  assert.equal(entry.scope, previewScope(req));
  assert.notEqual(entry.scope, token);
  const decisions = { a: { ...entry.report, status: 'approved', scope: entry.scope } };
  assert.equal(decisionIndex(decisions), undefined);
  assert.equal(decisionIndex(decisions, 'other'), undefined);
  assert.equal(decisionIndex(decisions, previewScope(req))?.size, 1);
  assert.equal((await save(send(sample, headers))).status, 409);
  const ordinary = { ...sample, id: sample.id.replace(/^c/, 'd'), scope: entry.scope };
  assert.equal((await save(send(ordinary, headers))).status, 201);
  assert.equal(JSON.parse(await readFile(resolve(dir, ordinary.id + '.json'), 'utf8')).scope, undefined);
  for (let i = 3; i < 8; i++) assert.equal((await save(send(ordinary, headers))).status, 200);
  assert.equal((await save(send(ordinary, headers))).status, 429);
});

test('does not persist unknown answers, invalid points, unsupported values or cross-site requests', async t => {
  const { dir, save } = await setup(t);
  for (const invalid of [
    { ramp: 'unknown' }, { ramp: true }, { sidewalk: 'constructor' }, { profile: 'cycling' },
    { id: '../file' }, { coordinate: [29, 41] }, { coordinate: [41, '29'] }, { coordinate: [41, 29, 0] },
    { street: ' ' }, { note: 'a'.repeat(241) },
  ]) assert.equal((await save(send({ ...sample, ...invalid }))).status, 400);
  for (const headers of [
    { origin: 'https://example.org' }, { 'sec-fetch-site': 'cross-site' }, { host: 'example.org', origin: 'http://example.org' },
  ]) assert.equal((await save(send(sample, headers))).status, 403);
  assert.equal((await save(send(sample, { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await save(send({ ...sample, extra: 'ü'.repeat(2400) }))).status, 413);
  assert.deepEqual(await readdir(dir), []);
});
