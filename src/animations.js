// The pre-rendered congrats animations and how one is picked for a post.
// The files themselves come in step 3b (scripts/render-cards/ → public/cards/); until then the
// catalog is empty and cards are built without an image.

// { id, kind: 'cert' | 'agentblazer' | 'multi', file: path under public/, alt }
export const CATALOG = [];

export const RECENT_LIMIT = 3; // how many recent picks to avoid repeating

// Picks a design for `kind`, avoiding the ids in `recent` (newest last) when there's a choice.
// Returns { card, recent } where `recent` is the updated list to save, or { card: null, recent }
// when no design exists for the kind yet.
export function pickAnimation(kind, recent = [], { catalog = CATALOG, random = Math.random, limit = RECENT_LIMIT } = {}) {
  const designs = catalog.filter((c) => c.kind === kind);
  if (!designs.length) return { card: null, recent };
  const fresh = designs.filter((c) => !recent.includes(c.id));
  // If every design was used recently, fall back to the least recent one rather than repeat the newest
  const card = fresh.length
    ? fresh[Math.floor(random() * fresh.length)]
    : designs.reduce((oldest, c) => (recent.indexOf(c.id) < recent.indexOf(oldest.id) ? c : oldest));
  const updated = [...recent.filter((id) => id !== card.id), card.id].slice(-limit);
  return { card, recent: updated };
}

// The public URL of a design, served by the Worker as a static asset.
export const animationUrl = (card, origin) => new URL(card.file, origin).href;
