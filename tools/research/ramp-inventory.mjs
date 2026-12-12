// node --import tsx tools/research/ramp-inventory.mjs <out-dir> [public/map/range-a] [太原交流道]
// 預設按目前啟用清單。第三個參數以逗號分隔，重播固定啟用名單。純記憶體模擬，不改圖資。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Flatbush from 'flatbush';
import { isInterchangeRampWay, playableRoads } from '../../src/map/elevated.ts';
import { roadWayOf } from '../../src/map/types.ts';
import { ensureBridgeClearance } from '../../src/map/bridge-profile.ts';
import { fitBridgeGrades } from '../../src/map/bridge-grade.ts';
import { bridgeStations, ELEVATED_ROAD_CFG as cfg } from '../../src/world/gen/elevated-road.ts';
import { GridElevationSampler } from '../../src/world/surface.ts';

const round = (v) => (Number.isFinite(v) ? +v.toFixed(4) : null);
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const count = (items, fn) =>
  Object.fromEntries(Object.entries(Object.groupBy(items, fn)).map(([k, v]) => [k, v.length]));
const key = ([x, z]) => x.toFixed(4) + ',' + z.toFixed(4);
const limits = { joinMetres: 0.1, gradePct: 7, minGradeRunM: 1, crossAngleDeg: 25, busM: 3.25, slabM: cfg.slabDepth };
const action = {
  boundary: '圖界截斷，保留停用，先補圖外承接與安全出口',
  missing: '圖內端點沒有共點，檢查原始節點及斷路',
  direction: '共點方向不通，複核單行標記與匯入方向',
  step: '承接高差過大，核對層別與接縫',
  unanchored: '銜接鏈沒有兩端接回現行路網，先補完整路徑',
  steep: '擬合全段坡形並重測橋面、護欄與接地',
  clearance: '查核上下跨線實際橋底及車身淨空',
  ground: '平面連接，補查路口、標線與碰撞重疊',
  linked: '依相接匝道成組驗證，檢查匯流護欄與車流',
  direct: '兩端均有承接，可優先試車及查核匯流護欄',
};

function prepare(index, terrain, allowed) {
  const playable = allowed ? null : new Set(playableRoads(index.roads));
  const roads = index.roads.map((r) => {
    const disabled = allowed
      ? isInterchangeRampWay(r.highway, r.name) && !allowed.some((n) => n && r.name.includes(n))
      : !playable.has(r);
    const way = roadWayOf(r);
    const pts = Array.from({ length: way.points.length / 2 }, (_, i) => way.points.slice(i * 2, i * 2 + 2));
    return { ...way, pts, disabled, raised: !!way.elev?.some((h) => h > 0.05) };
  });
  // 使用所有路段一起模擬，保留索引的啟用狀態，包含匝道中間未抬升的片段。
  ensureBridgeClearance(roads);
  const decks = roads.filter((r) => r.raised);
  if (terrain) fitBridgeGrades(decks, terrain);
  const boxes = decks.map((r) => {
    const xs = r.pts.map((p) => p[0]),
      zs = r.pts.map((p) => p[1]);
    return { r, x0: Math.min(...xs), z0: Math.min(...zs), x1: Math.max(...xs), z1: Math.max(...zs) };
  });
  for (const r of roads) {
    const near = ([x, z]) =>
      boxes.filter((b) => x >= b.x0 - 32 && x <= b.x1 + 32 && z >= b.z0 - 32 && z <= b.z1 + 32).map((b) => b.r);
    const stations = terrain && r.raised ? bridgeStations(r, near) : null;
    r.y = r.pts.map((p, i) => {
      const e = r.elev?.[i] ?? 0;
      const drop = r.highway.endsWith('_link') ? cfg.rampGoreDrop * Math.min(1, e) : 0;
      return (terrain?.sampleY(...(stations?.[i].anchor ?? p)) ?? 0) + e - drop;
    });
    r.length = 0;
    r.grade = 0;
    for (let i = 1; i < r.pts.length; i++) {
      const length = distance(r.pts[i - 1], r.pts[i]);
      r.length += length;
      if (length < limits.minGradeRunM) continue;
      const grade = (100 * Math.abs(r.y[i] - r.y[i - 1])) / length;
      if (grade > r.grade) {
        r.grade = grade;
        r.peak = r.pts[i - 1];
      }
    }
  }
  return roads;
}

