// Snapshot comparison tests: what counts as news for one person.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { diffProfile, certKey, agentblazerKey } from '../src/diff.js';

const T1 = '2026-12-14T10:00:00.000Z';
const T2 = '2026-12-14T11:00:00.000Z';

const profile = ({ certs = [], agentblazer = [] } = {}) => ({ ok: true, handle: 'ada', name: 'Ada Lovelace', certs, agentblazer });
const pd1 = { title: 'Platform Developer I', dateCompleted: '2024-1-2' };
const admin = { title: 'Administrator', dateCompleted: '2023-5-6' };
const champion = { title: 'Agentblazer Champion', level: 1, edition: '2025', completedAt: '2025-03-01T10:00:00Z' };

describe('diffProfile', () => {
  test('first check is silent and records everything', () => {
    const { entry, news } = diffProfile(undefined, profile({ certs: [pd1, admin], agentblazer: [champion] }), T1);
    assert.deepEqual(news, []);
    assert.deepEqual(entry, { certs: [certKey(pd1), certKey(admin)], agentblazer: [agentblazerKey(champion)], seenAt: T1 });
  });

  test('a new certification is news, with the person and the date earned', () => {
    const { entry } = diffProfile(undefined, profile({ certs: [admin] }), T1);
    const { news } = diffProfile(entry, profile({ certs: [admin, pd1] }), T2);
    assert.deepEqual(news, [
      { id: 'ada|cert|Platform Developer I|2024-1-2', handle: 'ada', name: 'Ada Lovelace', kind: 'cert', title: 'Platform Developer I', earnedAt: '2024-1-2', firstSeen: T2 },
    ]);
  });

  test('a late certification (earned before the last check) is still news', () => {
    const late = { title: 'Data Architect', dateCompleted: '2020-1-1' };
    const { entry } = diffProfile(undefined, profile({ certs: [admin] }), T1);
    const { news } = diffProfile(entry, profile({ certs: [admin, late] }), T2);
    assert.deepEqual(news.map((n) => n.title), ['Data Architect']);
  });

  test('nothing new means no news', () => {
    const { entry } = diffProfile(undefined, profile({ certs: [admin], agentblazer: [champion] }), T1);
    const { news } = diffProfile(entry, profile({ certs: [admin], agentblazer: [champion] }), T2);
    assert.deepEqual(news, []);
  });

  test('a status-only change (expired, maintenance due) is not news', () => {
    const { entry } = diffProfile(undefined, profile({ certs: [admin] }), T1);
    const changed = { ...admin, status: 'Expired', expired: true };
    const { news } = diffProfile(entry, profile({ certs: [changed] }), T2);
    assert.deepEqual(news, []);
  });

  test('a certification retaken with a new date is news', () => {
    const { entry } = diffProfile(undefined, profile({ certs: [admin] }), T1);
    const { news } = diffProfile(entry, profile({ certs: [{ ...admin, dateCompleted: '2026-12-1' }] }), T2);
    assert.deepEqual(news.map((n) => n.earnedAt), ['2026-12-1']);
  });

  test('a new Agentblazer level is news, with its edition and level', () => {
    const { entry } = diffProfile(undefined, profile({ agentblazer: [champion] }), T1);
    const innovator = { title: 'Agentblazer Innovator', level: 2, edition: '2025', completedAt: '2025-06-01T10:00:00Z' };
    const { news } = diffProfile(entry, profile({ agentblazer: [champion, innovator] }), T2);
    assert.equal(news.length, 1);
    assert.equal(news[0].kind, 'agentblazer');
    assert.equal(news[0].edition, '2025');
    assert.equal(news[0].level, 2);
    assert.equal(news[0].earnedAt, '2025-06-01T10:00:00Z');
  });

  test('the same level in a new yearly edition is news', () => {
    const { entry } = diffProfile(undefined, profile({ agentblazer: [champion] }), T1);
    const { news } = diffProfile(entry, profile({ agentblazer: [champion, { ...champion, edition: '2026' }] }), T2);
    assert.equal(news.length, 1);
  });

  test('items missing from one answer are kept, and are not news when they come back', () => {
    const { entry: first } = diffProfile(undefined, profile({ certs: [admin, pd1] }), T1);
    const { entry: second, news: none } = diffProfile(first, profile({ certs: [] }), T2);
    assert.deepEqual(none, []);
    assert.deepEqual(second.certs, first.certs);
    const { news } = diffProfile(second, profile({ certs: [admin, pd1] }), T2);
    assert.deepEqual(news, []);
  });

  test('a certification listed twice is announced once', () => {
    const { entry } = diffProfile(undefined, profile(), T1);
    const { news, entry: next } = diffProfile(entry, profile({ certs: [pd1, pd1] }), T2);
    assert.equal(news.length, 1);
    assert.deepEqual(next.certs, [certKey(pd1)]);
  });

  test('does not change the previous entry', () => {
    const prev = { certs: [certKey(admin)], agentblazer: [], seenAt: T1 };
    const copy = structuredClone(prev);
    diffProfile(prev, profile({ certs: [admin, pd1] }), T2);
    assert.deepEqual(prev, copy);
  });
});
