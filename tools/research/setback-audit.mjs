// Node 22: node tools/research/setback-audit.mjs <out> [QA directory] [world.json] [building-changes-range-a.jsonl] [8A|9A]
// 從指定的全圖中站重建母體，含新命中的街側。不可只從前期的固定清單篩選。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { sectionBaselines } from './section-baselines.mjs';

const { prepareWalls } = await tsImport('../../src/world/gen/extrude.ts', import.meta.url);
const read = (file) => readFileSync(file, 'utf8');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const count = (list, fn) => list.filter(fn).length;
const tally = (list, fn) => Object.fromEntries([...Map.groupBy(list, fn)].map(([k, v]) => [k, v.length]));
const round = (n) => +n.toFixed(4);
const source = (id) => (+id < 0 ? Math.floor(-id / 1024) : +id);
const key = (r) => r.id + '/' + r.direction;
const same = (r) => r?.category === 'same';
export const masked = (r) => same(r) && Math.abs(r.faceDiff) > 2 && Math.abs(r.gapDiff) < 1;

function csv(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const columns = header.split(',');
  return lines.map((line) => {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1],
    );
    assert.equal(cells.length, columns.length, line);
    return Object.fromEntries(columns.map((name, i) => [name, cells[i]]));
  });
}
function save(dir, name, list) {
  const columns = Object.keys(list[0]);
  const cell = (v) => (v == null ? '' : /[",\r\n]/.test(v) ? '"' + String(v).replaceAll('"', '""') + '"' : v);
  writeFileSync(
    join(dir, name + '.csv'),
    '\ufeff' + [columns.join(','), ...list.map((r) => columns.map((k) => cell(r[k])).join(','))].join('\n') + '\n',
  );
}

// 原始 world 的整數分米。只消除閉點、繞向、起點及內院次序差，不吸附、不簡化、不合併來源。
function ringKey(q) {
  const n = q.length - (q[0] === q.at(-2) && q[1] === q.at(-1) ? 2 : 0);
  assert(n >= 6 && n % 2 === 0);
  let a = 0;
  for (let i = 2; i < n; i += 2) {
    if (q[i] < q[a] || (q[i] === q[a] && q[i + 1] < q[a + 1])) a = i;
  }
  let best;
  for (let i = a; i < n; i += 2) {
    if (q[i] !== q[a] || q[i + 1] !== q[a + 1]) continue;
    for (const step of [2, -2]) {
      const coordinates = [];
      for (let j = 0; j < n / 2; j++) {
        const p = (i + n + step * j) % n;
        coordinates.push(q[p], q[p + 1]);
      }
      const key = coordinates.join(',');
      if (best === undefined || key < best) best = key;
    }
  }
  return best;
}
export function outlineKey([outer, ...holes]) {
  return [ringKey(outer), ...holes.map(ringKey).sort()].join('|');
}
function overlaps(buildings, fronts, blocked) {
  const byOutline = Map.groupBy(buildings, (b) => outlineKey(b.rings));
  const groups = [...byOutline.values()].filter((group) => group.length > 1);
  const byFront = Map.groupBy(fronts, (f) => [f.x, f.z, f.normalX, f.normalZ, f.width_m, f.depth_m, f.bays].join('/'));
  const shared = [...byFront.values()].filter((group) => group.length > 1);
  // OSM 19620599 有兩個不同外環，不能只憑相同 id 把兩個門面都計入每個外環。
  const parts = new Set(groups.flat());
  const partIndex = new Map();
  buildings.forEach((b, i) => {
    if (parts.has(b)) partIndex.set(b, i);
  });
  const byMember = Map.groupBy(fronts, (f) => +f.building);
  const matchedFronts = new Map();
  const blockedByFront = Map.groupBy(blocked, frontKey);
  const membersInGroups = new Set(groups.flat().map((b) => b.id));
  const rows = groups.map((group) => {
    const members = group.map((b) => b.id);
    const sources = new Set(members.map(source));
    const [x, z] = group[0].rings[0];
    const shops = group.map((b) => (byMember.get(b.id) ?? []).filter((f) => segment(f, walls(b))));
    shops.forEach((faces, i) => faces.forEach((f) => matchedFronts.set(frontKey(f), partIndex.get(group[i]))));
    const bays = shops.map((faces) => faces.reduce((n, f) => n + (blockedByFront.get(frontKey(f))?.length ?? 0), 0));
    return {
      x: x / 10,
      z: z / 10,
      n: group.length,
      distinctSources: sources.size,
      origin: group.every((b) => b.g === 1) ? 'allGov' : group.some((b) => b.g === 1) ? 'mixed' : 'other',
      sameHeight: +group.every((b) => b.h === group[0].h),
      tagged: +group.some((b) => b.s),
      parts: group.map((b) => partIndex.get(b)).join(' '),
      ids: members.join(' '),
      sourceIds: members.map(source).join(' '),
      heightM: group.map((b) => b.h / 10).join(' '),
      types: group.map((b) => b.t).join(' '),
      shopFlags: group.map((b) => +!!b.s).join(' '),
      fronts: fronts.length ? shops.map((f) => f.length).join(' ') : null,
      blocked: fronts.length ? bays.join(' ') : null,
    };
  });
  const units = shared.flatMap((group, i) =>
    group.map((f) => ({
      group: i + 1,
      building: f.building,
      sourceId: source(f.building),
      roadId: f.roadId,
      cx: f.cx,
      cz: f.cz,
      x: f.x,
      z: f.z,
      normalX: f.normalX,
      normalZ: f.normalZ,
      widthM: f.width_m,
      depthM: f.depth_m,
      bays: f.bays,
      overlapPart: matchedFronts.get(frontKey(f)),
      blockedBays:
        blockedByFront
          .get(frontKey(f))
          ?.map((r) => r.bay)
          .join(' ') ?? '',
    })),
  );
  return {
    rows,
    units,
    report: {
      groups: rows.length,
      members: parts.size,
      distinctIds: membersInGroups.size,
      origin: tally(rows, (r) => r.origin),
      sameHeight: count(rows, (r) => r.sameHeight),
      shopTaggedGroups: count(rows, (r) => r.tagged),
      sharedFrontGroups: fronts.length ? shared.length : null,
      sharedFronts: fronts.length ? shared.flat().length : null,
      blockedInGroups: fronts.length ? count(blocked, (r) => matchedFronts.has(frontKey(r))) : null,
    },
  };
}
function stations(text) {
  const sides = new Map();
  for (const r of csv(text)) {
    assert(r.id && ['left', 'right'].includes(r.direction) && !sides.has(key(r)), key(r));
    for (const f of [
      'x',
      'z',
      'nominal',
      'refFace',
      'gameFace',
      'refGap',
      'gameGap',
      'refEdge',
      'gameEdge',
      'faceDiff',
      'edgeDiff',
      'gapDiff',
      'asphaltGap',
      'allSame',
      'continuous',
    ]) {
      r[f] = r[f] === '' ? null : Number(r[f]);
      assert(!Number.isNaN(r[f]), key(r) + ' ' + f);
    }
    assert([r.x, r.z, r.nominal, r.refEdge, r.gameEdge, r.edgeDiff].every(Number.isFinite));
    if (same(r)) {
      assert(
        r.gameId &&
          r.gameId === r.refId &&
          [r.refFace, r.gameFace, r.refGap, r.gameGap, r.faceDiff, r.gapDiff].every(Number.isFinite),
      );
      assert(Math.abs(r.faceDiff - r.edgeDiff - r.gapDiff) < 0.00021, key(r));
    }
    sides.set(key(r), r);
  }
  for (const r of sides.values()) {
    const q = sides.get(r.id + (r.direction === 'left' ? '/right' : '/left'));
    assert(q && r.x === q.x && r.z === q.z, '中站兩側不完整 ' + key(r));
    r.other = q;
  }
  return sides;
}

// 投影在同一條 R0002 的左右法線上，該側為正。只移中心時，對側會向外移動 centre 公尺。
export function components(r) {
  const width = round((r.edgeDiff + r.other.edgeDiff) / 2);
  const centre = round(r.edgeDiff - width);
  const driver =
    Math.abs(width) > Math.abs(centre) + 0.25
      ? 'width'
      : Math.abs(centre) > Math.abs(width) + 0.25
        ? 'centre'
        : 'combined';
  const oppositeGap = r.other.gameGap;
  return {
    driver,
    width,
    centre,
    oppositeGap,
    oppositeCategory: r.other.category,
    oppositeGapIfRecentered: oppositeGap == null ? null : round(oppositeGap - centre),
    oppositeGapIfRefEdge: r.other.gameFace == null ? null : round(r.other.gameFace - r.other.refEdge),
  };
}
export function classify(r) {
  if (!same(r)) return r.category;
  if (masked(r)) return 'masked';
  const gap = Math.abs(r.gapDiff) > 2,
    face = Math.abs(r.faceDiff) > 2;
  if (gap && face) return 'gapAndFace';
  if (gap) return 'gapOnly';
  if (face) return 'faceOnly';
  return Math.abs(r.edgeDiff) > 2 ? 'edgeOnly' : 'within2';
}
export function trend(a, b) {
  if (!b) return 'missing';
  if (['x', 'z', 'nominal', 'refId', 'refFace', 'refGap', 'refEdge'].some((f) => a[f] !== b[f]))
    return 'referenceChanged';
  if (!same(b) || a.gameId !== b.gameId) return 'unmatched';
  const delta = round(Math.abs(b.faceDiff) - Math.abs(a.faceDiff));
  return delta > 0.01 ? 'worse' : delta < -0.01 ? 'improved' : 'stable';
}

function summarize(list) {
  const matched = list.filter(same),
    current = matched.filter(masked);
  const groups = current.map(components);
  return {
    sides: list.length,
    same: matched.length,
    byCategory: tally(list, classify),
    gapOver2: count(matched, (r) => Math.abs(r.gapDiff) > 2),
    faceOver2: count(matched, (r) => Math.abs(r.faceDiff) > 2),
    streetOverlapHalf: count(matched, (r) => r.gameGap < -0.5),
    asphaltOverlapHalf: count(matched, (r) => r.asphaltGap != null && r.asphaltGap < -0.5),
    masked: current.length,
    segments: new Set(current.map((r) => r.id)).size,
    sources: new Set(current.map((r) => r.gameId)).size,
    byDriver: tally(groups, (r) => r.driver),
    outward: count(current, (r) => r.faceDiff > 0),
    allSame: count(current, (r) => r.allSame),
    continuous: count(current, (r) => r.continuous),
    oppositeUnknown: count(groups, (r) => r.oppositeGap == null),
    oppositeRiskIfRecentered: count(groups, (r) => r.oppositeGap != null && r.oppositeGapIfRecentered < -0.5),
    oppositeRiskIfRefEdge: count(groups, (r) => r.oppositeGap != null && r.oppositeGapIfRefEdge < -0.5),
  };
}

function review(before, after, events, expected, version) {
  const old = [...before.values()],
    now = [...after.values()];
  const fixed = old.filter(masked);
  assert.equal(old.length, 23822);
  assert.equal(fixed.length, expected);
  const yongchun = before.get('17236/right');
  assert.equal(yongchun.gameId, '8011515584');
  assert.equal(masked(yongchun), version === '8A');
  const keys = new Set([...fixed.map(key), ...now.filter(masked).map(key)]);
  const rows = [...keys].map((k) => {
    const a = before.get(k),
      b = after.get(k),
      r = b ?? a;
    const status = masked(a) ? trend(a, b) : 'new';
    const comparable = ['stable', 'improved', 'worse'].includes(status);
    const log = b?.gameId ? (events.get(source(b.gameId)) ?? []) : [];
    const clips = log.filter((e) => e.reason === 'clearance');
    return {
      id: r.id,
      direction: r.direction,
      road: r.road,
      district: r.district,
      x: r.x,
      z: r.z,
      nominal: r.nominal,
      oldSource: a?.gameId,
      newSource: b?.gameId,
      oldCategory: a?.category,
      newCategory: b?.category,
      oldMasked: +masked(a),
      newMasked: +masked(b),
      status,
      outcome: !comparable
        ? status
        : masked(b)
          ? 'stillMasked'
          : Math.abs(b.faceDiff) <= 2
            ? 'within2'
            : 'over2GapAtLeast1',
      oldFaceDiff: a?.faceDiff,
      faceDiff: b?.faceDiff,
      oldGapDiff: a?.gapDiff,
      gapDiff: b?.gapDiff,
      oldEdgeDiff: a?.edgeDiff,
      edgeDiff: b?.edgeDiff,
      gameGap: b?.gameGap,
      refGap: b?.refGap,
      asphaltGap: b?.asphaltGap,
      allSame: b?.allSame,
      continuous: b?.continuous,
      ...components(r),
      clearanceEvents: clips.length,
      roads: [...new Set(clips.flatMap((e) => e.roads ?? []))].join(' '),
      removedM2: clips.length === 1 ? round(clips[0].beforeM2 - clips[0].afterM2) : null,
    };
  });
  const initial = rows.filter((r) => r.oldMasked),
    current = rows.filter((r) => r.newMasked);
  return {
    rows,
    report: {
      baseline: summarize(old),
      current: summarize(now),
      fixed: { n: initial.length, status: tally(initial, (r) => r.status), outcome: tally(initial, (r) => r.outcome) },
      newKeys: current.filter((r) => !r.oldMasked).map(key),
      noClearanceRecord: current.filter((r) => !r.clearanceEvents).map(key),
      multipleRoads: count(current, (r) => r.roads.includes(' ')),
    },
  };
}

// 用 CSV 保存的毫米精度中點、法線與寬度找回 world 的原邊。直接延長 CSV 的三位法線會誤判共邊。
function vertices(ring) {
  return Array.from({ length: ring.length / 2 }, (_, i) => [ring[2 * i] / 10, ring[2 * i + 1] / 10]);
}
function walls(b) {
  const [outer, ...holes] = b.rings.map(vertices);
  const sharp = b.c && outer.map((_, i) => b.c.includes(i));
  return prepareWalls(outer, holes, sharp, b.h / 10, 0);
}
function segment(f, owner) {
  const ring = owner.rings[0];
  const options = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const w = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (Math.abs(w - f.width_m) > 0.00051 || Math.hypot((a[0] + b[0]) / 2 - f.x, (a[1] + b[1]) / 2 - f.z) > 0.00072)
      continue;
    const nx = (b[1] - a[1]) / w,
      nz = (a[0] - b[0]) / w;
    for (const s of [1, -1])
      if (Math.hypot(s * nx - f.normalX, s * nz - f.normalZ) < 0.00072)
        options.push({ a: s === 1 ? a : b, b: s === 1 ? b : a, nx: s * nx, nz: s * nz, w });
  }
  assert(options.length <= 1, '門面與 world 牆線不唯一 ' + f.building);
  return options[0];
}

function unionLength(intervals, half) {
  let end = -half,
    total = 0;
  for (const [l, h] of intervals.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, Math.min(h, half) - Math.max(l, end));
    end = Math.max(end, h);
  }
  return total;
}

