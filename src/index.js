// Cloudflare Worker entry point.
// Step 2: the hourly cron checks a batch of people and saves what it finds.
// Drafting and posting (step 3) and the review page (step 4) come later.

import { readProfile } from './trailhead.js';
import { runChecks, emptyState } from './check.js';

// KV keys in the CONGRATS namespace
export const TEAM_KEY = 'team'; // ["handle", ...], written by the setup wizard
export const STATE_KEY = 'state'; // { snapshot, cursor, pending }, see check.js

export default {
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(checkRun(env, controller.scheduledTime ?? Date.now()));
  },

  async fetch() {
    return new Response('Not found', { status: 404 });
  },
};

// One KV read for the team, one for the state, and one write: the free plan allows about 1,000 writes a day
export async function checkRun(env, now, lookup = readProfile) {
  const team = (await env.CONGRATS.get(TEAM_KEY, 'json')) ?? [];
  const state = (await env.CONGRATS.get(STATE_KEY, 'json')) ?? emptyState();
  const result = await runChecks({ team, state, now, lookup });
  await env.CONGRATS.put(STATE_KEY, JSON.stringify(result.state));
  if (result.failed.length) console.log('Lookups that failed this run:', JSON.stringify(result.failed));
  return result;
}
