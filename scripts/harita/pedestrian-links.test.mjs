import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidateStreet, pedestrianAnchor, pedestrianLinks } from './pedestrian-links.mjs';

test('do not promote signals or use a restricted, separate or high speed road as a sidewalk', () => {
  const street = { name: 'Örnek Caddesi', highway: 'secondary' };
  assert.equal(candidateStreet(street), true);
  for (const tags of [
    { highway: 'primary_link' }, { highway: 'construction' }, { maxspeed: '70' }, { maxspeed: '90' },
    { maxspeed: '60 mph' }, { access: 'private' }, { foot: 'no' }, { foot: 'use_sidepath' },
    { 'sidewalk:left': 'separate' }, { sidewalk: 'no' }, { sidewalk: 'separate' },
    { bridge: 'yes' }, { tunnel: 'yes' }, { motorroad: 'yes' }, { junction: 'roundabout' },
    { name: 'D-100 Kuzey Yanyolu' }, { name: 'O-2' }, { ref: 'D100' },
  ]) assert.equal(candidateStreet({ ...street, ...tags }), false, JSON.stringify(tags));
  assert.equal(pedestrianAnchor({ highway: 'traffic_signals' }), false);
  assert.equal(pedestrianAnchor({ highway: 'crossing', crossing: 'no' }), false);
  assert.equal(pedestrianAnchor({ highway: 'crossing', crossing: 'marked' }), true);
});

test('retain actual bends and anchor, never jump a gap or join a side street in the middle', () => {
  const a = { connected: true }, b = {}, c = { anchor: true };
  const ab = { id: 1, length: 45, name: 'A', from: a, to: b };
  const bc = { id: 2, length: 70, name: 'A', from: b, to: c };
  const graph = new Map([[a, [ab]], [b, [{ ...ab, from: b, to: a }, bc]], [c, [{ ...bc, from: c, to: b }]]]);
  assert.deepEqual([...pedestrianLinks(graph)], [[ab, bc]]);
  c.anchor = false;
  assert.deepEqual([...pedestrianLinks(graph)], []);
  c.anchor = true;
  ab.length = 160;
  graph.get(b)[0].length = 160;
  assert.deepEqual([...pedestrianLinks(graph)], []);
  graph.set(b, []);
  assert.deepEqual([...pedestrianLinks(graph)], []);
});
