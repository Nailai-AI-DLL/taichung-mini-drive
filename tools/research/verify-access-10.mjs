// node tools/research/verify-access-10.mjs [access 目錄]。由固定 271 列重新對照新增與原有路徑。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sectionBaselines } from './section-baselines.mjs';
const base = sectionBaselines['10A'].path;
const dir = process.argv[2] ?? join(base, '..', 'access');
const read = (name, root = dir) => readFileSync(join(root, name), 'utf8');
const json = (name, root) => JSON.parse(read(name + '.json', root));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const csv = (name, root) => {
  const [h, ...lines] = read(name + '.csv', root)
    .trim()
    .split(/\r?\n/);
  return lines.map((l) => {
    const cols = l.split(',');
    return Object.fromEntries(h.split(',').map((k, i) => [k, cols[i]]));
  });
};
const stats = json('frontage/summary'),
  prev = json('frontage/summary', base);
const r = json('frontage/entry-regression');
for (const [key, root] of [
  ['baseline', base],
  ['current', dir],
]) {
  for (const table of ['fronts', 'entries'])
    assert.equal(sha(join(root, 'frontage', table + '.csv')), r[key].hashes[table]);
}
assert.deepEqual(r.baseline, json('frontage/entry-regression', base).current);
assert.deepEqual(r.fixed, {
  n: 271,
  matched: 271,
  recovered: 43,
  recoveredBy: { center: 38, path: 5 },
  stillBlocked: 228,
  retired: 0,
});
assert.equal(r.comparable.lost + r.added.n + r.retired.n, 0);
assert.equal(r.current.accessible, 26224);
const key = (host, bay) => host + '/' + bay;
const index = (row) => key(row.building, row.bay);
const old = csv('frontage/entry-unresolved', base).map(index).sort();
const changes = csv('frontage/entry-changes'),
  unresolved = csv('frontage/entry-unresolved');
assert.deepEqual(changes.concat(unresolved).map(index).sort(), old);
assert(changes.every((e) => e.status === 'recovered' && e.oldRoute === 'blocked'));
assert(unresolved.every((e) => e.status === 'stillBlocked'));
const review = json('passage-review'),
  selected = review.filter((e) => e.status === 'candidate');
assert.deepEqual(review.map((e) => key(e.host, e.bay)).sort(), old);
assert.equal(review.filter((e) => e.gov?.struct === '3' && e.gov.floors === 1).length, 86);
assert.equal(selected.length, 38);
assert(
  selected.every(
    (e) => e.gov?.struct === '3' && e.gov.floors === 1 && e.roadGapM >= 0.32 && e.startM >= e.passageM + 0.359,
  ),
);
const selectedKeys = selected.map((e) => key(e.host, e.bay)).sort();
assert.deepEqual(
  changes
    .filter((e) => e.newRoute === 'center')
    .map(index)
    .sort(),
  selectedKeys,
);
const rules = json('front-passages', 'src/world/gen');
assert.equal(rules.length, 17);
assert.deepEqual(
  rules
    .flatMap((r) =>
      r.targets.map((t) => {
        const id = t.front.split('/')[0];
        const e = selected.find((e) => e.host === +id && e.bay === t.bay + 1);
        assert(e && e.id === r.id && e.cell === r.shopCell && e.obstacle === r.cell);
        return key(id, t.bay + 1);
      }),
    )
    .sort(),
  selectedKeys,
);
const sweeps = json('sweeps');
assert.deepEqual(sweeps.failures, []);
assert.equal(sweeps.tiles, 134);
assert.equal(sweeps.unloaded, 38);
assert.deepEqual(sweeps.entries.map((e) => key(e.host, e.bay)).sort(), selectedKeys);
assert(
  sweeps.entries.every((e) => Math.abs(e.width - 1.36) < 0.005 && e.height >= 2.3 && e.sweeps === 6 + 6 * e.alt.length),
);
assert.deepEqual(
  sweeps.entries.flatMap((e) => e.alt.map((b) => key(e.host, b))).sort(),
  changes
    .filter((e) => e.newRoute === 'path')
    .map(index)
    .sort(),
);
const routes = json('frontage/routes');
assert.deepEqual(routes, json('arcade-routes', 'src/world/gen'));
assert.equal(routes.length, 48);
for (const plan of json('frontage/routes', base))
  assert.deepEqual(
    routes.find((t) => t.target === plan.target && t.bay === plan.bay),
    plan,
  );
for (const field of ['pathCandidates', 'pathPass', 'pathRecovered']) assert.equal(stats[field], routes.length);
for (const field of [
  'footprintM2',
  'buildings',
  'residentialPortals',
  'sharedWalls',
  'sharedSweep',
  'fronts',
  'bays',
  'vertical',
  'sourceSigns',
  'tiles',
  'chunks',
])
  assert.deepEqual(stats[field], prev[field]);
assert(Math.abs(stats.upperSectionM2 - prev.upperSectionM2) < 0.01);
assert.equal(stats.horizontal.faces, prev.horizontal.faces);
assert.equal(stats.horizontal.clear - prev.horizontal.clear, 36);
const links = json('arcade-seams');
assert.deepEqual(links.failures, []);
assert.equal(links.pairs, stats.sharedWalls);
assert.equal(links.clear, 210);
assert.equal(links.reloaded, 58);
assert.equal(links.sealed, 58);
assert.equal(links.unloaded, 105);
const before = json('before/capture'),
  after = json('after/capture'),
  views = json('views');
assert.deepEqual(before.errors.concat(after.errors), []);
assert.equal(views.length, 10);
for (const [i, [name]] of views.entries()) {
  const a = before.results[i],
    b = after.results[i];
  assert.equal(a.name, name);
  for (const field of ['name', 'view', 'night', 'calls']) assert.deepEqual(b[field], a[field]);
  const paths = ['before', 'after'].map((t) => join(dir, t, name + '.jpg'));
  assert.notEqual(sha(paths[0]), sha(paths[1]));
}
console.log({
  paired: r.comparable.bays,
  recovered: r.fixed.recoveredBy,
  lost: r.comparable.lost,
  blocked: r.current.blocked,
  headers: stats.horizontal.clear,
  sweeps: sweeps.entries.reduce((n, e) => n + e.sweeps, 0),
  views: views.length,
});
