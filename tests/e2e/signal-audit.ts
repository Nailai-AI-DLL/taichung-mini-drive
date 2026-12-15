// node --import tsx tests/e2e/signal-audit.ts [圖資目錄] [輸出檔] [目標車數]
// 逐秒檢查號誌，再用固定車流模擬三地各兩分鐘，以前保桿跨越停止點的時間判定燈色。
import assert from 'node:assert/strict';
import { dirname } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { SIGNAL_TIMING, TrafficSignals } from '../../src/traffic/signals';
import { RoadIndex } from '../../src/map/road-index';
import { decodeWorld } from '../../src/world/chunks';
import { distToChunk } from '../../src/world/streamer';
import { carSize, Traffic, mulberry32, type TrafficCar } from '../../src/traffic/traffic';
import { GridElevationSampler } from '../../src/world/surface';
import { TRAFFIC } from '../../src/config/traffic';

const read = (name: string) => JSON.parse(readFileSync((process.argv[2] ?? 'public/map/range-a') + '/' + name + '.json', 'utf8'));
const world = decodeWorld(read('world')), roads = new RoadIndex(world.roads), all = new TrafficSignals(roads, world);
const grid = read('elevation');
const dem = new GridElevationSampler({ ...grid, heights: Float32Array.from(grid.heights, (v: number) => v / grid.quant) });
const chunks = [...world.chunks.values()].filter(c => c.furniture.signals.length);
for (const c of chunks) all.setChunk(c.key, c.furniture.signals);
const heads = all.snapshot();
const groups = new Set(heads.map(h => h.junction));
const cross = new Set(heads.filter(h => h.axis > 0).map(h => h.junction));
const associations = new Map<number, string>(world.roads.map(r => [r.osmId, r.name]));
const widths = new Map(world.roads.map(r => [r.osmId, r]));
const chunkIds = new Map<string, Set<string>>();
for (const h of heads) {
  let keys = chunkIds.get(h.junction);
  if (!keys) chunkIds.set(h.junction, keys = new Set());
  keys.add(h.p.map(v => Math.floor(v / 250)).join(','));
}
const longestCycle = Math.max(...heads.map(h => h.axes)) * (SIGNAL_TIMING.green + SIGNAL_TIMING.yellow + SIGNAL_TIMING.allRed);
let conflicts = 0;
for (let sec = 0; sec < longestCycle; sec++) {
  const active = new Map<string, number>();
  for (const h of all.snapshot()) {
    if (h.color === 'red') continue;
    if (active.has(h.junction) && active.get(h.junction) !== h.axis) conflicts++;
    active.set(h.junction, h.axis);
  }
  all.step(1);
}
const cars = Number(process.argv[4] ?? TRAFFIC.count);
assert.ok(Number.isInteger(cars) && cars > 0 && cars <= 45);
const shifts = heads.flatMap(h=>h.stopLineShift === undefined ? [] : [Math.abs(h.stopLineShift)]).sort((a,b)=>a-b);
const unmatched = heads.filter(h => h.way === undefined).map(h => {
  const nearby = roads.near(h.x,h.z,32,0,true);
  const ground = nearby.filter(r => !r.way.bridge && !r.way.layer && !r.way.elev?.some(y => Math.abs(y)>0.1));
  const eligible = ground.filter(r => r.way.highway !== 'service');
  const aligned = eligible.filter(r => Math.abs(h.dx*r.dirX+h.dz*r.dirZ)>=0.9);
  const reason = !nearby.length ? 'no-road' : !ground.length ? 'grade' : !eligible.length ? 'service' :
    !aligned.length ? 'direction' : 'curb-or-endpoint';
  return { p:h.p, reason, candidates:[...new Set(aligned.map(r=>r.way.osmId))] };
});
const shiftsOver1m = heads.filter(h => Math.abs(h.stopLineShift ?? 0)>1);
// Large shifts are measured against the pole estimate. Verify the actual bumper
// stays behind the painted edge during red, even when the estimate is downstream.
for (const h of shiftsOver1m) {
  const way = widths.get(h.way!)!;
  const probe = new TrafficSignals(roads, world);
  const pole = chunks.flatMap(c=>c.furniture.signals).find(s=>s.p === h.p)!;
  probe.setChunk('probe',[pole]);
  for (let i=0; i<=longestCycle && probe.snapshot()[0].color!=='red'; i++) probe.step(1);
  assert.equal(probe.snapshot()[0].color,'red');
  const room = probe.room(way,h.x-20*h.dx-h.dz,h.z-20*h.dz+h.dx,h.dx,h.dz,2,1,30,5,5,0.3);
  assert.ok(room>15 && room<18, JSON.stringify({h,room}));
}
const summary = { cars, count: heads.length, chunks: chunks.length, matched: heads.filter(h => h.way !== undefined).length, groups: groups.size,
  stopLines: heads.filter(h=>h.stopLineMatched).length, comparable: shifts.length, shiftedOver1m: shifts.filter(x=>x>1).length,
  shiftP95: shifts[Math.floor(shifts.length*0.95)], shiftMax: shifts.at(-1),
  longestCycle, multipleAxes: cross.size, multiChunk: [...chunkIds.values()].filter(k => k.size > 1).length, conflicts };
