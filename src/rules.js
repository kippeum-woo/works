export const OVERFLOW_GRACE_MS = 1500;
export const MERGE_POINTS = (tier) => (tier + 1) * 10;

export function tierSize(index, count, bounds = {}) {
  const min = bounds.min ?? 48;
  const max = bounds.max ?? 176;
  if (count <= 1) return min;
  return min + ((max - min) * index) / (count - 1);
}

export function fitAspect(aspect, maxSide) {
  const safe = aspect > 0 ? aspect : 1;
  if (safe >= 1) return { width: maxSide, height: maxSide / safe };
  return { width: maxSide * safe, height: maxSide };
}

export function addDistinct(list, id, frozen) {
  if (frozen || id == null || list.includes(id)) return list;
  return [...list, id];
}

export function removeAt(list, index, frozen) {
  if (frozen || index < 0 || index >= list.length) return list;
  return list.filter((_, item) => item !== index);
}

export function moveItem(list, index, delta, frozen) {
  if (frozen) return list;
  const next = index + delta;
  if (index < 0 || index >= list.length || next < 0 || next >= list.length) return list;
  const copy = list.slice();
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  return copy;
}

export function takeDrop(queue) {
  return { tier: queue[0], queue: queue.slice(1) };
}

export function resolveMerges(pieces, pairs, tierCount) {
  const byId = new Map(pieces.map((piece) => [piece.id, piece]));
  const consumed = new Set();
  const removed = [];
  const spawned = [];
  const awards = [];
  for (const pair of pairs) {
    const [a, b] = pair;
    if (a === b || consumed.has(a) || consumed.has(b)) continue;
    const left = byId.get(a);
    const right = byId.get(b);
    if (!left || !right || left.tier !== right.tier) continue;
    if (left.tier >= tierCount - 1) continue;
    consumed.add(a);
    consumed.add(b);
    removed.push(a, b);
    const tier = left.tier + 1;
    const id = pair[2] || `merge-${a}-${b}`;
    const x = pair[3] ?? (left.x + right.x) / 2;
    const y = pair[4] ?? (left.y + right.y) / 2;
    spawned.push({ id, tier, x, y });
    awards.push({ id, tier, points: MERGE_POINTS(tier) });
  }
  const score = awards.reduce((sum, award) => sum + award.points, 0);
  return { removed, spawned, awards, score };
}

export function markOverflow(pieces, lineY, now, graceMs = OVERFLOW_GRACE_MS) {
  let ended = false;
  const next = pieces.map((piece) => {
    if (!(piece.top < lineY)) return { ...piece, aboveSince: null };
    const aboveSince = piece.aboveSince ?? now;
    if (now - aboveSince >= graceMs) ended = true;
    return { ...piece, aboveSince };
  });
  return { pieces: next, ended };
}
