import assert from 'node:assert/strict';
import test from 'node:test';
import { requestCurrentPosition } from './browserGeolocation.ts';

const position = { coords: { latitude: 41.03, longitude: 28.98 } } as GeolocationPosition;
const options = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 };
const unexpectedResult = () => assert.fail('unexpected geolocation result');

function fixture() {
  const attempts: Array<{ success: PositionCallback; failure: PositionErrorCallback; options?: PositionOptions }> = [];
  const geolocation: Pick<Geolocation, 'getCurrentPosition'> = {
    getCurrentPosition(success, failure, options) {
      assert.ok(failure);
      attempts.push({ success, failure, options });
    },
  };
  const error = (code: number): GeolocationPositionError => ({
    code, message: 'location error', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3,
  });
  return { attempts, geolocation, error };
}

test('uses the requested options and reports a successful first fix', () => {
  const { attempts, geolocation } = fixture();
  const locations: GeolocationPosition[] = [];
  requestCurrentPosition(geolocation, (result) => locations.push(result), unexpectedResult, options);
  assert.deepEqual(attempts[0].options, options);
  attempts[0].success(position);
  assert.deepEqual(locations, [position]);
  assert.equal(attempts.length, 1);
});

test('does not retry a declined permission', () => {
  const { attempts, geolocation, error } = fixture();
  const codes: number[] = [];
  requestCurrentPosition(geolocation, unexpectedResult, (failure) => codes.push(failure.code), options);
  attempts[0].failure(error(1));
  assert.deepEqual(codes, [1]);
  assert.equal(attempts.length, 1);
});

test('recovers from a timeout using a single relaxed request', () => {
  const { attempts, geolocation, error } = fixture();
  const locations: GeolocationPosition[] = [];
  requestCurrentPosition(geolocation, (result) => locations.push(result), unexpectedResult, options);
  attempts[0].failure(error(3));
  assert.deepEqual(attempts[1].options, { enableHighAccuracy: false, timeout: 20_000, maximumAge: 60_000 });
  attempts[1].success(position);
  assert.deepEqual(locations, [position]);
  assert.equal(attempts.length, 2);
});

test('reports the final error if the provider still cannot locate the device', () => {
  const { attempts, geolocation, error } = fixture();
  const codes: number[] = [];
  requestCurrentPosition(geolocation, unexpectedResult, (failure) => codes.push(failure.code), options);
  attempts[0].failure(error(2));
  attempts[1].failure(error(3));
  assert.deepEqual(codes, [3]);
  assert.equal(attempts.length, 2);
});

test('ignores obsolete first attempts and retry results', () => {
  const { attempts, geolocation, error } = fixture();
  let current = true;
  requestCurrentPosition(geolocation, unexpectedResult, unexpectedResult, options, () => current);
  attempts[0].failure(error(3));
  current = false;
  attempts[1].success(position);
  attempts[1].failure(error(3));
  assert.equal(attempts.length, 2);

  current = true;
  requestCurrentPosition(geolocation, unexpectedResult, unexpectedResult, options, () => current);
  current = false;
  attempts[2].failure(error(3));
  assert.equal(attempts.length, 3);
});