console.log(summary);

// 獨立於 AI 的俯視矩形分離軸檢查。容許 1 cm 誤差，排除不同高程的車。
function overlaps(a: TrafficCar, b: TrafficCar) {
  const x = b.x - a.x, z = b.z - a.z;
  if (x*x + z*z > 130 || Math.abs((b.y ?? 0) - (a.y ?? 0)) > 1.5) return false;
  const s = Math.abs(Math.sin(b.heading - a.heading)), c = Math.abs(Math.cos(b.heading - a.heading));
  const onBothAxes = (p: TrafficCar, q: TrafficCar) => {
    const u = carSize(p.kind), v = carSize(q.kind), hx = Math.cos(p.heading), hz = Math.sin(p.heading);
    return Math.abs(x*hx + z*hz) < (u.len + v.len*c + v.width*s)/2 - 0.01 &&
      Math.abs(x*hz - z*hx) < (u.width + v.width*c + v.len*s)/2 - 0.01;
  };
  return onBothAxes(a,b) && onBothAxes(b,a);
}

function testSite(x: number, z: number, withSignals: boolean) {
  const s = new TrafficSignals(roads, world);
  const colors = new Map<string, string>();
  for (const c of chunks) if (distToChunk(c,x,z) <= 800) {
    const list = c.furniture.signals;
    s.setChunk(c.key, list, (i,k) => colors.set(String(list[i].p), k));
  }
  const active = s.snapshot();
  const signs = active.filter(h=>h.way !== undefined && Math.hypot(h.x-x,h.z-z) <= 280);
  const traffic = new Traffic(world.roads, mulberry32(12345), {...TRAFFIC, count: cars}, (x,z) => dem.sampleY(x,z), withSignals ? s : undefined);
  const pairs = new Set<string>();
  let overlapSteps = 0, travelM = 0;
  const waiting = new Set<number>();
  const t: number[] = [];
  let stops = 0, released = 0, lostWaiting = 0, leftRadius = 0, maxSimultaneous = 0, green = 0, red = 0, yellow = 0;
  const player = { x, z, y: dem.sampleY(x,z) + 25 };
  const bad: unknown[] = [];
  for (let i = 0; i < 120 * 60; i++) {
    const old = traffic.cars.map(c=>({ ...c }));
    const start = performance.now();
    const gone = traffic.update(1 / 60, player);
    t.push(performance.now() - start);
    for (let a = 0; a < traffic.cars.length; a++) {
      const car = traffic.cars[a];
      for (let b = 0; b < a; b++) {
        const other = traffic.cars[b];
        if (overlaps(car, other)) {
          pairs.add(car.id + ',' + other.id);
          overlapSteps++;
        }
      }
    }
    for (const id of gone) if (waiting.delete(id)) {
      const prev = old.find(c => c.id === id)!;
      if (Math.hypot(prev.x-x, prev.z-z) >= TRAFFIC.despawn - 1) leftRadius++;
      else lostWaiting++;
    }
    for (let n = 0; n < old.length; n++) {
      const c = old[n], after = traffic.cars.find(a=>a.id===c.id);
      if (!after) continue;
      if (after.waitingSignal && after.speed < 0.1 && !waiting.has(c.id)) {
        waiting.add(c.id);
        stops++;
      }
      if (after.speed > 1 && waiting.delete(c.id)) released++;
      const moved = Math.hypot(after.x - c.x, after.z - c.z);
      travelM += moved;
      if (moved < 1e-5) continue;
      const w = world.roads[c.way];
      if (w.bridge || w.layer || w.elev?.some(y=>Math.abs(y)>0.1)) continue;
      const hx = Math.cos(c.heading), hz = Math.sin(c.heading), size = carSize(c.kind);
      for (const h of signs) {
        const rx = h.x - c.x, rz = h.z - c.z;
        if (Math.abs(rx) > 28 || Math.abs(rz)>28) continue;
        const cosine = h.dx*hx+h.dz*hz, sine=-h.dz*hx+h.dx*hz;
        if(cosine < 0.88)continue;
        const d0 = rx*h.dx + rz*h.dz;
        const front = (size.len*cosine+size.width*Math.abs(sine))/2;
        if(d0<front || d0>front+3)continue;
        const d1 = (h.x-after.x)*h.dx + (h.z-after.z)*h.dz;
        if(d1 >= front)continue;
        const side = rx*h.dz-rz*h.dx + d0/cosine*sine;
        const road = widths.get(h.way!)!;
        if (side < (road.oneway?-road.width/2:0)-0.3 || side > road.width/2+0.3) continue;
        const color = withSignals ? colors.get(String(h.p)) : 'none';
        if (color==='green')green++;
        else if(color==='yellow')yellow++;
        else if(color==='red'){
          red++;
          if(bad.length<6)bad.push({time:i/60,signal:h.p,road:w.name,lightRoad:road.name,id:c.id,side,x:c.x,z:c.z,d0,d1,front,speed:c.speed});
        }
      }
    }
    maxSimultaneous=Math.max(maxSimultaneous,waiting.size);
  }
  t.sort((a,b)=>a-b);
  const median=t[Math.floor(t.length/2)],p95=t[Math.floor(t.length*0.95)];
  return {x,z,withSignals,active:active.length,stops,released,lostWaiting,leftRadius,remaining:waiting.size,maxSimultaneous,green,yellow,red,median,p95,bad,
    travelM:Math.round(travelM), overlapPairs:pairs.size, overlapSteps};
}
const locations = [[-2119,397],[146,-72],[3557,3224]];
const runs = [];
for (const [x,z] of locations) {
 for (const on of [false,true]) {
  const m=testSite(x,z,on);
  console.log(JSON.stringify(m));
  runs.push(m);
 }
}
const targets = [heads.find(h=>h.p[0]===-2130.1)!,heads.find(h=>h.p[0]===142.1)!,heads.find(h=>h.p[0]===3549.7)!];
const shots = targets.map(a=>{
 const ownGrid=chunks.find(c=>c.furniture.signals.find(s=>s.p===a.p))!;
 const pole=ownGrid.furniture.signals.find(s=>s.p===a.p)!;
 const shift=Math.max(0.55,pole.arm-0.55);
 const lx=a.p[0]+Math.cos(pole.a)*shift,lz=a.p[1]+Math.sin(pole.a)*shift;
 const ly=dem.sampleY(...a.p)+5.43;
 const x=a.x-14*a.dx-2*a.dz,z=a.z-14*a.dz+2*a.dx,y=dem.sampleY(x,z)+2.3;
 return {a,name:associations.get(a.way!),view:{x,y,z,lx,ly,lz}};
});
const output = process.argv[3] ?? 'tests/e2e/out/signal-audit.json';
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify({summary, unmatched, shiftsOver1m, runs, shots}, null, 2) + '\n');
assert.ok(summary.matched > 0 && summary.multipleAxes > 0 && summary.multiChunk > 0);
assert.equal(summary.conflicts, 0);
assert.ok(summary.stopLines > 0);
for (const run of runs) assert.equal(run.overlapSteps, 0);
for (const run of runs.filter(r => r.withSignals)) {
  assert.ok(run.green > 0 && run.stops > 0 && run.released > 0);
  assert.equal(run.red, 0);
  assert.equal(run.lostWaiting, 0);
  assert.equal(run.released + run.leftRadius + run.remaining, run.stops);
}
