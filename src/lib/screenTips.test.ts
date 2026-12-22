import assert from 'node:assert/strict';
import test from 'node:test';
import { homeTipBounds, placeTip, seenKey, tipSteps, tours } from './screenTips.ts';

test('scrolling to directions starts there while help still includes search', () => {
  assert.deepEqual(tipSteps('home', true).map(step => step.target), ['destination', 'nearby', 'tabs']);
  assert.equal(tipSteps('home', false), tours.home.steps);
  assert.equal(tipSteps('planner', true), tours.planner.steps);
  assert.equal(tipSteps('planner', false), tours.planner.steps);
});

test('home tips leave the download banner and bottom navigation clear', () => {
  assert.deepEqual(homeTipBounds(667, 52), { top: 66, bottom: 579 });
  assert.deepEqual(homeTipBounds(844, 0), { top: 14, bottom: 756 });
});

test('home and planner have independent first visits and replay from their first target', () => {
  assert.notEqual(seenKey('home'), seenKey('planner'));
  assert.deepEqual(tours.home.steps.map(step => step.target), ['search', 'destination', 'nearby', 'tabs']);
  assert.deepEqual(tours.planner.steps.map(step => step.target), ['locations', 'options', 'filters', 'submit']);
});

test('small phones keep expanded choices and the map filters clear of the instructions', () => {
  for (const height of [568, 640, 667, 844]) {
    for (const [top, bottom] of [[64, 314], [279, 429], [height - 66, height - 8]]) {
      const card = placeTip(top, bottom, height, 233);
      assert.notEqual(card.side, 'center');
      const end = card.top + Math.min(card.maxHeight, 233);
      assert.ok(card.top >= 12 && end <= height - 12);
      assert.ok(card.top > bottom || end < top);
    }
  }
});

test('a missing or oversized target falls back to a scrollable card in the viewport', () => {
  for (const [top, bottom] of [[-1, 0], [84, 287], [187, 610]]) {
    const card = placeTip(top, bottom, 320, 380);
    assert.equal(card.side, 'center');
    assert.equal(card.top + card.maxHeight, 308);
  }
});