// 投影在開間正面 u 與朝內進深 d 上。檢查直線膠囊與首撞鄰棟足跡邊界相交或落在足跡內。
// 只作幾何分類，未扣鄰棟自身騎樓、未加入柱子、樓層、街物及其他障礙，不能替代 Rapier。
export function corridor(rings, half, destination) {
  const edges = rings.flatMap((r) => r.map(([u, d], i) => [u, d, ...r[(i + 1) % r.length]]));
  const shared = unionLength(
    edges
      .filter(([, d, , e]) => Math.max(Math.abs(d), Math.abs(e)) < 1e-6)
      .map(([u, , v]) => [Math.min(u, v), Math.max(u, v)]),
    half,
  );
  const touches = (x, start, end, radius) => {
    let inside = false;
    for (const [u, d, v, e] of edges) {
      if (d > start !== e > start && u + ((start - d) * (v - u)) / (e - d) > x) inside = !inside;
      if (
        Math.max(u, v) < x - radius ||
        Math.min(u, v) > x + radius ||
        Math.max(d, e) < start - radius ||
        Math.min(d, e) > end + radius
      )
        continue;
      // 對應線段與以 [start,end] 為軸的矩形，再加上下兩個半圓。
      const a = d === e ? 0 : (start - d) / (e - d),
        b = d === e ? 1 : (end - d) / (e - d);
      const lo = Math.max(0, Math.min(a, b)),
        hi = Math.min(1, Math.max(a, b));
      if (lo <= hi && (d !== e || (d >= start && d <= end))) {
        const p = u + (v - u) * lo,
          q = u + (v - u) * hi;
        if (Math.min(p, q) <= x + radius && Math.max(p, q) >= x - radius) return true;
      }
      for (const y of [start, end]) {
        const t = Math.max(
          0,
          Math.min(1, ((x - u) * (v - u) + (y - d) * (e - d)) / ((v - u) ** 2 + (e - d) ** 2 || 1)),
        );
        if ((x - u - t * (v - u)) ** 2 + (y - d - t * (e - d)) ** 2 <= radius ** 2) return true;
      }
    }
    return inside;
  };
  const hitStart = touches(0, -0.7, -0.7, 0.3),
    hitEnd = touches(0, destination, destination, 0.3);
  let samples = 0,
    clear = 0,
    openMouth = 0,
    openDestination = 0;
  for (let k = -Math.floor(half * 20); k <= Math.floor(half * 20); k++) {
    samples++;
    if (!touches(k / 20, -0.7, destination, 0.32)) clear++;
    if (!touches(k / 20, 0, 0, 0.32)) openMouth++;
    if (!touches(k / 20, destination, destination, 0.32)) openDestination++;
  }
  const reason =
    shared >= 2 * half - 1e-6
      ? 'coincidentWall'
      : !openDestination
        ? 'rearCovered'
        : !openMouth
          ? 'mouthCovered'
          : !clear
            ? 'straightCovered'
            : 'checkOtherObstacles';
  return {
    reason,
    coincidentM: round(shared),
    testedWidthM: round(half * 2),
    hitStart: +hitStart,
    hitEnd: +hitEnd,
    samples,
    openMouth,
    openDestination,
    clear,
  };
}