// 端點必須命中同一座標的實際節點。鄰路可在段中接出。交叉或僅靠近不算接通。
function connect(roads, ramps, [x0, z0, x1, z1]) {
  const nodes = new Map();
  for (const r of ramps) for (const p of [r.pts[0], r.pts.at(-1)]) nodes.set(key(p), []);
  for (const r of roads) r.pts.forEach((p, i) => nodes.get(key(p))?.push({ r, i }));
  for (const r of ramps)
    for (const end of ['start', 'end']) {
      const start = end === 'start',
        i = start ? 0 : r.pts.length - 1,
        [x, z] = r.pts[i];
      const boundary = Math.min(Math.abs(x - x0), Math.abs(x - x1), Math.abs(z - z0), Math.abs(z - z1)) < 0.051;
      const common = nodes.get(key([x, z])).filter((t) => t.r !== r);
      const directed = common.filter((t) => !t.r.oneway || (start ? t.i > 0 : t.i < t.r.pts.length - 1));
      const delta = (t) => Math.abs(r.y[i] - t.r.y[t.i]);
      const links = directed.filter((t) => delta(t) <= limits.joinMetres + 1e-8).map((t) => t.r);
      const status = links.some((t) => !t.disabled)
        ? 'active'
        : links.length
          ? 'disabled'
          : boundary
            ? 'boundary'
            : !common.length
              ? 'missing'
              : !directed.length
                ? 'direction'
                : 'step';
      r[end] = {
        x,
        z,
        relative: r.elev?.[i] ?? 0,
        boundary,
        status,
        links,
        neighbours: common.map((t) => t.r.osmId),
        step: Math.min(...directed.map(delta)),
      };
    }
}

// 只沿合法行車方向逐段搜尋。閉環即使每端有相鄰路段也不算連回開放路網。
function path(r, side, sameName) {
  const seen = new Set([r]),
    queue = [[r]];
  for (const chain of queue) {
    for (const next of chain.at(-1)[side].links) {
      if (seen.has(next)) continue;
      if (!next.disabled)
        return chain
          .slice(1)
          .concat(next)
          .map((t) => t.osmId);
      if (sameName && next.name !== r.name) continue;
      seen.add(next);
      queue.push([...chain, next]);
    }
  }
  return null;
}

// 相交角大於 25° 的中心線。上下表面的估計差減最大板厚只是篩選值，不能代替切橋底三角面。
function crossings(roads, terrain) {
  const lines = [];
  for (const r of roads) {
    r.crossings = new Map();
    for (let i = 1; i < r.pts.length; i++) {
      const [x, z] = r.pts[i - 1],
        [u, v] = r.pts[i];
      const len = Math.hypot(u - x, v - z);
      if (len > 0.001) lines.push({ x, z, dx: u - x, dz: v - z, len, r, i });
    }
  }
  if (!lines.length) return;
  const tree = new Flatbush(lines.length);
  const box = (s) => [
    Math.min(s.x, s.x + s.dx),
    Math.min(s.z, s.z + s.dz),
    Math.max(s.x, s.x + s.dx),
    Math.max(s.z, s.z + s.dz),
  ];
  for (const s of lines) tree.add(...box(s));
  tree.finish();
  const sin = Math.sin((limits.crossAngleDeg * Math.PI) / 180);
  const at = (values, i, t) => (values ? values[i - 1] + t * (values[i] - values[i - 1]) : 0);
  for (const s of lines)
    if (s.r.disabled) {
      for (const j of tree.search(...box(s))) {
        const t = lines[j];
        if (t.r === s.r) continue;
        const det = s.dx * t.dz - s.dz * t.dx;
        if (Math.abs(det) < sin * s.len * t.len) continue;
        const dx = t.x - s.x,
          dz = t.z - s.z;
        const f = (dx * t.dz - dz * t.dx) / det,
          g = (dx * s.dz - dz * s.dx) / det;
        if (Math.min(f, g) < -1e-7 || Math.max(f, g) > 1.0000001) continue;
        const h = at(s.r.elev, s.i, f),
          k = at(t.r.elev, t.i, g);
        if (Math.max(h, k) < cfg.minBarrierY) continue;
        // 共同端點是合流，並非跨越；相同高度的非共點交叉仍需提示。
        const x = s.x + f * s.dx,
          z = s.z + f * s.dz;
        if (Math.abs(h - k) < cfg.minBarrierY && (f < 1e-7 || f > 0.9999999) && (g < 1e-7 || g > 0.9999999)) continue;
        // 平面道路沿地形鋪設，長直路不以遠端兩點高度插值代替交叉處地面。
        const yAt = (part, u) => (terrain && !part.r.raised ? terrain.sampleY(x, z) : at(part.r.y, part.i, u));
        const gap = Math.abs(yAt(s, f) - yAt(t, g));
        s.r.crossings.set(t.r.osmId + ',' + key([x, z]), { id: t.r.osmId, x, z, gap, disabled: t.r.disabled });
      }
    }
}

function endInfo(r, side) {
  const d = r[side],
    route = path(r, side, false);
  return {
    [side + 'X']: d.x,
    [side + 'Z']: d.z,
    [side + 'RelativeY']: round(d.relative),
    [side + 'AtBoundary']: d.boundary,
    [side + 'Link']: d.status,
    [side + 'Neighbours']: d.neighbours.join('|'),
    [side + 'StepM']: round(d.step),
    [side + 'ViaActive']: route?.join('>') ?? '',
    [side + 'Reachable']: !!route,
    [side + 'SameGroup']: !!path(r, side, true),
  };
}

