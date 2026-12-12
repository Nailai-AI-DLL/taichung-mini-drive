// Node 22: node tools/research/entry-regression.mjs docs/qa/street-refinement-2026-12-12/frontage <new-frontage> [output-dir]
// Compare measured sweeps, not reconstructions from rounded historical normals.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [base, current, out = current] = process.argv.slice(2).filter((arg) => arg !== '--7c' && arg !== '--8a');
assert(base && current, 'Usage: node entry-regression.mjs <baseline-frontage> <new-frontage> [output-dir] [--7c|--8a]');
const count = (rows, test) => rows.filter(test).length;
const key = (...fields) => fields.join('/');
const location = (r) => key(r.cx, r.cz, r.building, r.roadId);
const geometry = (f) => key(location(f), f.x, f.z, f.width_m, f.depth_m, f.bays, f.normalX, f.normalZ);
const route = (e) =>
  e.centerPass === '1' ? 'center' : e.offsetPass === '1' ? 'offset' : e.pathPass === '1' ? 'path' : 'blocked';
const passed = (e) => e.route !== 'blocked';
const routeFields = ['via', 'sourceBay', 'pathPass'];

function read(dir, name, required, hashes) {
  const text = readFileSync(join(dir, name + '.csv'), 'utf8');
  hashes[name] = createHash('sha256').update(text).digest('hex');
  const [head, ...lines] = text.trim().split(/\r?\n/);
  const fields = head.split(',');
  for (const field of required) assert(fields.includes(field), name + ' missing ' + field);
  if (name === 'entries' && routeFields.some((f) => fields.includes(f)))
    assert(
      routeFields.every((f) => fields.includes(f)),
      'incomplete path fields',
    );
  // frontage-space emits one record per line. Accept quoted fields in the optional route metadata.
  return lines.map((line, i) => {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1],
    );
    assert.equal(cells.length, fields.length, name + ' line ' + (i + 2));
    return Object.fromEntries(fields.map((f, j) => [f, cells[j]]));
  });
}

// Two separate 6C-2 fronts share building 19620599, road, chunk and bay number.
// Use the rounded tangent only to disambiguate rows *within* one file pair, never to join versions.
function belongs(f, e) {
  if (+e.bay > +f.bays) return false;
  const s = +f.width_m * ((+e.bay - 0.5) / +f.bays - 0.5);
  const t = s / Math.hypot(+f.normalX, +f.normalZ);
  return Math.hypot(+f.x - t * f.normalZ - e.x, +f.z + t * f.normalX - e.z) <= 0.002 + 0.0008 * Math.abs(s);
}
function load(dir) {
  const hashes = {},
    common = ['cx', 'cz', 'building', 'roadId', 'x', 'z'];
  const fronts = read(dir, 'fronts', [...common, 'width_m', 'depth_m', 'bays', 'normalX', 'normalZ'], hashes);
  const entries = read(dir, 'entries', [...common, 'bay', 'centerPass', 'offsetM', 'offsetPass'], hashes);
  const byLocation = Map.groupBy(fronts, location),
    byBuilding = Map.groupBy(fronts, (f) => f.building);
  const byFront = new Map(),
    byKey = new Map();
  for (const f of fronts) {
    f.key = geometry(f);
    assert(!byFront.has(f.key), 'ambiguous front ' + f.key);
    assert(Number.isInteger(+f.bays) && +f.bays > 0);
    f.slots = new Set();
    byFront.set(f.key, f);
  }
  for (const e of entries) {
    const options = (byLocation.get(location(e)) ?? []).filter((f) => belongs(f, e));
    assert.equal(options.length, 1, 'entry does not uniquely identify a front ' + key(location(e), e.bay, e.x, e.z));
    const f = options[0],
      bay = +e.bay;
    assert(Number.isInteger(bay) && bay >= 1 && !f.slots.has(bay), 'duplicate or invalid bay ' + f.key);
    f.slots.add(bay);
    assert(
      ['0', '1'].includes(e.centerPass) && [e.offsetPass, e.pathPass ?? ''].every((v) => ['', '0', '1'].includes(v)),
    );
    e.front = f;
    e.key = key(f.key, bay, e.x, e.z);
    e.route = route(e);
    byKey.set(e.key, e);
  }
  for (const f of fronts) assert.equal(f.slots.size, +f.bays, 'incomplete front ' + f.key);
  assert.equal(entries.length, byKey.size);
  return {
    entries,
    byKey,
    byFront,
    byBuilding,
    summary: {
      fronts: fronts.length,
      bays: entries.length,
      accessible: count(entries, passed),
      blocked: count(entries, (e) => !passed(e)),
      center: count(entries, (e) => e.route === 'center'),
      offsetOnly: count(entries, (e) => e.route === 'offset'),
      pathOnly: count(entries, (e) => e.route === 'path'),
      pathPass: count(entries, (e) => e.pathPass === '1'),
      hashes,
    },
  };
}

