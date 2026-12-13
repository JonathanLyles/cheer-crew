// Worker entry point tests: the hourly run reads and saves its state in KV.
// KV is a small in-memory fake and the lookup is faked, so nothing touches the network.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { checkRun, TEAM_KEY, STATE_KEY } from '../src/index.js';

// The parts of the KV API the Worker uses: get(key, 'json') and put(key, string)
function fakeKV(initial = {}) {
  const data = new Map(Object.entries(initial).map(([k, v]) => [k, JSON.stringify(v)]));
  const puts = [];
  return {
    puts,
    data,
    async get(key, type) {
      const v = data.get(key);
      if (v === undefined) return null;
      return type === 'json' ? JSON.parse(v) : v;
    },
    async put(key, value) {
      assert.equal(typeof value, 'string');
      puts.push(key);
      data.set(key, value);
    },
  };
}

const lookup = (certs) => async (handle) => ({
  ok: true,
  handle,
  name: handle,
  certs: (certs[handle] ?? []).map((title) => ({ title, dateCompleted: '2026-12-1' })),
  agentblazer: [],
});

describe('checkRun', () => {
  test('reads the team, saves the state in one write, and finds news on a later run', async () => {
    const kv = fakeKV({ [TEAM_KEY]: ['ada', 'bob'] });
    const env = { CONGRATS: kv };
    await checkRun(env, Date.parse('2026-12-14T10:00:00Z'), lookup({ ada: ['Admin'] }));
    assert.deepEqual(kv.puts, [STATE_KEY]);
    await checkRun(env, Date.parse('2026-12-14T11:00:00Z'), lookup({ ada: ['Admin', 'Developer'] }));
    assert.deepEqual(kv.puts, [STATE_KEY, STATE_KEY]);
    const state = JSON.parse(kv.data.get(STATE_KEY));
    assert.deepEqual(state.pending.map((n) => `${n.handle}:${n.title}`), ['ada:Developer']);
  });

  test('no team saved yet means nothing is checked', async () => {
    const kv = fakeKV();
    const result = await checkRun({ CONGRATS: kv }, Date.now(), lookup({}));
    assert.deepEqual(result.checked, []);
  });
});

describe('worker', () => {
  test('scheduled() hands the run to waitUntil', async () => {
    const kv = fakeKV({ [TEAM_KEY]: [] });
    const waited = [];
    await worker.scheduled({ scheduledTime: Date.now() }, { CONGRATS: kv }, { waitUntil: (p) => waited.push(p) });
    assert.equal(waited.length, 1);
    await waited[0];
    assert.deepEqual(kv.puts, [STATE_KEY]);
  });

  test('fetch answers 404 for now', async () => {
    const res = await worker.fetch(new Request('https://example.invalid/'));
    assert.equal(res.status, 404);
  });
});
