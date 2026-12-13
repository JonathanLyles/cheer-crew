// One hourly check: look up the next batch of people, compare with the snapshot,
// and add anything new to the pending news. Returns a new state; the input is never changed.
//
// State (one KV value, so a run saves the snapshot and the news it found together, in one write):
//   { snapshot: { [handle]: { certs: [key], agentblazer: [key], seenAt } },
//     cursor: number,
//     pending: [newsItem] }   news waiting for an approved post (step 4 removes posted items)

import { pickBatch, BATCH_SIZE } from './batch.js';
import { diffProfile } from './diff.js';

export const CONCURRENCY = 4; // gentle on Trailhead's unofficial API

export const emptyState = () => ({ snapshot: {}, cursor: 0, pending: [] });

// lookup(handle) resolves to a readProfile() result. Passed in so tests can fake it.
export async function runChecks({ team, state, now, lookup, batchSize = BATCH_SIZE, concurrency = CONCURRENCY }) {
  const nowIso = new Date(now).toISOString();
  const onTeam = new Set(team);
  const prev = state ?? emptyState();

  // People removed from the list are forgotten: no snapshot, no pending news.
  // Re-adding someone later gives them a fresh, silent first check.
  const snapshot = {};
  for (const [handle, entry] of Object.entries(prev.snapshot ?? {})) if (onTeam.has(handle)) snapshot[handle] = entry;
  const pending = (prev.pending ?? []).filter((item) => onTeam.has(item.handle));
  const pendingIds = new Set(pending.map((item) => item.id));

  const { handles, next } = pickBatch(team, prev.cursor, batchSize);
  const results = await mapLimit(handles, concurrency, async (handle) => {
    try {
      return await lookup(handle);
    } catch (e) {
      return { ok: false, handle, error: 'Lookup crashed: ' + (e && e.message) };
    }
  });

  const checked = [];
  const failed = [];
  for (const result of results) {
    // A failed lookup keeps the old snapshot entry and adds nothing; the person is retried next round
    if (!result.ok) {
      failed.push({ handle: result.handle, error: result.error });
      continue;
    }
    const { entry, news } = diffProfile(snapshot[result.handle], result, nowIso);
    snapshot[result.handle] = entry;
    for (const item of news) {
      if (pendingIds.has(item.id)) continue;
      pendingIds.add(item.id);
      pending.push(item);
    }
    checked.push(result.handle);
  }

  return { state: { snapshot, cursor: next, pending }, checked, failed };
}

// Like Promise.all(items.map(fn)), but with at most `limit` calls running at once. Keeps the order.
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const i = nextIndex++;
      results[i] = await fn(items[i], i);
    }
  }
  const workers = [];
  for (let w = 0; w < Math.min(limit, items.length); w++) workers.push(worker());
  await Promise.all(workers);
  return results;
}
