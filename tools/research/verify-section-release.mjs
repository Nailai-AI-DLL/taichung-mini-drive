// 讀取原始編號與同源建物，避免因退樣、改名或退出配對而報成改善。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sections } from './section-candidates.mjs';
import { sectionBaselines } from './section-baselines.mjs';

export function verifySectionRelease(dir, baseline, recovered, archivedRoutesSha) {
  assert(['8A', '9A'].includes(baseline));
  const historical = baseline === '8A';
  const { path: base, masked, entries } = sectionBaselines[baseline];
  const read = (file, root = dir) => readFileSync(join(root, file), 'utf8');
  const data = (file, root) => JSON.parse(read(file + '.json', root));
  const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  const index = sha('public/map/range-a/index.json');
  const world = sha('public/map/range-a/world.json');
  const widths = sections(read('current.csv'));
  const old = sections(read('current.csv', base));
  assert.equal(old.size, 11911);
  const candidates = data('section-candidates');
  assert.equal(candidates.method, 'threeStations');
  assert.equal(candidates.hashes.index, index);
  assert.equal(candidates.hashes.baseline, sha(join(base, 'current.csv')));
  assert.equal(candidates.hashes.current, sha(join(dir, 'current.csv')));
  const high = (r) => Math.abs(r.delta) > 2;
  assert.equal([...old.values()].filter(high).length, historical ? 721 : 671);
  const fixed = [],
    lost = [],
    fresh = [],
    added = [];
  for (const [id, a] of old) {
    const b = widths.get(id);
    if (!b) {
      lost.push(id);
      continue;
    }
    for (const key of ['x', 'z', 'heading', 'road', 'district', 'gov_span', 'ref_width'])
      assert.equal(b[key], a[key], String(id));
    if (high(a) && !high(b)) fixed.push(id);
    if (!high(a) && high(b)) fresh.push(id);
  }
  for (const id of widths.keys()) if (!old.has(id)) added.push(id);
  assert.equal(fixed.length, recovered);
  assert.deepEqual(lost, []);
  assert.deepEqual(added, []);
  assert.deepEqual(fresh, []);
  const wide = read('wide-regression.csv').trim().split(/\r?\n/);
  const header = wide.shift().replaceAll('"', '').split(',');
  const verified = wide
    .map((line) => line.split(',').map((s) => s.replaceAll('"', '')))
    .filter((r) => r[header.indexOf('group')] === 'fixed');
  assert.equal(verified.length, 139);
  assert(
    verified.every(
      (r) => r[header.indexOf('vector_status_after')] === 'ok' && Math.abs(+r[header.indexOf('error_after')]) <= 2,
    ),
  );
  const delta = data('building-delta'),
    follow = data('setback-followup'),
    sides = data('spacing').sides;
  assert.equal(delta.old.sha256, data('building-delta', base).current.sha256);
  assert.equal(delta.current.sha256, world);
  assert.equal(delta.baselineProfilesHash, sha(join(base, 'sections.json')));
  assert.equal(delta.profilesHash, sha(join(dir, 'sections.json')));
  assert.equal(delta.checks.verifiedBaselineAreas, masked);
  assert(delta.checks.verifiedProfileGeometry && delta.checks.verifiedLineage);
  assert.equal(delta.global.removed + delta.global.worse, 0);
  assert.equal(follow.total, masked);
  assert(follow.corrected > 0);
  assert.equal(follow.worse + follow.unmatched + follow.newOverlapHalf, 0);
  assert.equal(sides.maskedFaceShift, follow.currentMasked);
  assert.equal(sides.gameOverlapHalf + sides.asphaltOverlapHalf, 0);
  const entry = data('frontage/entry-regression'),
    arcade = data('arcade-seams');
  assert.equal(entry.fixed.n, entries[2]);
  assert.equal(entry.comparable.lost, 0);
  assert.equal(entry.current.bays, entry.current.accessible + entry.current.blocked);
  for (const key of ['entries', 'fronts']) {
    assert.equal(entry.baseline.hashes[key], sha(join(base, 'frontage', key + '.csv')));
    assert.equal(entry.current.hashes[key], sha(join(dir, 'frontage', key + '.csv')));
  }
  const routesFile = 'src/world/gen/arcade-routes.json';
  assert.equal(sha(join(dir, 'frontage/routes.json')), archivedRoutesSha ?? sha(routesFile));
  if (archivedRoutesSha) {
    // 已封存的規劃仍須逐筆存在。後續增補的路徑由該期全圖報告另外逐筆核對。
    const current = JSON.parse(readFileSync(routesFile, 'utf8'));
    const byBay = new Map(current.map((r) => [r.target + '#' + r.bay, r]));
    assert.equal(current.length, byBay.size);
    for (const r of data('frontage/routes')) assert.deepEqual(byBay.get(r.target + '#' + r.bay), r);
  }
  assert.equal(arcade.sweeps, arcade.clear);
  assert.equal(arcade.pairs, data('frontage/summary').sharedWalls);
  assert.deepEqual(arcade.failures, []);
  const space = data('space/summary'),
    mesh = data('space/mesh');
  assert.equal(space.hashes.world, world);
  assert.equal(space.sha256, sha('src/world/gen/open-space.json'));
  assert.equal(space.maxOverlapM2 + space.maxObstacleM2 + mesh.belowGround + mesh.outside, 0);
  const marks = data('mark-summary').stats;
  assert.equal(marks.sha256, world);
  assert.equal(marks.version, readFileSync('map-data.lock', 'utf8').match(/^commit=(.+)$/m)[1]);
  if (historical) {
    // 柳川東路二段 63 巷，白實線的端點在 40 cm 寬的停止線內。保留中心線相交紀錄。
    assert.equal(marks.crossingDistinctPairs, 1);
    assert.deepEqual(marks.crossing, { 'stop+white_solid': 1 });
    const joint = read('mark-crossings.csv').trim().split(/\r?\n/);
    assert.equal(joint.length, 2);
    const [type, angle, stop, edge, , , , , road, , , depth] = joint[1].replaceAll('"', '').split(',');
    assert.equal(type, 'stop+white_solid');
    assert.equal(road, '596300720');
    assert(+angle > 85 && +depth > 0 && +depth < 0.2);
    const { street } = JSON.parse(readFileSync('public/map/range-a/world.json', 'utf8'));
    assert.equal(street.strips[stop].m[0].w, 40);
    assert.equal(street.strips[edge].m[0].w, 10);
  } else {
    assert.equal(marks.crossingDistinctPairs, 0);
    assert.deepEqual(marks.crossing, {});
    assert.equal(read('mark-crossings.csv').trim().split(/\r?\n/).length, 1);
    assert.equal(marks.terrain.roadAbove2cm + marks.terrain.allRoadsBelow2cm, 0);
    assert(Object.values(marks.coverage).every((c) => !c.onMedianGreenM && !c.onCrosswalkM && !c.underTerrainM));
  }
  assert.equal(
    marks.crossingInterior025Pairs +
      marks.render.missing.length +
      marks.yellow.stripsOver2cm +
      marks.gaps.pavedBlank +
      marks.spacing.over10MM,
    0,
  );
  assert(Object.values(marks.coverage).every((c) => !c.offAsphaltM));
  const lane = data('traffic-width');
  assert.equal(lane.indexSha256, index);
  assert(Object.values(lane.checks).every(Boolean));
  const plans = data('traffic-lanes');
  assert.equal(plans.indexSha256, index);
  assert.equal(plans.stat.miss + plans.stat.jumps, 0);
  for (const count of [15, 30, 45]) {
    const { summary, runs } = data('signal-' + count);
    assert.equal(summary.cars, count);
    assert.equal(summary.conflicts, 0);
    assert.equal(runs.filter((r) => r.withSignals).length, 3);
    assert(runs.every((r) => !r.bad.length && !r.overlapPairs && !r.lostWaiting));
  }
  const routes = data('routes'),
    drive = data('drive');
  assert.equal(routes.length, delta.auditedSections);
  assert.deepEqual(drive.errors, []);
  assert.deepEqual(
    drive.results.map((r) => r.id),
    routes.map((r) => r.id),
  );
  assert(
    drive.results.every((r) => r.passed && r.progress >= 12 && r.maxDrift < 0.85 && r.maxStep < 2 && !r.autoRight),
  );
  const views = (p) => {
    const { results, errors } = data(p + '/capture');
    assert.deepEqual(errors, []);
    assert.equal(results.length, data('views').length);
    return results.map(({ name, view, night }) => {
      assert(readFileSync(join(dir, p, name + '.jpg')).readUInt16BE() === 0xffd8);
      return { name, view, night };
    });
  };
  assert.deepEqual(views('before'), views('after'));
  const report = {
    fixed: fixed.length,
    lost,
    added,
    fresh,
    remaining: [...widths.values()].filter(high).length,
    corrected: follow.corrected,
    remainingSides: follow.currentMasked,
    blocked: entry.current.blocked,
    drives: routes.length,
  };
  return { report, fixed, widths, old, follow, entry, delta, routes, index, world, marks };
}
