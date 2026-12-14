// Preapproved congrats text: the fallback when AI text is off or fails its safety check (step 5),
// and the offer after 3 rejects (step 4). Pure functions; randomness is passed in so tests can fix it.

import TEMPLATES from './messages.json' with { type: 'json' };

export { TEMPLATES };

// How an achievement reads in a post. Trailhead's Agentblazer titles are short ("Legend"),
// so the path name and the yearly edition are added: "Agentblazer Legend (2026)".
export function achievementLabel(item) {
  if (item.kind !== 'agentblazer') return item.title;
  const level = String(item.title).replace(/^Agentblazer\s+/i, '');
  return item.edition ? `Agentblazer ${level} (${item.edition})` : `Agentblazer ${level}`;
}

// Groups news items by person, keeping the order people first appear in.
// Returns [{ handle, name, items: [newsItem] }]
export function groupByPerson(items) {
  const people = new Map();
  for (const item of items) {
    if (!people.has(item.handle)) people.set(item.handle, { handle: item.handle, name: item.name, items: [] });
    people.get(item.handle).items.push(item);
  }
  return [...people.values()];
}

// "A", "A and B", "A, B and C"
export function joinAnd(parts) {
  if (parts.length <= 1) return parts.join('');
  return `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

// Which template list fits the day: several people → "multi"; one person → "cert" if they
// earned any cert, otherwise "agentblazer". The animation picker uses the same rule.
export function mainKind(items) {
  const people = groupByPerson(items);
  if (people.length > 1) return 'multi';
  return items.some((item) => item.kind === 'cert') ? 'cert' : 'agentblazer';
}

// Replaces {placeholders} with values. An unknown placeholder is left as it is, so a typo in a
// template shows up in review instead of silently disappearing.
export function fillTemplate(template, values) {
  return template.replace(/\{(\w+)\}/g, (match, key) => (key in values ? String(values[key]) : match));
}

// A preapproved message for today's news. random() returns a number in [0, 1), like Math.random.
export function preapprovedText(items, { random = Math.random, templates = TEMPLATES } = {}) {
  if (!items.length) throw new Error('No news to write about');
  const kind = mainKind(items);
  const list = templates[kind];
  const template = list[Math.floor(random() * list.length)];
  const people = groupByPerson(items);
  if (kind === 'multi') return fillTemplate(template, { count: people.length });
  const [person] = people;
  return fillTemplate(template, { name: person.name, title: joinAnd(person.items.map(achievementLabel)) });
}
