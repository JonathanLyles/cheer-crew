// Card builder tests: the Teams payload, the footer, plain-text safety, busy days and card size.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { postCard, reviewCard, postBody, footer, safeUrl, teamsMessage, messageBytes, REPO_URL, MAX_PEOPLE, CARD_BYTE_LIMIT } from '../src/cards.js';

const settings = { contactName: 'Pat Owner', siteUrl: 'https://site.example.com/' };
const cert = (handle, name, title) => ({ id: `${handle}|cert|${title}|`, handle, name, kind: 'cert', title });
const people = (n) => Array.from({ length: n }, (_, i) => cert(`p${i}`, `Person ${i}`, 'Administrator'));
const post = (extra = {}) => ({ text: 'Congratulations!', items: [cert('ada', 'Ada Example', 'Platform Developer I')], imageUrl: null, settings, aiWritten: false, ...extra });

// Every element in a card, at any depth
function walk(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => walk(n, out));
  else if (node && typeof node === 'object') {
    if (node.type) out.push(node);
    Object.values(node).forEach((v) => walk(v, out));
  }
  return out;
}
const content = (message) => message.attachments[0].content;
const elements = (message, type) => walk(content(message).body).filter((e) => e.type === type);
const runText = (message) => elements(message, 'TextRun').map((r) => r.text).join('');
const markdownText = (message) => elements(message, 'TextBlock').map((b) => b.text).join('\n');

describe('teamsMessage', () => {
  test('wraps a card in the payload Teams Workflows expect', () => {
    assert.deepEqual(teamsMessage({ type: 'AdaptiveCard' }), {
      type: 'message',
      attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: { type: 'AdaptiveCard' } }],
    });
  });

  test('the posted card is an Adaptive Card 1.4, full width, with no buttons', () => {
    const card = content(postCard(post()));
    assert.equal(card.type, 'AdaptiveCard');
    assert.equal(card.version, '1.4');
    assert.deepEqual(card.msteams, { width: 'Full' });
    assert.equal(card.actions, undefined);
  });
});

describe('safeUrl', () => {
  test('keeps http and https links', () => {
    assert.equal(safeUrl('https://site.example.com/a'), 'https://site.example.com/a');
    assert.equal(safeUrl('http://site.example.com/'), 'http://site.example.com/');
  });

  test('refuses other schemes and things that are not URLs', () => {
    assert.equal(safeUrl('javascript:alert(1)'), null);
    assert.equal(safeUrl('not a url'), null);
    assert.equal(safeUrl(''), null);
    assert.equal(safeUrl(undefined), null);
  });

  test('encodes brackets so a link cannot close the Markdown early', () => {
    assert.equal(safeUrl('https://site.example.com/a)b(c'), 'https://site.example.com/a%29b%28c');
  });
});

describe('footer', () => {
  const text = (blocks) => walk(blocks).map((e) => e.text ?? '').join('');

  test('AI-written: the AI line with the reviewer, the links, and the contact', () => {
    const t = text(footer(settings, true));
    assert.match(t, /✨ AI-generated · reviewed by Pat Owner before posting/);
    assert.match(t, /Sent by Cheer Crew · \[Website\]\(https:\/\/site\.example\.com\/\) · \[Source code\]\(https:\/\/github\.com\/JonathanLyles\/cheer-crew\)/);
    assert.match(t, /Questions or concerns about this message\? Contact Pat Owner/);
  });

  test('preapproved: no AI line, but still reviewed by a person', () => {
    const t = text(footer(settings, false));
    assert.doesNotMatch(t, /AI-generated/);
    assert.match(t, /Reviewed by Pat Owner before posting/);
  });

  test('a missing or unsafe website is left out, the source code link stays', () => {
    for (const siteUrl of ['', 'javascript:alert(1)']) {
      const t = text(footer({ ...settings, siteUrl }, false));
      assert.doesNotMatch(t, /Website/);
      assert.match(t, new RegExp(`\\[Source code\\]\\(${REPO_URL.replace(/[./]/g, '\\$&')}\\)`));
    }
  });
});

