// Animation picker tests: matching kind, avoiding recent designs, and the empty catalog of step 3a.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { pickAnimation, animationUrl, CATALOG } from '../src/animations.js';

const design = (id, kind) => ({ id, kind, file: `cards/${id}.gif`, alt: 'Congratulations!' });
const catalog = [design('cert-1', 'cert'), design('cert-2', 'cert'), design('cert-3', 'cert'), design('blazer-1', 'agentblazer')];

describe('pickAnimation', () => {
  test('no design for the kind yet: no card, recent unchanged', () => {
    assert.deepEqual(pickAnimation('multi', ['cert-1'], { catalog }), { card: null, recent: ['cert-1'] });
  });

  test('the empty step 3a catalog gives no card', () => {
    assert.equal(CATALOG.length, 0);
    assert.equal(pickAnimation('cert').card, null);
  });

  test('only designs of the requested kind are picked', () => {
    for (const r of [0, 0.5, 0.9999]) assert.equal(pickAnimation('agentblazer', [], { catalog, random: () => r }).card.id, 'blazer-1');
  });

  test('recently used designs are skipped when there is a choice', () => {
    for (const r of [0, 0.5, 0.9999]) {
      assert.equal(pickAnimation('cert', ['cert-1', 'cert-3'], { catalog, random: () => r }).card.id, 'cert-2');
    }
  });

  test('when every design was used recently, the least recent one is reused', () => {
    assert.equal(pickAnimation('cert', ['cert-2', 'cert-3', 'cert-1'], { catalog }).card.id, 'cert-2');
  });

  test('the pick goes to the end of recent, without repeats, capped at the limit', () => {
    const { recent } = pickAnimation('cert', ['blazer-1', 'cert-2', 'cert-3'], { catalog, limit: 3 });
    assert.deepEqual(recent, ['cert-2', 'cert-3', 'cert-1']);
    const again = pickAnimation('cert', ['cert-2', 'cert-3', 'cert-1'], { catalog, limit: 3 });
    assert.deepEqual(again.recent, ['cert-3', 'cert-1', 'cert-2']);
  });

  test('the input list is not changed', () => {
    const recent = ['cert-1'];
    pickAnimation('cert', recent, { catalog, random: () => 0 });
    assert.deepEqual(recent, ['cert-1']);
  });
});

describe('animationUrl', () => {
  test('resolves the file against the Worker origin', () => {
    assert.equal(animationUrl(design('cert-1', 'cert'), 'https://bot.example.workers.dev'), 'https://bot.example.workers.dev/cards/cert-1.gif');
  });
});
