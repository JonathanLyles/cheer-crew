// Builds the Teams messages: the posted congrats card and the private review card.
// Both are Adaptive Cards (version 1.4) wrapped in the payload Teams Workflows expect.
// Pure functions: no network, no storage.
//
// Text safety: TextBlock renders Markdown, so a Trailhead name like "[Prize](https://…)" would
// become a link in the team chat. Every piece of text that comes from outside this code (names,
// achievement titles, the message, settings) goes into a RichTextBlock's TextRun, which Teams
// shows as plain text. Only the footer's fixed link line uses Markdown, with URLs checked first.

import { achievementLabel, groupByPerson } from './messages.js';

export const REPO_URL = 'https://github.com/JonathanLyles/cheer-crew';
export const MAX_PEOPLE = 15; // busy days: list this many people, then "and N more"
export const CARD_BYTE_LIMIT = 28 * 1024; // Teams rejects cards above about 28 KB

const run = (text, extra = {}) => ({ type: 'TextRun', text: String(text), ...extra });
const rich = (inlines, extra = {}) => ({ type: 'RichTextBlock', inlines, ...extra });

// Only http(s) links, with brackets encoded so they can't end a Markdown link early.
export function safeUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  return url.href.replace(/\(/g, '%28').replace(/\)/g, '%29');
}

// One line per person: "Name · Achievement and Achievement"
function peopleList(items) {
  const people = groupByPerson(items);
  const shown = people.slice(0, MAX_PEOPLE);
  const blocks = shown.map((person) =>
    rich([run(person.name, { weight: 'Bolder' }), run(' · '), run(person.items.map(achievementLabel).join(', '))], { spacing: 'Small' }),
  );
  const more = people.length - shown.length;
  if (more > 0) blocks.push(rich([run(`and ${more} more`, { italic: true })], { spacing: 'Small' }));
  return blocks;
}

// The footer on every posted card. The AI line appears only when the AI wrote the text;
// "reviewed by" appears either way, because every post is reviewed before it goes out.
export function footer({ contactName, siteUrl }, aiWritten) {
  const reviewed = aiWritten
    ? [run('✨ AI-generated · reviewed by '), run(contactName), run(' before posting')]
    : [run('Reviewed by '), run(contactName), run(' before posting')];
  const site = safeUrl(siteUrl);
  const links = ['Sent by Cheer Crew', site && `[Website](${site})`, `[Source code](${REPO_URL})`].filter(Boolean).join(' · ');
  return [
    rich(reviewed.map((r) => ({ ...r, size: 'Small', isSubtle: true })), { separator: true, spacing: 'Medium' }),
    { type: 'TextBlock', text: links, size: 'Small', isSubtle: true, wrap: true, spacing: 'None' },
    rich([run('Questions or concerns about this message? Contact '), run(contactName)].map((r) => ({ ...r, size: 'Small', isSubtle: true })), {
      spacing: 'None',
    }),
  ];
}

// The body of the congrats post, shared by the posted card and the review preview, so the
// review shows exactly what will be posted.
export function postBody({ text, items, imageUrl, settings, aiWritten }) {
  const body = [];
  if (imageUrl) body.push({ type: 'Image', url: imageUrl, altText: 'Congratulations!', size: 'Stretch' });
  body.push(rich([run(text, { size: 'Medium' })], { spacing: 'Medium' }));
  body.push(...peopleList(items));
  body.push(...footer(settings, aiWritten));
  return body;
}

const card = (body, actions) => ({
  type: 'AdaptiveCard',
  $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
  version: '1.4',
  msteams: { width: 'Full' },
  body,
  ...(actions?.length ? { actions } : {}),
});

// The request body a Teams Workflows webhook expects
export const teamsMessage = (content) => ({
  type: 'message',
  attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content }],
});

// The card posted to the team's group chat
export function postCard(post) {
  return teamsMessage(card(postBody(post)));
}

// The card sent privately to the reviewer. `attempt` counts drafts today (1 to 3);
// `preapproved` marks the fallback offered after 3 rejects. Approve and Reject open the review
// page (step 4); a card without those links (the manual test send) has no buttons.
export function reviewCard(post, { attempt = 1, preapproved = !post.aiWritten, approveUrl, rejectUrl } = {}) {
  const source = preapproved ? 'Preapproved message' : `AI draft ${attempt} of 3`;
  const count = groupByPerson(post.items).length;
  const who = count === 1 ? '1 person' : `${count} people`;
  const header = [
    { type: 'TextBlock', text: 'Congrats post waiting for your review', weight: 'Bolder', size: 'Large', wrap: true },
    rich([run(`${source} · ${who} · nothing is posted until you approve`, { isSubtle: true })], {
      spacing: 'None',
    }),
  ];
  const preview = { type: 'Container', style: 'emphasis', bleed: false, spacing: 'Medium', items: postBody(post) };
  const actions = [];
  const approve = approveUrl && safeUrl(approveUrl);
  const reject = rejectUrl && safeUrl(rejectUrl);
  if (approve) actions.push({ type: 'Action.OpenUrl', title: 'Approve', url: approve, style: 'positive' });
  if (reject) actions.push({ type: 'Action.OpenUrl', title: 'Reject', url: reject, style: 'destructive' });
  return teamsMessage(card([...header, preview], actions));
}

// Size of a message as sent, in bytes (UTF-8, so emojis and accents count fully)
export const messageBytes = (message) => new TextEncoder().encode(JSON.stringify(message)).length;