describe('plain-text safety', () => {
  const sneaky = '[Claim your prize](https://evil.example) **now**';

  test('names, titles, the message and the contact never go into Markdown text', () => {
    const message = postCard(post({
      text: sneaky,
      items: [cert('x', sneaky, sneaky)],
      settings: { contactName: sneaky, siteUrl: settings.siteUrl },
    }));
    assert.doesNotMatch(markdownText(message), /evil|Claim|now/);
    assert.match(runText(message), /Claim your prize/); // still shown, as plain text
  });

  test('the only Markdown links are the website and the repo', () => {
    const links = [...markdownText(postCard(post())).matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(links, [settings.siteUrl, REPO_URL]);
  });
});

describe('postBody', () => {
  test('the image comes first, only when there is one', () => {
    assert.equal(postBody(post()).some((e) => e.type === 'Image'), false);
    const body = postBody(post({ imageUrl: 'https://bot.example/cards/cert-1.gif' }));
    assert.deepEqual(body[0], { type: 'Image', url: 'https://bot.example/cards/cert-1.gif', altText: 'Congratulations!', size: 'Stretch' });
  });

  test('one line per person, with all of their achievements', () => {
    const items = [cert('ada', 'Ada Example', 'Administrator'), cert('bob', 'Bob Sample', 'Administrator'), cert('ada', 'Ada Example', 'Platform Developer I')];
    const t = runText(postCard(post({ items })));
    assert.match(t, /Ada Example · Administrator, Platform Developer I/);
    assert.match(t, /Bob Sample · Administrator/);
  });

  test(`a busy day lists ${MAX_PEOPLE} people, then "and N more"`, () => {
    const t = runText(postCard(post({ items: people(MAX_PEOPLE + 3) })));
    assert.match(t, new RegExp(`Person ${MAX_PEOPLE - 1} `));
    assert.doesNotMatch(t, new RegExp(`Person ${MAX_PEOPLE} `));
    assert.match(t, /and 3 more/);
  });

  test(`exactly ${MAX_PEOPLE} people has no "more" line`, () => {
    assert.doesNotMatch(runText(postCard(post({ items: people(MAX_PEOPLE) }))), /more/);
  });
});

describe('reviewCard', () => {
  test('the preview is exactly the body that would be posted', () => {
    const p = post({ aiWritten: true, imageUrl: 'https://bot.example/cards/cert-1.gif' });
    const preview = content(reviewCard(p)).body.find((e) => e.type === 'Container');
    assert.deepEqual(preview.items, content(postCard(p)).body);
  });

  test('says which draft it is, or that it is the preapproved message', () => {
    assert.match(runText(reviewCard(post({ aiWritten: true }), { attempt: 2 })), /AI draft 2 of 3/);
    assert.match(runText(reviewCard(post({ aiWritten: false }))), /Preapproved message/);
    assert.match(runText(reviewCard(post())), /Preapproved message · 1 person · nothing is posted until you approve/);
    assert.match(runText(reviewCard(post({ items: people(3) }))), /· 3 people ·/);
  });

  test('Approve and Reject open the review page links', () => {
    const card = content(reviewCard(post(), { approveUrl: 'https://bot.example/review?d=1&a=approve', rejectUrl: 'https://bot.example/review?d=1&a=reject' }));
    assert.deepEqual(card.actions.map((a) => [a.type, a.title, a.url]), [
      ['Action.OpenUrl', 'Approve', 'https://bot.example/review?d=1&a=approve'],
      ['Action.OpenUrl', 'Reject', 'https://bot.example/review?d=1&a=reject'],
    ]);
  });

  test('no links (the manual test) or unsafe links mean no buttons', () => {
    assert.equal(content(reviewCard(post())).actions, undefined);
    assert.equal(content(reviewCard(post(), { approveUrl: 'javascript:x', rejectUrl: 'nope' })).actions, undefined);
  });
});

describe('card size', () => {
  test('a worst-case busy day stays under the Teams limit', () => {
    const long = 'W'.repeat(80);
    const items = Array.from({ length: 300 }, (_, i) => ({ ...cert(`p${i % 100}`, `${long} ${i}`, `${long} certification ${i}`) }));
    const p = post({ text: 'x'.repeat(500), items, imageUrl: 'https://bot.example/cards/multi-1.gif', aiWritten: true, settings: { contactName: long, siteUrl: settings.siteUrl } });
    const sizes = [postCard(p), reviewCard(p, { approveUrl: 'https://bot.example/r?a=1', rejectUrl: 'https://bot.example/r?a=2' })].map(messageBytes);
    for (const size of sizes) assert.ok(size < CARD_BYTE_LIMIT, `${size} bytes`);
  });

  test('messageBytes counts UTF-8 bytes, not characters', () => {
    assert.equal(messageBytes('é'), 4); // the quotes, plus 2 bytes for é
  });
});
