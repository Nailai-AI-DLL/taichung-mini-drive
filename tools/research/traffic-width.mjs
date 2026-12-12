// 從專案根目錄執行 node --import tsx tools/research/traffic-width.mjs > traffic-width.json
// 可加 --map public/map/range-a 及 --baseline <舊專案目錄>。兩版都讀取同一份現圖，不建圖。
// 舊目錄只需 src、tools/map-build/lib/street.ts、package.json 與可解析的依賴。
// 與 tests/e2e/traffic-lanes.mjs 同樣唯讀查詢交通內部狀態，避免為研究工具擴充遊戲 API。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { CENTER_MIN_W, DOUBLE_GAP, LINE_W, MARK_MIN_W } from '../../src/config/street.ts';
import { TRAFFIC } from '../../src/config/traffic.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { TrafficSignals } from '../../src/traffic/signals.ts';
import { Traffic } from '../../src/traffic/traffic.ts';
import { decodeWorld } from '../../src/world/chunks.ts';
import { lanePlan } from '../map-build/lib/street.ts';

const { values: { map, baseline } } = parseArgs({
  options: { map: { type: 'string', default: 'public/map/range-a' }, baseline: { type: 'string' } },
});
const loadOld = file => import(pathToFileURL(resolve(baseline, file)).href);
const oldTraffic = baseline ? (await loadOld('src/traffic/traffic.ts')).Traffic : undefined;
const oldPlan = baseline ? (await loadOld('tools/map-build/lib/street.ts')).lanePlan : undefined;
const raw = readFileSync(resolve(map, 'index.json'));
const index = JSON.parse(raw);
const json = JSON.parse(readFileSync(resolve(map, 'world.json')));
if (json.meta.builtAt !== index.meta.builtAt) throw new Error('world.json 與 index.json 的建圖版本不一致');
const world = decodeWorld(json);
const roadNumber = new Map(world.roads.map((w, i) => [w, i]));
const signals = new TrafficSignals(new RoadIndex(world.roads), world);
for (const c of world.chunks.values()) if (c.furniture.signals.length) signals.setChunk(c.key, c.furniture.signals);
signals.step(0);

const shared = w => w.ls === undefined ? undefined : LINE_W + DOUBLE_GAP / 2 - w.ls;
const km = m => +(m / 1000).toFixed(3);
const precision = x => +x.toFixed(5);

// 只比較原始道路斷面生成的標線陣列。ls 已量化，不能以這個測試取代整圖重建雜湊。
function replay() {
  if (!oldPlan) return;
  let cases = 0, changed = 0;
  function check(w, boundary) {
    cases++;
    if (JSON.stringify(lanePlan(w, boundary)) !== JSON.stringify(oldPlan(w, boundary))) changed++;
  }
  for (const w of index.roads) check(w, shared(w));
  for (let cm = 120; cm <= 4200; cm++) for (const oneway of [false, true]) {
    for (const lanes of [undefined, 1, 2, 3, 4, 5, 6]) for (const sidewalk of [0, 1.5]) {
      const w = { width: cm / 100, oneway, lanes, sidewalk };
      check(w);
      if (oneway) { check(w, cm / 250); check(w, 0.5); }
    }
  }
  return { index: index.roads.length, synthetic: cases - index.roads.length, changed };
}

const [minX, minZ, maxX, maxZ] = index.meta.bounds;
function onBoundary([x, z]) {
  return Math.min(x - minX, z - minZ, maxX - x, maxZ - z) <= 0.051;
}

// 使用與運行時匹配到同一條道路的白色停止線，將兩端投影至橫向軸。
// 即使圖界裁短了停止線也保留該筆，另列觸界數以免誤認完整路口。
function stopCoverage(t) {
  let lanes = 0, beyondLine = 0, boundaryCases = 0, minimum = Infinity;
  const examples = [];
  for (const h of signals.heads) {
    const i = roadNumber.get(h.way);
    if (!h.stopLine || !t.usable[i]) continue;
    const [a, b] = h.stopLine.map(([x, z]) => -(x - h.x) * h.dz + (z - h.z) * h.dx);
    const layout = t.lanes(i);
    const half = (t.busOk[i] ? TRAFFIC.bus.size[2] : TRAFFIC.body[2]) / 2;
    for (let j = 0; j < layout.count; j++) {
      const offset = layout.start + layout.width * (j + 0.5);
      const spare = Math.min(offset - a, b - offset) - half;
      lanes++;
      minimum = Math.min(minimum, spare);
      if (spare >= -1e-6) continue;
      const boundary = h.stopLine.some(onBoundary);
      beyondLine++;
      if (boundary) boundaryCases++;
      if (examples.length < 6) examples.push({
        osmId: h.way.osmId, name: h.way.name, x: precision(h.x), z: precision(h.z),
        lane: j + 1, spareM: precision(spare), boundary, line: h.stopLine,
      });
    }
  }
  return { lanes, beyondLine, boundaryCases, minClearanceM: lanes ? precision(minimum) : null, examples };
}