const frontKey = (r) =>
  [
    r.cx,
    r.cz,
    r.building,
    r.roadId,
    r.frontX ?? r.x,
    r.frontZ ?? r.z,
    r.widthM ?? r.width_m,
    r.depthM ?? r.depth_m,
    r.bays,
    r.normalX,
    r.normalZ,
  ].join('/');
const bayKey = (r) => [r.cx, r.cz, r.building, r.roadId, r.bay, r.x, r.z].join('/');
function entrances(fronts, entries, blocked, buildings, events, maskedSources) {
  const byFront = new Map(fronts.map((f) => [frontKey(f), f]));
  const byBay = new Map(blocked.map((e) => [bayKey(e), e]));
  assert.equal(byFront.size, fronts.length);
  assert.equal(byBay.size, blocked.length);
  assert.equal(
    fronts.reduce((n, f) => n + Number(f.bays), 0),
    entries.length,
  );
  const failures = entries.filter((e) => ![e.centerPass, e.offsetPass, e.pathPass].includes('1'));
  assert.equal(failures.length, blocked.length);
  assert.equal(new Set(failures.map(bayKey)).size, failures.length);
  const ids = new Set(blocked.flatMap((e) => [+e.building, ...e.obstacleBuildings.split(' ').map(Number)]));
  const geometry = Map.groupBy(
    buildings.filter((b) => ids.has(b.id)),
    (b) => b.id,
  );
  const byShop = Map.groupBy(blocked, frontKey);
  const rows = failures.map((e) => {
    const r = byBay.get(bayKey(e));
    assert(
      r &&
        r.newRoute === 'blocked' &&
        ['firstObstacle', 'obstacleBuildings', 'obstacleChunk'].every((k) => r[k] === e[k]),
      bayKey(e),
    );
    const f = byFront.get(frontKey(r)),
      host = geometry.get(+r.building);
    assert(f && host, frontKey(r));
    const hit = r.obstacleBuildings.split(' ')[0],
      obstacles = geometry.get(+hit);
    if (r.firstObstacle === 'neighbor') assert(obstacles && hit !== r.building, '無效鄰棟 ' + hit);
    const segments = host.map((b) => segment(f, walls(b))).filter(Boolean);
    assert.equal(segments.length, 1, 'world 找不到唯一的牆線 ' + f.building);
    const { a, nx, nz, w } = segments[0];
    const pitch = w / f.bays,
      u = pitch * (r.bay - 0.5),
      x = a[0] - nz * u,
      z = a[1] + nx * u;
    assert(Math.hypot(x - r.x, z - r.z) < 0.00072, bayKey(r));
    const obstacle = obstacles?.length === 1 ? walls(obstacles[0]) : undefined;
    const rings = obstacle?.rings.map((q) =>
      q.map(([px, pz]) => [-(px - x) * nz + (pz - z) * nx, -(px - x) * nx - (pz - z) * nz]),
    );
    const projection =
      rings && r.firstObstacle === 'neighbor' ? corridor(rings, pitch / 2 - 0.55, r.depthM - 0.35) : null;
    const [cx, cz] = r.obstacleChunk.split('/').map(Number);
    const location = r.obstacleChunk
      ? cx === +r.cx && cz === +r.cz
        ? 'sameChunk'
        : Math.floor(cx / 4) === Math.floor(r.cx / 4) && Math.floor(cz / 4) === Math.floor(r.cz / 4)
          ? 'otherChunk'
          : 'otherTile'
      : 'unknown';
    const members = byShop.get(frontKey(r));
    return {
      building: r.building,
      roadId: r.roadId,
      cx: r.cx,
      cz: r.cz,
      bay: r.bay,
      bays: r.bays,
      x: r.x,
      z: r.z,
      depthM: r.depthM,
      firstObstacle: r.firstObstacle,
      hit,
      obstacleChunk: r.obstacleChunk,
      obstacleBuildings: r.obstacleBuildings,
      location,
      openEnds: +f.openStart + +f.openEnd,
      otherBayPass: +(members.length < f.bays),
      hostMasked: +maskedSources.has(source(r.building)),
      obstacleMasked: +maskedSources.has(source(hit)),
      obstacleCutByRoad: +!!events
        .get(source(hit))
        ?.some((e) => e.reason === 'clearance' && e.roads?.includes(+r.roadId)),
      reason: projection?.reason ?? 'unclassified',
      coincidentM: projection?.coincidentM,
      testedWidthM: projection?.testedWidthM,
      hitStart: projection?.hitStart,
      hitEnd: projection?.hitEnd,
      samples: projection?.samples,
      openMouth: projection?.openMouth,
      openDestination: projection?.openDestination,
      clear: projection?.clear,
    };
  });
  return {
    rows,
    report: {
      fronts: fronts.length,
      bays: entries.length,
      blocked: rows.length,
      blockedFronts: byShop.size,
      hosts: new Set(rows.map((r) => r.building)).size,
      obstacles: new Set(rows.map((r) => r.hit).filter(Boolean)).size,
      firstObstacle: tally(rows, (r) => r.firstObstacle),
      location: tally(rows, (r) => r.location),
      reason: tally(rows, (r) => r.reason),
      openEnds: tally(rows, (r) => r.openEnds),
      otherBayPass: count(rows, (r) => r.otherBayPass),
      hostMasked: count(rows, (r) => r.hostMasked),
      obstacleMasked: count(rows, (r) => r.obstacleMasked),
      obstacleCutByRoad: count(rows, (r) => r.obstacleCutByRoad),
      hitStart: count(rows, (r) => r.hitStart),
      hitEnd: count(rows, (r) => r.hitEnd),
    },
  };
}