export function inventory(index, terrain = null, allowed) {
  const roads = prepare(index, terrain, allowed),
    ramps = roads.filter((r) => r.disabled);
  connect(roads, ramps, index.meta.bounds);
  crossings(roads, terrain);
  const rows = ramps
    .map((r) => {
      const ends = { ...endInfo(r, 'start'), ...endInfo(r, 'end') };
      const cross = [...r.crossings.values()].sort((a, b) => a.gap - b.gap);
      const first = cross[0],
        risk = [];
      for (const d of [r.start, r.end]) if (!d.links.length) risk.push(d.status);
      if (!risk.length && (!ends.startReachable || !ends.endReachable)) risk.push('unanchored');
      if (r.grade > limits.gradePct + 1e-7) risk.push('steep');
      if (first && first.gap < limits.busM + limits.slabM) risk.push('clearance');
      if (!r.raised) risk.push('ground');
      const category = risk[0] ?? (r.start.status === 'active' && r.end.status === 'active' ? 'direct' : 'linked');
      const reasons = [...new Set(risk.length ? risk : [category])];
      return {
        osmId: r.osmId,
        name: r.name,
        highway: r.highway,
        oneway: r.oneway,
        raised: r.raised,
        lengthM: round(r.length),
        width: r.width,
        lanes: r.lanes,
        ...ends,
        peakGradePct: round(r.grade),
        gradeX: r.peak?.[0],
        gradeZ: r.peak?.[1],
        crossCount: cross.length,
        minDeckDifferenceM: round(first?.gap),
        otherOsmId: first?.id,
        otherDisabled: first?.disabled,
        crossX: round(first?.x),
        crossZ: round(first?.z),
        category,
        risks: reasons.join('|'),
        advice: reasons.map((k) => action[k]).join('。'),
      };
    })
    .sort((a, b) => a.osmId - b.osmId);
  const groups = Object.entries(Object.groupBy(rows, (r) => r.name)).map(([name, list]) => ({
    name,
    n: list.length,
    raised: list.filter((r) => r.raised).length,
    gradePct: Math.max(...list.map((r) => r.peakGradePct)),
    bothSides: list.filter((r) => r.startReachable && r.endReachable).length,
    sameGroup: list.filter((r) => r.startSameGroup && r.endSameGroup).length,
    trialGroup:
      !!terrain &&
      !!name &&
      list.every((r) => r.startSameGroup && r.endSameGroup && ['direct', 'linked'].includes(r.category)),
    categories: count(list, (r) => r.category),
    ids: list.map((r) => r.osmId),
  }));
  const summary = {
    enabled: allowed ?? 'runtime',
    n: rows.length,
    raised: rows.filter((r) => r.raised).length,
    lengthM: round(ramps.reduce((sum, r) => sum + r.length, 0)),
    method: terrain ? 'all-ramp centreline + terrain' : 'all-ramp centreline without terrain',
    notes: [
      '模擬全部匝道進入解碼。起點查上游，終點查下游，ViaActive 從本段向外列到第一個啟用路段。',
      '共點、單行方向、橋面高度差都須通過。高差及坡度未計入分格裁切與接地橫坡。',
      '跨線僅量中心線高度差，未切橋底。需另驗護欄、橋墩、建物、車流及實際行車。',
    ],
    limits,
    status: count(rows, (r) => r.category),
    start: count(rows, (r) => r.startLink),
    end: count(rows, (r) => r.endLink),
    unresolved: rows.filter((r) => !r.startReachable || !r.endReachable).map((r) => r.osmId),
    steep: rows.filter((r) => r.risks.includes('steep')).map((r) => r.osmId),
    clearance: rows.filter((r) => r.risks.includes('clearance')).map((r) => r.osmId),
    candidates: groups.filter((g) => g.trialGroup).map((g) => g.name),
    groups,
    action,
  };
  return { rows, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [out, dir = 'public/map/range-a', enabled] = process.argv.slice(2);
  assert(out, '請指定輸出目錄');
  const hashes = {};
  const load = (k) => {
    const raw = readFileSync(join(dir, k + '.json'));
    hashes[k] = createHash('sha256').update(raw).digest('hex');
    return JSON.parse(raw);
  };
  const e = existsSync(join(dir, 'elevation.json')) ? load('elevation') : null;
  const terrain = e ? new GridElevationSampler({ ...e, heights: e.heights.map((v) => v / (e.quant ?? 1)) }) : null;
  const { rows, summary } = inventory(
    load('index'),
    terrain,
    enabled?.split(',').map((s) => s.trim()),
  );
  mkdirSync(out, { recursive: true });
  const quote = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"';
  const csv = [
    Object.keys(rows[0] ?? { osmId: 0 }).join(','),
    ...rows.map((r) => Object.values(r).map(quote).join(',')),
  ];
  writeFileSync(join(out, 'ramp-inventory.csv'), '\uFEFF' + csv.join('\n') + '\n');
  writeFileSync(join(out, 'ramp-inventory.json'), JSON.stringify({ ...summary, hashes }, null, 2) + '\n');
  console.log(summary.n, '停用', summary.raised, '抬高', summary.status, '成組試車候選', summary.candidates);
}
