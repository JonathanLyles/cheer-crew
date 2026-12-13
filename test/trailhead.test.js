// Trailhead lookup tests. Every request is answered by a stub, so these run offline,
// and the timeout is checked on a fake clock.
import { describe, test, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readProfile, isHandle, UPSTREAM, TIMEOUT_MS } from '../src/trailhead.js';

const jsonReply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const publicProfile = (fields = {}) => ({
  data: {
    profile: {
      __typename: 'PublicProfile',
      name: 'Ada Lovelace',
      credential: { certifications: [] },
      trailheadStats: { learnerStatusLevels: [] },
      ...fields,
    },
  },
});

// A server that never answers: settles only when the caller aborts
function hang(url, init = {}) {
  return new Promise((_, reject) => {
    const signal = init.signal;
    if (!signal) return;
    const fail = () => reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail);
  });
}

let calls = [];
function stubFetch(reply) {
  calls = [];
  mock.method(globalThis, 'fetch', async (input, init = {}) => {
    calls.push({ url: String(input), init });
    return reply(String(input), init);
  });
}

// True if the promise has settled once all pending callbacks have run
async function isSettled(promise) {
  let settled = false;
  promise.then(() => (settled = true), () => (settled = true));
  await new Promise((resolve) => setImmediate(resolve));
  return settled;
}

afterEach(() => mock.restoreAll());

describe('readProfile', () => {
  test('sends one POST with the handle as a variable', async () => {
    stubFetch(() => jsonReply(publicProfile()));
    await readProfile('ada');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, UPSTREAM);
    assert.equal(calls[0].init.method, 'POST');
    const body = JSON.parse(calls[0].init.body);
    assert.deepEqual(body.variables, { slug: 'ada' });
    assert.match(body.query, /certifications/);
    assert.match(body.query, /learnerStatusLevels/);
  });

  test('returns the name, certifications and completed Agentblazer levels', async () => {
    stubFetch(() =>
      jsonReply(
        publicProfile({
          credential: {
            certifications: [
              { title: 'Platform Developer I', dateCompleted: '2024-1-2' },
              { title: '  ', dateCompleted: '2024-1-3' },
              null,
            ],
          },
          trailheadStats: {
            learnerStatusLevels: [
              { title: 'Agentblazer Champion', level: 1, edition: '2025', completedAt: '2025-03-01T10:00:00Z' },
              { title: 'Agentblazer Innovator', level: 2, edition: '2025', completedAt: null },
            ],
          },
        }),
      ),
    );
    const result = await readProfile('ada');
    assert.deepEqual(result, {
      ok: true,
      handle: 'ada',
      name: 'Ada Lovelace',
      certs: [{ title: 'Platform Developer I', dateCompleted: '2024-1-2' }],
      agentblazer: [{ title: 'Agentblazer Champion', level: 1, edition: '2025', completedAt: '2025-03-01T10:00:00Z' }],
    });
  });

  test('uses the handle when the profile has no name', async () => {
    stubFetch(() => jsonReply(publicProfile({ name: null })));
    const result = await readProfile('ada');
    assert.equal(result.name, 'ada');
  });

  test('an unknown handle is a failure marked notFound', async () => {
    stubFetch(() => jsonReply({ errors: [{ message: 'profile could not be found', extensions: { code: 'NOT_FOUND' } }] }));
    const result = await readProfile('ada');
    assert.equal(result.ok, false);
    assert.equal(result.notFound, true);
  });

  test('a GraphQL error is a failure, even with partial data', async () => {
    stubFetch(() => jsonReply({ ...publicProfile(), errors: [{ message: 'Something broke' }] }));
    const result = await readProfile('ada');
    assert.deepEqual(result, { ok: false, handle: 'ada', error: 'Something broke' });
  });

  test('a private profile is a failure', async () => {
    stubFetch(() => jsonReply({ data: { profile: { __typename: 'PrivateProfile' } } }));
    const result = await readProfile('ada');
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Profile is not public');
  });

  test('a missing certification or Agentblazer list is a failure, not "nothing earned"', async () => {
    stubFetch(() => jsonReply(publicProfile({ credential: null })));
    assert.equal((await readProfile('ada')).ok, false);
    stubFetch(() => jsonReply(publicProfile({ trailheadStats: { learnerStatusLevels: null } })));
    assert.equal((await readProfile('ada')).ok, false);
  });

  test('a non-200 answer is a failure', async () => {
    stubFetch(() => jsonReply({}, 503));
    const result = await readProfile('ada');
    assert.deepEqual(result, { ok: false, handle: 'ada', error: 'Trailhead returned HTTP 503' });
  });

  test('a body that is not JSON is a failure', async () => {
    stubFetch(() => new Response('<html>oops</html>', { status: 200 }));
    assert.equal((await readProfile('ada')).ok, false);
  });

  test('a network error is a failure', async () => {
    stubFetch(() => {
      throw new TypeError('fetch failed');
    });
    assert.equal((await readProfile('ada')).ok, false);
  });

  test('gives up after the timeout and reports a failure', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    stubFetch(hang);
    const pending = readProfile('ada');
    t.mock.timers.tick(TIMEOUT_MS - 1);
    assert.equal(await isSettled(pending), false);
    t.mock.timers.tick(1);
    const result = await pending;
    assert.equal(result.ok, false);
  });
});

describe('isHandle', () => {
  test('accepts ordinary handles', () => {
    for (const h of ['ada', 'ada-lovelace', 'ada_l', 'a.b', 'A1']) assert.equal(isHandle(h), true, h);
  });

  test('refuses empty, dotted-edge, spaced, too long and non-string handles', () => {
    for (const h of ['', '.ada', 'ada.', '..', 'a b', 'a/b', 'x'.repeat(81), null, 42]) assert.equal(isHandle(h), false, String(h));
  });
});
