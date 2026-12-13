// 折線已細分並經跨線淨高校正。此處只更新 RoadWay 與待裁切橋段共用的 elev。
// 坡度以橋面實際世界高度計算，避免爬坡與 DTM 同向時兩者相加超過 7%。
import { bridgeStations, type ElevatedRoadPiece } from '../world/gen/elevated-road';
import type { Pt } from '../world/gen/geom';
import type { ElevationSampler } from '../world/surface';

type Bridge = ElevatedRoadPiece & { name: string };
const grade = 0.065; // 留給分格插值與匯流微階的餘量
const endLock = 12;
const entry = (r: Bridge) => r.pts[0];
const exit = (r: Bridge) => r.pts.at(-1)!;
const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 只接續同向、同層且沒有分支的同名橋段。保留主線的分合流錨點。 */
function chains(bridges: Bridge[]) {
  const next = new Map<Bridge, Bridge>();
  const joined = new Set<Bridge>();
  for (const r of bridges) {
    if (r.name !== '光明陸橋' && !r.highway?.endsWith('_link')) continue;
    const end = exit(r),
      h = r.elev.at(-1)!;
    if (h <= 0.05) continue;
    const adjacent = bridges.filter(
      (b) => b !== r && (distance(entry(b), end) < 0.001 || distance(exit(b), end) < 0.001),
    );
    if (adjacent.length !== 1) continue;
    const b = adjacent[0];
    if (
      b.name !== r.name ||
      b.highway !== r.highway ||
      distance(entry(b), end) > 0.001 ||
      Math.abs(b.elev[0] - h) > 1e-5
    )
      continue;
    next.set(r, b);
    joined.add(b);
  }
  return bridges
    .filter((r) => !joined.has(r))
    .map((start) => {
      const chain = [start];
      for (let b = next.get(start); b && !chain.includes(b); b = next.get(b)) chain.push(b);
      return chain;
    });
}

interface Station {
  position: Pt;
  ground: number;
  height: number;
  along: number;
  fixed: boolean;
}

/** 往返兩次傳播坡度上下界。固定站另算可行區間，長度不足則全段保留。 */
function fit(points: Station[]) {
  const last = points.length - 1;
  if (!points.some((p, i) => i && Math.abs(p.height - points[i - 1].height) > 0.07 * (p.along - points[i - 1].along)))
    return;
  const bounds = points.map((p) => ({
    low: p.height,
    high: p.height,
    min: p.fixed ? p.height : p.ground,
    max: p.fixed ? p.height : Infinity,
  }));
  for (const step of [1, -1]) {
    for (let i = step === 1 ? 1 : last - 1; i >= 0 && i <= last; i += step) {
      const a = bounds[i - step],
        b = bounds[i];
      const rise = grade * Math.abs(points[i].along - points[i - step].along);
      b.low = Math.min(b.low, a.low + rise);
      b.high = Math.max(b.high, a.high - rise);
      b.min = Math.max(b.min, a.min - rise);
      b.max = Math.min(b.max, a.max + rise);
      if (b.min > b.max + 1e-6) return;
    }
  }
  let y = bounds.map(({ low, high, min, max }) => Math.max(min, Math.min(max, (low + high) / 2)));
  // 不等距折點以里程內插，平順過渡但不改共用端點或跨線平台。
  for (let pass = 0; pass < 3; pass++) {
    y = points.map((p, i) => {
      if (p.fixed) return p.height;
      const t = (p.along - points[i - 1].along) / (points[i + 1].along - points[i - 1].along);
      return Math.max(p.ground, (y[i] + (1 - t) * y[i - 1] + t * y[i + 1]) / 2);
    });
  }
  if (y.some((h, i) => !Number.isFinite(h) || h < points[i].ground - 1e-6)) return;
  return y;
}

export function fitBridgeGrades(bridges: Bridge[], terrain: ElevationSampler) {
  const boxes = bridges.map((r) => {
    const x = r.pts.map((p) => p[0]),
      z = r.pts.map((p) => p[1]);
    return { r, x0: Math.min(...x), x1: Math.max(...x), z0: Math.min(...z), z1: Math.max(...z) };
  });
  // 匝道高度會改變追隨主線地形軸的權重。首輪同步寫入後，只對已改動的匝道重查一次實際坡度。
  const groups = chains(bridges);
  const retry: Bridge[][] = [];
  for (const group of [groups, retry]) {
    const updates: (() => void)[] = [];
    for (const chain of group) {
      if (chain.every((r) => r.elev.every((v) => v === r.elev[0]))) continue;
      const guangming = chain[0].name === '光明陸橋';
      // 光明兩端引道各約 100 m，坡形須進入主跨，仍固定跨越黎明路的中央平台。
      if (guangming && (chain.length !== 3 || chain[0].elev[0] !== 0 || chain[2].elev.at(-1) !== 0)) continue;
      const points: Station[] = [];
      const starts: number[] = [];
      for (const r of chain) {
        const b = boxes[bridges.indexOf(r)];
        const near = boxes
          .filter((t) => t.x0 <= b.x1 + 30 && t.x1 >= b.x0 - 30 && t.z0 <= b.z1 + 30 && t.z1 >= b.z0 - 30)
          .map((t) => t.r);
        const stations = bridgeStations(r, () => near);
        const top = Math.max(...r.elev);
        starts.push(Math.max(0, points.length - 1));
        for (let i = points.length ? 1 : 0; i < r.pts.length; i++) {
          const position = r.pts[i],
            prev = points.at(-1);
          const ground = terrain.sampleY(...stations[i].anchor);
          const along = prev ? prev.along + distance(prev.position, position) : 0;
          const fixed = !guangming && r.elev[i] > 3 && r.elev[i] === top;
          points.push({ position, ground, height: ground + r.elev[i], along, fixed });
        }
      }
      const length = points.at(-1)!.along;
      for (const p of points) {
        if (Math.min(p.along, length - p.along) <= endLock || (guangming && Math.abs(p.along - length / 2) <= 30))
          p.fixed = true;
      }
      const y = fit(points);
      if (!y) continue;
      if (group === groups && chain[0].highway?.endsWith('_link')) retry.push(chain);
      updates.push(() =>
        chain.forEach((r, j) => {
          for (let i = 0; i < r.elev.length; i++) {
            const k = starts[j] + i;
            if (!points[k].fixed) r.elev[i] = Math.max(0, y[k] - points[k].ground);
          }
        }),
      );
    }
    for (const apply of updates) apply();
  }
}
