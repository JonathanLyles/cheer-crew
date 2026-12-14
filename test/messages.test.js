// Preapproved message tests: labels, grouping, template filling, and checks on every template.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { achievementLabel, groupByPerson, joinAnd, mainKind, fillTemplate, preapprovedText, TEMPLATES } from '../src/messages.js';

const cert = (handle, name, title) => ({ id: `${handle}|cert|${title}|`, handle, name, kind: 'cert', title });
const blazer = (handle, name, title, edition, level) => ({ id: `${handle}|agentblazer|${title}`, handle, name, kind: 'agentblazer', title, edition, level });

const adaPd1 = cert('ada', 'Ada Example', 'Platform Developer I');
const adaAdmin = cert('ada', 'Ada Example', 'Administrator');
const adaLegend = blazer('ada', 'Ada Example', 'Legend', '2026', 3);
const bobAdmin = cert('bob', 'Bob Sample', 'Administrator');

describe('achievementLabel', () => {
  test('a cert reads as its title', () => {
    assert.equal(achievementLabel(adaPd1), 'Platform Developer I');
  });

  test('a short Agentblazer title gets the path name and edition', () => {
    assert.equal(achievementLabel(adaLegend), 'Agentblazer Legend (2026)');
  });

  test('a title that already says Agentblazer is not doubled', () => {
    assert.equal(achievementLabel(blazer('ada', 'Ada', 'Agentblazer Champion', '2025', 1)), 'Agentblazer Champion (2025)');
  });

  test('no edition means no brackets', () => {
    assert.equal(achievementLabel(blazer('ada', 'Ada', 'Innovator', undefined, 2)), 'Agentblazer Innovator');
  });
});

describe('groupByPerson', () => {
  test('groups items by handle, in the order people first appear', () => {
    const people = groupByPerson([adaPd1, bobAdmin, adaLegend]);
    assert.deepEqual(people.map((p) => [p.handle, p.name, p.items.length]), [['ada', 'Ada Example', 2], ['bob', 'Bob Sample', 1]]);
  });
});

describe('joinAnd', () => {
  test('joins 0, 1, 2 and 3 parts', () => {
    assert.equal(joinAnd([]), '');
    assert.equal(joinAnd(['A']), 'A');
    assert.equal(joinAnd(['A', 'B']), 'A and B');
    assert.equal(joinAnd(['A', 'B', 'C']), 'A, B and C');
  });
});

describe('mainKind', () => {
  test('one person with a cert is cert', () => assert.equal(mainKind([adaPd1]), 'cert'));
  test('one person with only Agentblazer news is agentblazer', () => assert.equal(mainKind([adaLegend]), 'agentblazer'));
  test('one person with both is cert', () => assert.equal(mainKind([adaLegend, adaPd1]), 'cert'));
  test('two people is multi', () => assert.equal(mainKind([adaPd1, bobAdmin]), 'multi'));
});

describe('fillTemplate', () => {
  test('replaces known placeholders and leaves unknown ones visible', () => {
    assert.equal(fillTemplate('Hi {name}, {oops}!', { name: 'Ada' }), 'Hi Ada, {oops}!');
  });

  test('a value containing braces is inserted as-is, not filled again', () => {
    assert.equal(fillTemplate('{name} earned {title}', { name: '{title}', title: 'PD1' }), '{title} earned PD1');
  });
});

describe('preapprovedText', () => {
  const templates = { cert: ['C1 {name}: {title}', 'C2 {name}: {title}'], agentblazer: ['A {name}: {title}'], multi: ['M {count}'] };

  test('one person: their name and every achievement, joined', () => {
    assert.equal(preapprovedText([adaPd1, adaAdmin, adaLegend], { random: () => 0, templates }),
      'C1 Ada Example: Platform Developer I, Administrator and Agentblazer Legend (2026)');
  });

  test('random() picks the template: 0 is the first, just under 1 is the last', () => {
    assert.match(preapprovedText([adaPd1], { random: () => 0, templates }), /^C1 /);
    assert.match(preapprovedText([adaPd1], { random: () => 0.9999, templates }), /^C2 /);
  });

  test('Agentblazer-only news uses the agentblazer templates', () => {
    assert.equal(preapprovedText([adaLegend], { random: () => 0, templates }), 'A Ada Example: Agentblazer Legend (2026)');
  });

  test('several people: the count of people, not of items', () => {
    assert.equal(preapprovedText([adaPd1, adaLegend, bobAdmin], { random: () => 0, templates }), 'M 2');
  });

  test('no news is an error, not an empty post', () => {
    assert.throws(() => preapprovedText([]), /No news/);
  });

  test('works with the real templates', () => {
    const text = preapprovedText([adaPd1], { random: () => 0.5 });
    assert.match(text, /Ada Example/);
    assert.match(text, /Platform Developer I/);
  });
});

describe('the preapproved templates', () => {
  const emojis = (s) => (s.match(/\p{Extended_Pictographic}/gu) ?? []).length;

  for (const kind of ['cert', 'agentblazer', 'multi']) {
    test(`${kind}: 20 different templates`, () => {
      assert.equal(TEMPLATES[kind].length, 20);
      assert.equal(new Set(TEMPLATES[kind]).size, 20);
    });

    test(`${kind}: right placeholders, short, plain text, at most 2 emojis, no links`, () => {
      const allowed = kind === 'multi' ? ['count'] : ['name', 'title'];
      for (const t of TEMPLATES[kind]) {
        const used = [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
        for (const p of used) assert.ok(allowed.includes(p), `${t}: unknown placeholder {${p}}`);
        for (const p of allowed) assert.ok(used.includes(p), `${t}: missing {${p}}`);
        assert.ok(t.length <= 200, `${t}: too long`);
        assert.ok(emojis(t) <= 2, `${t}: too many emojis`);
        assert.doesNotMatch(t, /https?:|www\.|[[\]*_<>`]/, `${t}: links or Markdown`);
      }
    });
  }
});
