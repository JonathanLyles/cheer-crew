// Reads one person's public Trailhead profile: name, certifications and Agentblazer levels.
// Adapted from trailblazer-cert-counter (src/index.js). One request per person: certs and
// Agentblazer levels come back from the same query (verified 2026-12-13).

export const UPSTREAM = 'https://profile.api.trailhead.com/graphql';
export const QUERY =
  'query($slug:String){ profile(slug:$slug){ __typename ... on PublicProfile { name' +
  ' credential { certifications { title dateCompleted } }' +
  ' trailheadStats { learnerStatusLevels { title level edition completedAt } } } } }';
// Leading or trailing dots are refused, as on the site
export const HANDLE = /^[A-Za-z0-9_-](?:[A-Za-z0-9._-]*[A-Za-z0-9_-])?$/;
export const HANDLE_MAX = 80;
export const TIMEOUT_MS = 15000;

export function isHandle(handle) {
  return typeof handle === 'string' && handle.length <= HANDLE_MAX && HANDLE.test(handle);
}

// Result: { ok: true, handle, name, certs: [{ title, dateCompleted }], agentblazer: [{ title, level, edition, completedAt }] }
//     or: { ok: false, handle, error, notFound? }
// Any problem, including a partial answer, is a failure: the caller then keeps what it knew before,
// so a bad lookup can never look like "everything is new".
export function readProfile(handle) {
  return withTimeout((signal) => fetchProfile(handle, signal));
}

// Runs request(signal) and aborts it after TIMEOUT_MS, body included.
// A plain setTimeout (not AbortSignal.timeout) so tests can drive it with a fake clock.
async function withTimeout(request) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await request(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchProfile(handle, signal) {
  const fail = (error, extra = {}) => ({ ok: false, handle, error, ...extra });
  let body;
  try {
    const res = await fetch(UPSTREAM, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: QUERY, variables: { slug: handle } }),
      signal,
    });
    if (!res.ok) return fail(`Trailhead returned HTTP ${res.status}`);
    body = await res.json();
  } catch (e) {
    // No answer, an abort from withTimeout, or a body that isn't JSON
    return fail('Trailhead did not answer, or sent something unreadable');
  }
  if (!body || typeof body !== 'object') return fail('Trailhead sent an empty answer');
  if (Array.isArray(body.errors) && body.errors.length) {
    const err = body.errors[0] || {};
    if (err.extensions && err.extensions.code === 'NOT_FOUND') return fail('No profile with this handle', { notFound: true });
    return fail(text(err.message) || 'Trailhead could not look up this profile');
  }
  const profile = body.data && body.data.profile;
  if (!profile || profile.__typename !== 'PublicProfile') return fail('Profile is not public');

  // Both lists must be present. A missing list means Trailhead didn't send it, not "nothing earned".
  const certList = profile.credential && profile.credential.certifications;
  const levels = profile.trailheadStats && profile.trailheadStats.learnerStatusLevels;
  if (!Array.isArray(certList) || !Array.isArray(levels)) return fail('Trailhead sent an incomplete profile');

  const certs = certList
    .filter((c) => c && typeof c === 'object' && text(c.title))
    .map((c) => ({ title: text(c.title), dateCompleted: text(c.dateCompleted) }));
  // Levels still in progress have no completedAt and don't count
  const agentblazer = levels
    .filter((l) => l && typeof l === 'object' && text(l.title) && text(l.completedAt))
    .map((l) => ({
      title: text(l.title),
      level: Number.isFinite(l.level) ? l.level : null,
      edition: text(l.edition),
      completedAt: text(l.completedAt),
    }));
  return { ok: true, handle, name: text(profile.name) || handle, certs, agentblazer };
}

// Upstream values are used as text, so accept only non-empty strings
export function text(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}
