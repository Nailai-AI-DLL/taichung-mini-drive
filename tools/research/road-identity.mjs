// Keep the original envelope for comparison. Only detach separate, non-matching minor roads
// when a named primary carriageway is positively identified on the same transect.
const minor = new Set(['residential', 'service', 'living_street']);
const overlaps = ([a, b], [c, d]) => Math.min(b, d) - Math.max(a, c) > 0.01;
const normalized = (name) => name?.replaceAll('台', '臺').trim();

export function identifyStreet(q, name, nominal, envelope) {
  if (!envelope || !name || !q.reference) return envelope;
  const ways = Object.values(q.ways);
  const parts = q.live.map((range) => {
    const roads = ways.filter((w) => w.ap.some((r) => overlaps(range, r)));
    const named = roads.some((w) => normalized(w.name) === normalized(name));
    return { range, named, separate: !named && roads.length > 0 && roads.every((w) => minor.has(w.kind)) };
  });
  const original = parts.filter((p) => overlaps(p.range, envelope));
  const core = original.filter((p) => p.named && overlaps(p.range, q.reference));
  if (!core.length) return envelope;
  const keep = original.filter((p) => !p.separate || overlaps(p.range, q.reference));
  // Opposite banks or separated carriageways can exceed the historical gap limit.
  // Only join a same-name pair on opposite sides and predominantly inside the surveyed outer edges.
  const bounded = parts.filter(
    ({ named, range: [a, b] }) => named && Math.min(b, q.reference[1]) - Math.max(a, q.reference[0]) >= 0.7 * (b - a),
  );
  if (nominal >= 20 && bounded.length >= 2 && bounded[0].range[1] < 0 && bounded.at(-1).range[0] > 0) {
    const width = bounded.at(-1).range[1] - bounded[0].range[0];
    if (Math.abs(width - nominal) <= nominal * 0.12) keep.push(...bounded);
  }
  return [Math.min(...keep.map((p) => p.range[0])), Math.max(...keep.map((p) => p.range[1]))];
}