export function audit(
  out,
  qa = sectionBaselines['8A'].path,
  map = 'public/map/range-a/world.json',
  changes = 'data/osm/derived/building-changes-range-a.jsonl',
  version = '8A',
) {
  assert(['8A', '9A'].includes(version));
  const { path: base, masked: expected } = sectionBaselines[version];
  assert(out && resolve(out) !== resolve(base), '請指定新的輸出目錄');
  const hashes = {};
  function input(name, path) {
    const raw = read(path);
    hashes[name] = sha(raw);
    return raw;
  }
  const before = stations(input('base', join(base, 'spacing.csv')));
  const after = stations(input('spacing', join(qa, 'spacing.csv')));
  const { buildings } = JSON.parse(input('world', map));
  const logs = input('changes', changes);
  const delta = join(qa, 'building-delta.json');
  if (existsSync(delta)) {
    const current = JSON.parse(read(delta)).current;
    assert.equal(hashes.world, current.sha256, 'world 與該版建物清單不符');
    assert.equal(hashes.changes, current.auditSha256, '裁切資料與該版建物清單不符');
  }
  const sources = new Set(buildings.map((b) => source(b.id)));
  for (const r of after.values()) if (same(r)) assert(sources.has(source(r.gameId)), 'world 缺來源 ' + r.gameId);
  const events = Map.groupBy(
    logs
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line)),
    (e) => source(e.id),
  );
  const { rows, report } = review(before, after, events, expected, version);
  const dir = join(qa, 'frontage');
  const files = ['fronts', 'entries', 'entry-unresolved'];
  const tables = existsSync(join(dir, 'entry-unresolved.csv'))
    ? files.map((f) => csv(input(f, join(dir, f + '.csv'))))
    : null;
  const frontage = tables
    ? entrances(...tables, buildings, events, new Set(rows.filter((r) => r.newMasked).map((r) => source(r.newSource))))
    : null;
  const regression = join(dir, 'entry-regression.json');
  if (tables && existsSync(regression)) {
    const current = JSON.parse(read(regression)).current;
    for (const k of ['fronts', 'entries']) assert.equal(hashes[k], current.hashes[k], '入口比對版本不符 ' + k);
    assert.equal(frontage.report.blocked, current.blocked);
  }
  const overlap = overlaps(buildings, tables?.[0] ?? [], tables?.[2] ?? []);
  const result = {
    method: {
      sides:
        '固定 ' + version + ' 的 ' + expected + ' 個 R0002 中站側。same 且 |faceDiff| > 2 m、|gapDiff| < 1 m 才是 masked。原側缺站、參照改變或換棟不計改善。新超差另列。',
      classes:
        '僅同源才分解。masked 優先，其餘以立面、間距是否逾 2 m 分組，兩者都未逾限再檢查街緣。保留全部未配對類別。門面非法律建築線。',
      driver:
        '兩側街緣差之平均為半寬分量，該側餘量為中心分量。絕對值差 ≤0.25 m 為混合。對側風險為建物不動，移中心或還原參考外緣後，足跡與街道重疊 >0.5 m。未外推至路口及整段。',
      clearance:
        '裁切道路取同源建物的 clearance 紀錄，無法歸因到單一街側。removedM2 僅單次裁切，不能加總作為建物實際損失。',
      entries:
        '入口採全區靜態 Rapier 未通過清單。location 取第一次直行碰撞所在 250 m 格與 1 km 磚。其餘僅對首撞鄰棟的平面足跡作診斷，未扣騎樓或加入其他碰撞，不等同不可通行。',
      projection:
        '開間兩側各留 0.55 m。coincidentWall 為全有效寬與鄰棟共邊。其餘以 5 cm 側移掃描半徑 0.32 m，依後牆前 0.35 m、門口、整條直線全受阻的順序分類。hitStart 與 hitEnd 只取正中、半徑 0.30 m，起點距簷 0.70 m。',
      overlap:
        '整數分米外環與所有孔的頂點完全相同，只消除閉點、繞向、起點及內院次序差異。分戶欄位依 ids 排列，parts 是 world.buildings 從 0 起算的索引，座標為第一棟外環首點。門面另按 CSV 三位小數中點、法向、寬、深與開間數配對。不同高度、類型或來源均保留，不能據此認定為可刪除的重複建物。',
    },
    hashes,
    ...report,
    entrances: frontage?.report ?? null,
    overlap: overlap.report,
  };
  mkdirSync(out, { recursive: true });
  save(out, 'setback-audit', rows);
  if (frontage?.rows.length) save(out, 'setback-entries', frontage.rows);
  if (overlap.rows.length) save(out, 'setback-overlaps', overlap.rows);
  if (overlap.units.length) save(out, 'setback-shared-fronts', overlap.units);
  writeFileSync(join(out, 'setback-audit.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { current, fixed, newKeys, entrances, overlap } = audit(...process.argv.slice(2));
  console.log({ current, fixed, newKeys, entrances, overlap });
}