const old = load(base),
  next = load(current);
const compare8A = process.argv.includes('--8a');
const compare7C = process.argv.includes('--7c');
assert.deepEqual(
  [old.summary.fronts, old.summary.bays, old.summary.blocked],
  compare8A ? [16638, 26476, 273] : compare7C ? [16637, 26471, 279] : [16673, 26552, 307],
  compare8A ? 'expected complete 8A baseline' : compare7C ? 'expected complete 7C baseline' : 'expected complete 6C-2 baseline',
);
function reason(e, other) {
  if (other.byFront.has(e.front.key)) return 'bayPosition';
  const faces = other.byBuilding.get(e.building);
  if (!faces) return 'buildingNotInFronts';
  const sameRoad = faces.filter((f) => f.roadId === e.roadId);
  if (!sameRoad.length) return 'roadChanged';
  if (!sameRoad.some((f) => f.bays === e.front.bays)) return 'bayCountChanged';
  return 'frontGeometryOrChunk';
}
function change(a, b) {
  if (!a) return 'new';
  if (!b) return 'retired';
  if (passed(a) !== passed(b)) return passed(a) ? 'lost' : 'recovered';
  if (!passed(a)) return 'stillBlocked';
  if (['centerPass', 'offsetM', 'offsetPass', 'sourceId', ...routeFields].some((k) => (a[k] ?? '') !== (b[k] ?? '')))
    return 'routeChanged';
  return 'stable';
}
function compare(a, b) {
  const e = a ?? b,
    f = e.front;
  return {
    cx: e.cx,
    cz: e.cz,
    building: e.building,
    roadId: e.roadId,
    bay: e.bay,
    x: e.x,
    z: e.z,
    frontX: f.x,
    frontZ: f.z,
    widthM: f.width_m,
    depthM: f.depth_m,
    bays: f.bays,
    normalX: f.normalX,
    normalZ: f.normalZ,
    status: change(a, b),
    unmatched: a && b ? '' : reason(e, a ? next : old),
    oldRoute: a?.route,
    newRoute: b?.route,
    oldCenter: a?.centerPass,
    newCenter: b?.centerPass,
    oldOffsetM: a?.offsetM,
    newOffsetM: b?.offsetM,
    oldOffsetPass: a?.offsetPass,
    newOffsetPass: b?.offsetPass,
    via: b?.via,
    sourceId: b?.sourceId,
    sourceBay: b?.sourceBay,
    pathPass: b?.pathPass,
    firstObstacle: b?.firstObstacle,
    obstacleChunk: b?.obstacleChunk,
    obstacleBuildings: b?.obstacleBuildings,
  };
}
const rows = old.entries.map((a) => compare(a, next.byKey.get(a.key)));
const added = next.entries.filter((b) => !old.byKey.has(b.key)).map((b) => compare(null, b));
const retired = rows.filter((r) => r.status === 'retired');
const comparable = rows.filter((r) => r.status !== 'retired');
const fixed = rows.filter((r) => r.oldRoute === 'blocked');
const changes = [...rows.filter((r) => !['stable', 'stillBlocked'].includes(r.status)), ...added];
const paths = [...comparable, ...added].filter((r) => r.pathPass === '1');
const grouped = (list, fn) =>
  Object.fromEntries(Object.entries(Object.groupBy(list, fn)).map(([k, v]) => [k, v.length]));
