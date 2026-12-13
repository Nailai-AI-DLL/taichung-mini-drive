// 圖面用途僅用在地面底色，沒有停車格、可進入性、正在施工與否或現場材質的含義。
export const order = ['parking', 'works', 'orchard', 'rice', 'field', 'campus', 'industrial'];

export function groundUse(t) {
  if (
    !t ||
    t.area === 'no' ||
    (t.building && t.building !== 'no') ||
    t['building:part'] ||
    (t.layer && t.layer !== '0') ||
    (t.level && t.level !== '0') ||
    (t.indoor && t.indoor !== 'no') ||
    (t.covered && t.covered !== 'no') ||
    (t.location && t.location !== 'surface') ||
    (t.tunnel && t.tunnel !== 'no') ||
    (t.bridge && t.bridge !== 'no')
  )
    return;
  if (t.amenity === 'parking') return t.parking === 'surface' ? 'parking' : undefined;
  if (t.landuse === 'construction') return 'works';
  if (['orchard', 'vineyard', 'plant_nursery'].includes(t.landuse)) return 'orchard';
  if (t.landuse === 'farmland' && t.crop === 'rice') return 'rice';
  if (['farmland', 'allotments'].includes(t.landuse)) return 'field';
  if (['school', 'university', 'college', 'kindergarten'].includes(t.amenity)) return 'campus';
  if (t.landuse === 'industrial') return 'industrial';
  // 棕地、待開發地等空地沿用既有灰底。
}

const same = (a, b) => a.lon === b.lon && a.lat === b.lat;
const valid = (ps) => ps?.length >= 2 && ps.every((p) => Number.isFinite(p?.lon) && Number.isFinite(p?.lat));
// Overpass out geom 的 relation 成員可能分段、反向。不猜測斷點，也不把缺失內環當成實心面。
function joinRings(lines) {
  const open = lines.map((r) => r.slice()),
    rings = [];
  while (open.length) {
    const r = open.pop();
    while (!same(r[0], r.at(-1))) {
      const found = open.filter((t) => same(r.at(-1), t[0]) || same(r.at(-1), t.at(-1)));
      if (found.length !== 1) return;
      const [s] = open.splice(open.indexOf(found[0]), 1);
      if (!same(r.at(-1), s[0])) s.reverse();
      r.push(...s.slice(1));
    }
    if (r.length < 4) return;
    rings.push(r.slice(0, -1));
  }
  return rings;
}

export function boundaries(e) {
  if (e.type === 'way') {
    const q = e.geometry;
    if (valid(q) && q.length >= 4 && same(q[0], q.at(-1))) return { outer: [q.slice(0, -1)], inner: [] };
    return;
  }
  if (
    e.type !== 'relation' ||
    e.tags.type !== 'multipolygon' ||
    !e.members?.length ||
    e.members.some((m) => m.type !== 'way' || !['outer', 'inner'].includes(m.role) || !valid(m.geometry))
  )
    return;
  const rings = (role) => joinRings(e.members.filter((m) => m.role === role).map((m) => m.geometry));
  const outer = rings('outer'),
    inner = rings('inner');
  if (outer?.length && inner) return { outer, inner };
}
