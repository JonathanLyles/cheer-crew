// Batching and hourly-run tests: who gets checked, what is kept, and what goes into the pending news.
// The lookup is a fake, so nothing here touches the network.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { pickBatch } from '../src/batch.js';
import { runChecks, mapLimit, emptyState } from '../src/check.js';

const NOW1 = Date.parse('2026-12-14T10:00:00Z');
const NOW2 = Date.parse('2026-12-14T11:00:00Z');
const NOW3 = Date.parse('2026-12-14T12:00:00Z');

const ok = (handle, certTitles = []) => ({
  ok: true,
  handle,
  name: handle.toUpperCase(),
  certs: certTitles.map((title) => ({ title, dateCompleted: '2026-12-1' })),
  agentblazer: [],
});

// A fake Trailhead: profiles[handle] is a list of cert titles, or 'fail' for a failed lookup
const fakeLookup = (profiles) => async (handle) => {
  const p = profiles[handle];
  if (p === 'fail') return { ok: false, handle, error: 'Trailhead did not answer' };
  if (p === 'throw') throw new Error('boom');
  return ok(handle, p ?? []);
};

describe('pickBatch', () => {
  test('takes the next people and moves the cursor', () => {
    assert.deepEqual(pickBatch(['a', 'b', 'c', 'd', 'e'], 0, 2), { handles: ['a', 'b'], next: 2 });
    assert.deepEqual(pickBatch(['a', 'b', 'c', 'd', 'e'], 2, 2), { handles: ['c', 'd'], next: 4 });
  });

  test('wraps around the end of the list', () => {
    assert.deepEqual(pickBatch(['a', 'b', 'c', 'd', 'e'], 4, 2), { handles: ['e', 'a'], next: 1 });
  });

  test('a team smaller than the batch is checked once, not twice', () => {
    assert.deepEqual(pickBatch(['a', 'b'], 1, 20), { handles: ['b', 'a'], next: 1 });
  });

  test('a cursor past the end (the list got shorter) or missing starts over', () => {
    assert.deepEqual(pickBatch(['a', 'b', 'c'], 7, 2), { handles: ['a', 'b'], next: 2 });
    assert.deepEqual(pickBatch(['a', 'b', 'c'], undefined, 2), { handles: ['a', 'b'], next: 2 });
    assert.deepEqual(pickBatch(['a', 'b', 'c'], -1, 2), { handles: ['a', 'b'], next: 2 });
  });

  test('an empty team gives an empty batch', () => {
    assert.deepEqual(pickBatch([], 3, 20), { handles: [], next: 0 });
  });
});

