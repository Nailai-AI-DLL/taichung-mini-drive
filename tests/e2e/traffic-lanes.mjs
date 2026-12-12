// node --import tsx tests/e2e/traffic-lanes.mjs <output.json>
// 同圖重播，使用 8C 與 8D 各自版本的 traffic.ts。無須瀏覽器。
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { Traffic, mulberry32 } from '../../src/traffic/traffic.ts';
import { TRAFFIC } from '../../src/config/traffic.ts';
import { decodeWorld } from '../../src/world/chunks.ts';
const raw = fs.readFileSync('public/map/range-a/index.json');
const ways = decodeWorld(JSON.parse(raw)).roads;
const t = new Traffic(ways, mulberry32(111), { ...TRAFFIC, straight: 1, count: 0 });
const stat = {
  ways: ways.length,
  nodes: 0,
  straightAvailable: 0,
  miss: 0,
  equalWidthStraight: 0,
  jumps: 0,
  uturn: 0,
  splitStraight: 0,
  splitMiss: 0,
};
for (let i = 0; i < ways.length; i++) {
  let w = ways[i];
  if (!t.usable[i] || w.bridge || w.layer) continue;
  for (let from = 0; from < w.points.length / 2; from++)
    for (const dir of [-1, 1]) {
      if ((w.oneway && dir < 0) || from + dir < 0 || from + dir >= w.points.length / 2) continue;
      const c = { id: i + 1, way: i, from, dir, lane: t.laneOf(i, 0.92), kind: 'car', speed: 10, s: 0, pace: 1 },
        g = t.seg(c);
      const at = from + dir,
        x = w.points[2 * at],
        z = w.points[2 * at + 1],
        node = t.nodes.get(Math.round(x * 10) + ',' + Math.round(z * 10) + ',0');
      if (!node || node.length < 2 || g.len < 1) continue;
      stat.nodes++;
      const angle = (h) => (Math.acos(Math.min(1, Math.max(-1, h.dx * g.dx + h.dz * g.dz))) * 180) / Math.PI;
      let best = 180;
      for (const { w: k, i: j } of node)
        for (const d of [-1, 1]) {
          if (
            (k === i && (at !== j || d === -dir)) ||
            (d < 0 && ways[k].oneway) ||
            j + d < 0 ||
            j + d >= ways[k].points.length / 2
          )
            continue;
          const h = t.seg({ way: k, from: j, dir: d });
          if (h.len < 0.01) continue;
          best = Math.min(best, angle(h));
        }
      const lane = c.lane;
      const next = t.advance(c),
        ang = next ? angle(t.seg(c)) : 180,
        split = at + dir < 0 || at + dir >= w.points.length / 2;
      if (best <= 20) {
        stat.straightAvailable++;
        if (ang > 35) stat.miss++;
        if (split) {
          stat.splitStraight++;
          if (ang > 35) stat.splitMiss++;
        }
      }
      if (ang >= 145 && best < 115) stat.uturn++;
      const o = ways[c.way];
      if (
        next &&
        i !== c.way &&
        ang <= 20 &&
        o.width === w.width &&
        o.lanes === w.lanes &&
        o.oneway === w.oneway &&
        o.ls === w.ls &&
        !o.bridge &&
        Math.abs(t.laneOf(i, 0.01) - lane) > 1
      ) {
        stat.equalWidthStraight++;
        if (Math.abs(lane - c.lane) > 1) stat.jumps++;
      }
    }
}

function corner(sign) {
  const way = (osmId, points) => ({
    osmId,
    points,
    name: String(osmId),
    nameEn: '',
    width: 12,
    lanes: 2,
    spd: 36,
    highway: 'primary',
    oneway: false,
  });
  const legs = [way(1, [-60, 0, 0, 0])];
  if (sign) legs.push(way(2, [0, 0, 0, sign * 60]));
  const sim = new Traffic(legs, () => (sign > 0 ? 0.99 : 0.01), { ...TRAFFIC, count: 0 });
  const lane = sim.laneOf(0, sign > 0 ? 0.99 : 0.01);
  const car = {
    id: 1,
    x: -20,
    z: lane,
    y: 0,
    s: 40,
    pace: 1,
    cruise: 10,
    speed: 10,
    heading: 0,
    kind: 'car',
    way: 0,
    from: 0,
    dir: 1,
    stuck: 0,
    lane,
    color: 0,
  };
  sim.cars.push(car);
  let aim = sim.target(car),
    peakStep = 0,
    peakSpeed = 0,
    roadExit = 0,
    bodyRoadExit = 0;
  const exit = (x, z) =>
    Math.max(0, Math.min(Math.max(x, Math.abs(z) - 6), sign ? Math.max(-z * sign, Math.abs(x) - 6) : Infinity));
  for (let i = 0; i < 240; i++) {
    const { x, z } = car;
    sim.update(1 / 60, { x: 20, z: -30, y: -99 });
    const next = sim.target(car);
    peakStep = Math.max(peakStep, Math.hypot(aim.x - next.x, aim.z - next.z));
    peakSpeed = Math.max(peakSpeed, Math.hypot(x - car.x, z - car.z) * 60);
    roadExit = Math.max(roadExit, exit(next.x, next.z));
    bodyRoadExit = Math.max(bodyRoadExit, exit(car.x, car.z));
    aim = next;
  }
  return { peakStep, peakSpeed, roadExit, bodyRoadExit, finalWay: car.way, finalDir: car.dir, finalLane: car.lane };
}
const result = {
  indexSha256: createHash('sha256').update(raw).digest('hex'),
  seed: 111,
  method:
    '來段至少 1m 的可用非橋、無層級進口，共點有其他折線，固定 straight=1。可直行為有 ≤20° 選項，miss 為選 >35°；split 為原 way 在此終止。uturn 為有 <115° 出口卻選 ≥145°。equalWidthStraight 為實選 ≤20° 跨段且有同規格多車道的子集，jumps 為由外側車道橫移逾 1m。各組樣本數隨選路而變。',
  stat,
  corners:
    '模擬雙向 12m 路幅、每方向兩道，時速 36km、60Hz、4秒。peakStep 目標逐幀位移 m、peakSpeed 實際車身最大平移 m/s。roadExit 與 bodyRoadExit 為目標與車身中心超出兩條路矩形聯集的最大單軸距離 m，不含車身四角。',
  right: corner(1),
  left: corner(-1),
  deadEnd: corner(0),
};
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n');
console.log(result);
