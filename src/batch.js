// Round-robin batching: each hourly run checks the next `size` people, wrapping to the start.
// The free plan allows 50 subrequests per run, and each person costs one Trailhead request.

export const BATCH_SIZE = 20;

// Returns { handles, next }: who to check now, and the cursor for the next run.
// A cursor that is no longer valid (the list got shorter, or it was never saved) starts over at 0.
export function pickBatch(team, cursor, size = BATCH_SIZE) {
  const n = team.length;
  if (n === 0 || size <= 0) return { handles: [], next: 0 };
  const start = Number.isInteger(cursor) && cursor >= 0 && cursor < n ? cursor : 0;
  const count = Math.min(size, n); // a small team is checked once per run, never twice
  const handles = [];
  for (let i = 0; i < count; i++) handles.push(team[(start + i) % n]);
  return { handles, next: (start + count) % n };
}
