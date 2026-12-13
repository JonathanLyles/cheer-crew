// Works out what's new for one person by comparing a fresh profile with what was seen before.
// Pure functions: no network, no storage, no clock (the time is passed in).

// What identifies an achievement. Status changes (expired, maintenance due) aren't part of the key,
// so they never count as news. A cert retaken after it lapsed has a new date, so it is news.
export const certKey = (c) => `${c.title}|${c.dateCompleted ?? ''}`;
export const agentblazerKey = (l) => `${l.title}|${l.edition ?? ''}|${l.level ?? ''}`;

// prev:    the snapshot entry for this person, { certs: [key], agentblazer: [key], seenAt }, or undefined
// profile: a successful readProfile() result
// nowIso:  the time of this check, as an ISO string
//
// Returns { entry, news }:
//  - entry: the new snapshot entry. It keeps every key ever seen and only grows, so an answer
//    that is briefly missing items can't make them look new when they come back.
//  - news: achievements not seen before. Empty on a person's first check ("silent first run"),
//    so the first day doesn't announce everyone's history.
export function diffProfile(prev, profile, nowIso) {
  const fresh = {
    certs: profile.certs.map((c) => ({ key: certKey(c), item: c })),
    agentblazer: profile.agentblazer.map((l) => ({ key: agentblazerKey(l), item: l })),
  };
  const entry = {
    certs: union(prev?.certs, fresh.certs.map((x) => x.key)),
    agentblazer: union(prev?.agentblazer, fresh.agentblazer.map((x) => x.key)),
    seenAt: nowIso,
  };
  if (!prev) return { entry, news: [] };

  const news = [];
  const seen = { certs: new Set(prev.certs), agentblazer: new Set(prev.agentblazer) };
  for (const { key, item } of fresh.certs) {
    if (seen.certs.has(key)) continue;
    seen.certs.add(key); // the same cert listed twice is announced once
    news.push(newsItem(profile, 'cert', key, item.title, item.dateCompleted, nowIso));
  }
  for (const { key, item } of fresh.agentblazer) {
    if (seen.agentblazer.has(key)) continue;
    seen.agentblazer.add(key);
    news.push({ ...newsItem(profile, 'agentblazer', key, item.title, item.completedAt, nowIso), edition: item.edition, level: item.level });
  }
  return { entry, news };
}

function newsItem(profile, kind, key, title, earnedAt, nowIso) {
  return { id: `${profile.handle}|${kind}|${key}`, handle: profile.handle, name: profile.name, kind, title, earnedAt: earnedAt ?? null, firstSeen: nowIso };
}

// Old keys first, then new ones in the order Trailhead sent them, without repeats
function union(oldKeys = [], newKeys) {
  return [...new Set([...oldKeys, ...newKeys])];
}