function sample(Model) {
  const t = new Model(world.roads, () => 0.5, { ...TRAFFIC, count: 0 });
  const rows = [];
  for (const [i, w] of world.roads.entries()) {
    if (!t.usable[i] || w.bridge || w.layer || w.elev) continue;
    let length = 0;
    for (let k = 2; k < w.points.length; k += 2) {
      length += Math.hypot(w.points[k] - w.points[k - 2], w.points[k + 1] - w.points[k - 1]);
    }
    const { start, width, count } = t.lanes(i);
    const inferred = !w.lanes && w.highway !== 'service' && w.highway !== 'living_street' &&
      w.width >= (w.oneway ? MARK_MIN_W : CENTER_MIN_W);
    // 排除路緣白線，只數同向白虛線與機慢車道白實線。雙向取右半側，單向取整幅。
    const marks = lanePlan({ ...w, sidewalk: 1 }, shared(w)).filter(m => !m.c && (w.oneway || m.o < 0));
    const expected = 1 + marks.filter(m => m.d).length;
    const extra = inferred && count > expected;
    const slow = marks.some(m => !m.d);
    const left = w.oneway ? w.ls ?? -w.width / 2 : 0;
    const margin = Math.min(start + width / 2 - left, w.width / 2 - start - width * (count - 0.5));
    const bus = t.busOk[i];
    rows.push({ id: w.osmId, length, inferred, extra, extraBeyondSlow: extra && count > expected + Number(slow),
      missing: inferred && count < expected,
      carOverhang: margin < TRAFFIC.body[2] / 2 - 1e-6,
      busOverhang: bus && margin < TRAFFIC.bus.size[2] / 2 - 1e-6,
      busTight: bus && margin < TRAFFIC.bus.size[2] / 2 + 0.1 - 1e-6,
      tooNarrow: !w.oneway && w.width < 5 });
  }
  const summary = {};
  for (const flag of ['all', 'inferred', 'extra', 'extraBeyondSlow', 'missing', 'carOverhang', 'busOverhang', 'busTight', 'tooNarrow']) {
    const selected = rows.filter(r => flag === 'all' || r[flag]);
    summary[flag] = { pieces: selected.length, ways: new Set(selected.map(r => r.id)).size,
      km: km(selected.reduce((s, r) => s + r.length, 0)) };
  }
  summary.measuredStopLines = stopCoverage(t);
  return summary;
}

const lanePlanReplay = replay();
const before = oldTraffic ? sample(oldTraffic) : undefined;
const after = sample(Traffic);
const checks = {
  sampled: after.all.pieces > 0 && after.measuredStopLines.lanes > 0,
  marked: !after.extra.pieces && !after.missing.pieces,
  widths: !after.tooNarrow.pieces && !after.carOverhang.pieces && !after.busTight.pieces,
  interiorStopLines: after.measuredStopLines.beyondLine === after.measuredStopLines.boundaryCases,
  ...(lanePlanReplay && { lanePlanStable: !lanePlanReplay.changed }),
};
console.log(JSON.stringify({
  indexSha256: createHash('sha256').update(raw).digest('hex'), builtAt: index.meta.builtAt,
  conditions: '同圖、同車寬與設定。限 AI 可走的無層級平面路段，長度不計方向。缺車道數且達標線門檻時，每向白虛線數加一為汽車道數。外側白實線外另計機慢車道。停止線按每車道准許最寬車種，在已配對的橫斷面核對。觸界截線保留原數並分列。不含轉角掃掠、牆面或動態碰撞。',
  lanePlanReplay, before, after, checks,
}, null, 2));
if (!Object.values(checks).every(Boolean)) process.exitCode = 1;