describe('runChecks', () => {
  test('the first run is silent and records a snapshot for each person checked', async () => {
    const { state, checked } = await runChecks({ team: ['a', 'b'], state: emptyState(), now: NOW1, lookup: fakeLookup({ a: ['Admin'], b: [] }) });
    assert.deepEqual(checked, ['a', 'b']);
    assert.deepEqual(state.pending, []);
    assert.deepEqual(Object.keys(state.snapshot), ['a', 'b']);
  });

  test('a new certification on a later run goes into pending', async () => {
    const first = await runChecks({ team: ['a'], state: emptyState(), now: NOW1, lookup: fakeLookup({ a: ['Admin'] }) });
    const second = await runChecks({ team: ['a'], state: first.state, now: NOW2, lookup: fakeLookup({ a: ['Admin', 'Developer'] }) });
    assert.deepEqual(second.state.pending.map((n) => [n.handle, n.title, n.firstSeen]), [['a', 'Developer', '2026-12-14T11:00:00.000Z']]);
  });

  test('a failed lookup keeps the old snapshot and adds no news', async () => {
    const first = await runChecks({ team: ['a'], state: emptyState(), now: NOW1, lookup: fakeLookup({ a: ['Admin'] }) });
    const second = await runChecks({ team: ['a'], state: first.state, now: NOW2, lookup: fakeLookup({ a: 'fail' }) });
    assert.deepEqual(second.state.snapshot, first.state.snapshot);
    assert.deepEqual(second.state.pending, []);
    assert.deepEqual(second.failed, [{ handle: 'a', error: 'Trailhead did not answer' }]);
  });

  test('a failed first lookup stays unchecked, so the next good one is still silent', async () => {
    const first = await runChecks({ team: ['a'], state: emptyState(), now: NOW1, lookup: fakeLookup({ a: 'fail' }) });
    assert.deepEqual(first.state.snapshot, {});
    const second = await runChecks({ team: ['a'], state: first.state, now: NOW2, lookup: fakeLookup({ a: ['Admin'] }) });
    assert.deepEqual(second.state.pending, []);
  });

  test('a lookup that throws counts as a failure and the others still run', async () => {
    const { state, failed, checked } = await runChecks({ team: ['a', 'b'], state: emptyState(), now: NOW1, lookup: fakeLookup({ a: 'throw', b: [] }) });
    assert.deepEqual(checked, ['b']);
    assert.equal(failed[0].handle, 'a');
    assert.deepEqual(Object.keys(state.snapshot), ['b']);
  });

  test('pending news carries over to later runs and is not added twice', async () => {
    const team = ['a', 'b'];
    const s1 = (await runChecks({ team, state: emptyState(), now: NOW1, lookup: fakeLookup({ a: [], b: [] }) })).state;
    const s2 = (await runChecks({ team, state: s1, now: NOW2, lookup: fakeLookup({ a: ['Admin'], b: [] }) })).state;
    const s3 = (await runChecks({ team, state: s2, now: NOW3, lookup: fakeLookup({ a: ['Admin'], b: ['Developer'] }) })).state;
    assert.deepEqual(s3.pending.map((n) => `${n.handle}:${n.title}`), ['a:Admin', 'b:Developer']);
    // An item already pending is not added again, even if the snapshot lost it
    const replay = { ...s3, snapshot: { ...s3.snapshot, a: { certs: [], agentblazer: [], seenAt: 'x' } } };
    const s4 = (await runChecks({ team, state: replay, now: NOW3, lookup: fakeLookup({ a: ['Admin'], b: ['Developer'] }) })).state;
    assert.equal(s4.pending.length, 2);
  });

  test('only the batch is checked, and the cursor moves on', async () => {
    const team = ['a', 'b', 'c', 'd', 'e'];
    const r1 = await runChecks({ team, state: emptyState(), now: NOW1, lookup: fakeLookup({}), batchSize: 2 });
    assert.deepEqual(r1.checked, ['a', 'b']);
    const r2 = await runChecks({ team, state: r1.state, now: NOW2, lookup: fakeLookup({}), batchSize: 2 });
    assert.deepEqual(r2.checked, ['c', 'd']);
    const r3 = await runChecks({ team, state: r2.state, now: NOW3, lookup: fakeLookup({}), batchSize: 2 });
    assert.deepEqual(r3.checked, ['e', 'a']);
    assert.deepEqual(Object.keys(r3.state.snapshot).sort(), team);
  });

  test('someone removed from the list loses their snapshot and pending news', async () => {
    const s1 = (await runChecks({ team: ['a', 'b'], state: emptyState(), now: NOW1, lookup: fakeLookup({}) })).state;
    const s2 = (await runChecks({ team: ['a', 'b'], state: s1, now: NOW2, lookup: fakeLookup({ a: ['Admin'], b: ['Admin'] }) })).state;
    const s3 = (await runChecks({ team: ['b'], state: s2, now: NOW3, lookup: fakeLookup({ b: ['Admin'] }) })).state;
    assert.deepEqual(Object.keys(s3.snapshot), ['b']);
    assert.deepEqual(s3.pending.map((n) => n.handle), ['b']);
  });

  test('someone added later gets a silent first check', async () => {
    const s1 = (await runChecks({ team: ['a'], state: emptyState(), now: NOW1, lookup: fakeLookup({}) })).state;
    const s2 = (await runChecks({ team: ['a', 'new'], state: s1, now: NOW2, lookup: fakeLookup({ new: ['Admin', 'Developer'] }) })).state;
    assert.deepEqual(s2.pending, []);
    assert.ok(s2.snapshot.new);
  });

  test('does not change the state it was given', async () => {
    const s1 = (await runChecks({ team: ['a'], state: emptyState(), now: NOW1, lookup: fakeLookup({}) })).state;
    const copy = structuredClone(s1);
    await runChecks({ team: ['a'], state: s1, now: NOW2, lookup: fakeLookup({ a: ['Admin'] }) });
    assert.deepEqual(s1, copy);
  });

  test('a missing state counts as empty', async () => {
    const { state } = await runChecks({ team: ['a'], state: undefined, now: NOW1, lookup: fakeLookup({}) });
    assert.deepEqual(state.pending, []);
    assert.equal(state.cursor, 0);
  });
});

describe('mapLimit', () => {
  test('keeps the order and never runs more than the limit at once', async () => {
    let running = 0;
    let most = 0;
    const result = await mapLimit([5, 1, 4, 2, 3, 0], 2, async (n) => {
      running++;
      most = Math.max(most, running);
      await new Promise((resolve) => setImmediate(resolve));
      running--;
      return n * 10;
    });
    assert.deepEqual(result, [50, 10, 40, 20, 30, 0]);
    assert.equal(most, 2);
  });

  test('an empty list gives an empty result', async () => {
    assert.deepEqual(await mapLimit([], 4, async () => 1), []);
  });
});
