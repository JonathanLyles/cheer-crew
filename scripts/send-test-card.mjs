#!/usr/bin/env node
// Sends a sample review card to your PRIVATE review workflow, to see how it looks in Teams.
// It never posts to the group chat. The names are made up.
//
// Usage (PowerShell):
//   $env:REVIEW_WEBHOOK_URL = '<your review workflow link>'   # never commit or paste this into a file
//   $env:CHEER_CONTACT_NAME = 'Your Name'                       # optional, for the footer
//   $env:CHEER_SITE_URL = 'https://example.com'                 # optional, for the footer
//   npm run send:test-card                  # one person
//   npm run send:test-card -- --many        # 18 people, to see "and N more"
//   npm run send:test-card -- --dry-run     # print the JSON and its size, send nothing
//
// Behind a TLS-inspecting proxy, first run: $env:NODE_OPTIONS = '--use-system-ca'

import { reviewCard, messageBytes, CARD_BYTE_LIMIT } from '../src/cards.js';
import { preapprovedText } from '../src/messages.js';

const args = new Set(process.argv.slice(2));
const many = args.has('--many');
const dryRun = args.has('--dry-run');

const now = new Date().toISOString();
const item = (handle, name, kind, title, extra = {}) => ({
  id: `${handle}|${kind}|${title}`, handle, name, kind, title, earnedAt: null, firstSeen: now, ...extra,
});

const FIRST = ['Avery', 'Jordan', 'Riley', 'Casey', 'Morgan', 'Quinn', 'Rowan', 'Sasha', 'Taylor'];
const LAST = ['Example', 'Sample'];
const items = many
  ? Array.from({ length: 18 }, (_, i) => {
      const name = `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`;
      return i % 3 === 2
        ? item(`test-${i}`, name, 'agentblazer', 'Innovator', { edition: '2026', level: 2 })
        : item(`test-${i}`, name, 'cert', i % 2 ? 'Platform Developer I' : 'Administrator');
    })
  : [item('test-0', 'Avery Example', 'cert', 'Platform Developer I')];

const post = {
  text: preapprovedText(items),
  items,
  imageUrl: null, // the congrats animations arrive in step 3b
  settings: { contactName: process.env.CHEER_CONTACT_NAME || 'the app owner', siteUrl: process.env.CHEER_SITE_URL || '' },
  aiWritten: false,
};

const message = reviewCard(post);
message.attachments[0].content.body.unshift({
  type: 'TextBlock', text: 'TEST CARD from send-test-card.mjs (made-up names, no buttons yet)', color: 'Attention', weight: 'Bolder', wrap: true,
});

const bytes = messageBytes(message);
console.log(`Card size: ${bytes} bytes (Teams limit about ${CARD_BYTE_LIMIT})`);

if (dryRun) {
  console.log(JSON.stringify(message, null, 2));
  process.exit(0);
}

const url = process.env.REVIEW_WEBHOOK_URL;
if (!url) {
  console.error('Set REVIEW_WEBHOOK_URL to your private review workflow link first (see the top of this file).');
  process.exit(1);
}

try {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message) });
  console.log(`Teams answered ${res.status} ${res.statusText}`);
  if (!res.ok) {
    console.error(await res.text());
    process.exit(1);
  }
  console.log('Sent. Check your chat with Flow bot in Teams.');
} catch (e) {
  const code = e?.cause?.code;
  console.error('Sending failed:', code || e.message);
  if (code === 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY') {
    console.error("Tip: behind a corporate proxy, run  $env:NODE_OPTIONS = '--use-system-ca'  and try again.");
  }
  process.exit(1);
}