const recovered = fixed.filter((r) => r.status === 'recovered'),
  lost = rows.filter((r) => r.status === 'lost');
const summary = {
  method: {
    pairing:
      '使用原始兩表的區塊、建物、道路、門面中心、寬深、法向、開間數、序號和開間座標逐值配對。精度限於 CSV。門面配置變動分列退樣及新增。',
    access:
      '依直進、偏移、轉彎的順序採第一個通過項。pathPass=1 的實測替代路線另列，重複通過不累加。未通過只表示所測路線受阻。',
    scope: `固定 ${old.summary.blocked} 筆不含原本可通行但本次失去通行的樣本。退樣不計改善，新增不計恢復。建物缺席只指未列入門面表。`,
  },
  baseline: old.summary,
  current: next.summary,
  comparable: {
    fronts: count([...old.byFront.keys()], (k) => next.byFront.has(k)),
    bays: comparable.length,
    oldAccessible: count(comparable, (r) => r.oldRoute !== 'blocked'),
    newAccessible: count(comparable, (r) => r.newRoute !== 'blocked'),
    recovered: recovered.length,
    lost: lost.length,
    changes: grouped(comparable, (r) => r.status),
  },
  fixed: {
    n: fixed.length,
    matched: fixed.length - count(fixed, (r) => r.status === 'retired'),
    recovered: recovered.length,
    recoveredBy: grouped(recovered, (r) => r.newRoute),
    stillBlocked: count(fixed, (r) => r.status === 'stillBlocked'),
    retired: count(fixed, (r) => r.status === 'retired'),
  },
  retired: {
    n: retired.length,
    byRoute: grouped(retired, (r) => r.oldRoute),
    reasons: grouped(retired, (r) => r.unmatched),
  },
  added: { n: added.length, byRoute: grouped(added, (r) => r.newRoute), reasons: grouped(added, (r) => r.unmatched) },
  paths: {
    attempted: count(next.entries, (e) => !!e.pathPass),
    n: paths.length,
    byVia: grouped(paths, (r) => r.via || 'unspecified'),
    byStatus: grouped(paths, (r) => r.status),
  },
};
const { fixed: t, comparable: c } = summary;
assert.equal(t.n, t.recovered + t.stillBlocked + t.retired);
assert.equal(c.newAccessible - c.oldAccessible, c.recovered - c.lost);
assert.equal(old.summary.bays, c.bays + retired.length);
assert.equal(next.summary.bays, c.bays + added.length);
assert.equal(next.summary.blocked, t.stillBlocked + c.lost + count(added, (r) => r.newRoute === 'blocked'));
assert.equal(next.summary.pathPass, paths.length);

mkdirSync(out, { recursive: true });
const columns = Object.keys(rows[0]);
const cell = (v) => (/[",\r\n]/.test(v ?? '') ? '"' + String(v).replaceAll('"', '""') + '"' : (v ?? ''));
function csv(name, list) {
  const lines = [columns.join(','), ...list.map((r) => columns.map((k) => cell(r[k])).join(','))];
  writeFileSync(join(out, name + '.csv'), '\ufeff' + lines.join('\n') + '\n');
}
csv('entry-regression', fixed);
csv('entry-changes', changes);
csv('entry-routes', paths);
csv(
  'entry-unresolved',
  [...comparable, ...added].filter((r) => r.newRoute === 'blocked'),
);
writeFileSync(join(out, 'entry-regression.json'), JSON.stringify(summary, null, 2) + '\n');
console.log({ comparable: c, fixed: t, retired: retired.length, added: added.length, paths: paths.length });
