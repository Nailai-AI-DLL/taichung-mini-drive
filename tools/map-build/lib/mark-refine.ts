// 建圖最終修整。所有距離均沿量化後、已套用斜接偏移的標線量測，單位為公尺。
import Flatbush from 'flatbush';
import { BAR_GAP, BAR_LEN, BAR_W, DASH_OFF, DASH_ON, EDGE_W, MEDIAN_CURB, STOP_W, STRIP_MIN_LEN } from '../../../src/config/street';
import { QUANT, type WorldJson, type WorldStreet } from '../../../src/map/types';
import { pointInPolygon, type Pt } from '../../../src/world/gen/geom';
import { cumLength, miterNormals, offsetLine, pointAt, sliceLine } from '../../../src/world/gen/polyline';

type Strip = WorldStreet['strips'][number];
type Mark = Strip['m'][number];
const decode = (q: number[]): Pt[] => Array.from({ length: q.length / 2 }, (_, i) => [q[2 * i] / QUANT, q[2 * i + 1] / QUANT]);
const encode = (p: Pt[]) => p.flat().map((v) => Math.round(v * QUANT));
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const dist = (a: Pt, b: Pt) => Math.hypot(...sub(a, b));
const period = DASH_ON + DASH_OFF;

// 每公尺以 ±1m 弦量橫向偏折。另量所有原頂點，避免只因里程移動而掩蓋更尖的折角。
function bend(line: Pt[]) {
  const cum = cumLength(line), len = cum.at(-1)!;
  const at = (d: number) => pointAt(line, cum, d).p;
  function dev(d: number) {
    const a = at(d - 1), b = at(d + 1);
    return Math.abs(cross(sub(at(d), a), sub(b, a))) / (dist(a, b) || 1);
  }
  let peak = 0, station = 0;
  for (let d = 1; d + 1 <= len; d++) {
    const v = dev(d);
    if (v > peak) { peak = v; station = d; }
  }
  const corner = Math.max(0, ...cum.slice(1, -1).map(dev));
  return { peak, station, corner, cum };
}

function easeBends(s: Strip) {
  if (s.pts.length < 6 || s.m.filter((m) => m.c && !m.d).length !== 2) return;
  let line = decode(s.pts);
  let score = bend(line);
  if (score.peak < 0.05) return;
  // 固定端點，將急折角改為線段兩側的短切角，只採用偏差 ≤20cm 的量化結果。
  for (let attempt = 0; attempt < 4 && score.peak >= 0.05; attempt++) {
    let best = score, result = line;
    for (let i = 1; i < line.length - 1; i++) {
      if (Math.abs(score.cum[i] - score.station) > 4) continue;
      const sample = (d: number) => pointAt(line, score.cum, score.cum[i] + d).p;
      const trials: Pt[][] = [];
      if (!attempt) for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
        if (x * x + z * z <= 4) trials.push([[line[i][0] + x / QUANT, line[i][1] + z / QUANT]]);
      }
      for (let a = 0.5; a <= Math.min(2, dist(line[i], line[i - 1]) - 0.5); a += 0.1)
        for (let b = 0.5; b <= Math.min(2, dist(line[i], line[i + 1]) - 0.5); b += 0.1) {
          const [p, q] = decode(encode([sample(-a), sample(b)]));
          if (Math.abs(cross(sub(p, line[i]), sub(p, q))) > 0.2 * dist(p, q)) continue;
          trials.push([p, q]);
        }
      for (const points of trials) {
        const trial = [...line.slice(0, i), ...points, ...line.slice(i + 1)];
        const test = bend(trial);
        if (test.peak >= score.peak || test.corner > score.corner + 1e-8 ||
            test.peak + test.corner >= best.peak + best.corner) continue;
        if (s.m.some((m) => offsetLine(trial, m.o / 100).some((r, j, off) => {
          if (!j) return false;
          const [dx, dz] = sub(trial[j], trial[j - 1]), [u, v] = sub(r, off[j - 1]);
          return dx * u + dz * v <= 0;
        }))) continue;
        result = trial; best = test;
      }
    }
    if (line === result) return;
    line = result; score = best;
  }
  if (score.peak < 0.05) s.pts = encode(line);
}

type Run = { s: Strip; m: Mark; line: Pt[]; cum: number[]; len: number; cuts: Pt[]; dashStart?: number; dashEnd?: number; replacement?: Strip[] };
type Segment = { r: Run; a: Pt; v: Pt; start: number; length: number };
const box = (p: Pt[]): [number, number, number, number] => {
  const x = p.map((v) => v[0]), z = p.map((v) => v[1]);
  return [Math.min(...x), Math.min(...z), Math.max(...x), Math.max(...z)];
};
const stop = (r: Run) => r.m.w === STOP_W * 100;
const endDistance = (r: Run, t: number) => Math.min(t, r.len - t);
const painted = (r: Run, t: number) => !r.m.d || (t % period < DASH_ON && r.len - t + t % period >= 0.5);

function crossing(a: Segment, b: Segment) {
  const A = a.r, B = b.r, det = cross(a.v, b.v);
  if (A.s === B.s || Math.abs(det) < 1e-8 || A.replacement || B.replacement) return;
  const delta = sub(b.a, a.a), f = cross(delta, b.v) / det, g = cross(delta, a.v) / det;
  if (f < 0 || f > 1 || g < 0 || g > 1) return;
  const x = a.start + f * a.length, y = b.start + g * b.length;
  const u = endDistance(A, x), v = endDistance(B, y);
  if (!painted(A, x) || !painted(B, y)) return;
  const sin = Math.abs(det) / (a.length * b.length);
  if (A.m.c || B.m.c) {
    // 僅讓緊貼對向的獨立雙黃線退到停止線之前，兩側用同一軸心裁切。
    const r = A.m.c ? A : B, bar = r === A ? B : A, t = r === A ? x : y;
    if (!stop(bar) || sin < 0.5 || endDistance(bar, r === A ? y : x) < 0.25 || endDistance(r,t) > 1) return;
    const pad = 0.4 / sin;
    r.cuts.push(t < r.len / 2 ? [0, t + pad] : [t - pad, r.len]);
    return;
  }
  if (Math.min(u, v) < 0.25) {
    // 停止線橫過虛線頭尾時只收短實塗區。停止線本身的端點接觸仍保留。
    const dash = stop(A) && B.m.d ? B : stop(B) && A.m.d ? A : undefined;
    if (dash && sin > 0.5 && (dash === A ? v : u) >= 0.25) {
      const t = dash === A ? x : y, pad = 0.4 / sin;
      if (t < 0.25) dash.dashStart = Math.max(dash.dashStart ?? 0, t + pad);
      if (dash.len - t < 0.25) dash.dashEnd = Math.min(dash.dashEnd ?? dash.len, t - pad);
      return;
    }
    // 同一軸線換段後內彎偏移造成的短交疊。確認兩條原始中心線共端點，
    // 排除普通 T 字路口和低於半格量化精度的接觸。
    if (Math.min(u, v) < 0.05 || Math.max(u, v) > 1 || stop(A) || stop(B) ||
        A.m.d || B.m.d || A.m.w !== B.m.w || A.m.o !== B.m.o) return;
    const i = x < A.len / 2 ? 0 : A.s.pts.length - 2, j = y < B.len / 2 ? 0 : B.s.pts.length - 2;
    if (A.s.pts[i] !== B.s.pts[j] || A.s.pts[i+1] !== B.s.pts[j+1]) return;
  }
  if (stop(A) && stop(B)) {
    // 低角度重疊的兩根直停止線，保留最外側的兩端。其他路口照舊。
    if (sin > 0.17 || A.line.length !== 2 || B.line.length !== 2) return;
    const all = [...A.line, ...B.line];
    let ends = A.line;
    for (const p of all) for (const q of all) if (dist(p, q) > dist(ends[0], ends[1])) ends = [p, q];
    A.replacement = [{ pts: encode(ends), m: [{ ...A.m, o: 0 }] }];
    B.replacement = [];
    return;
  }
  if (!stop(A) && !stop(B) && (sin > 0.57 || Math.min(u, v) > 15)) return;
  // 同斷面轉彎時內側偏移線略為互穿，兩段收至同一個量化交點。
  if (Math.max(u, v) <= 1 && A.m.o === B.m.o && !A.m.d && !B.m.d && A.m.w === B.m.w) {
    A.cuts.push(x < A.len / 2 ? [0, x] : [x, A.len]);
    B.cuts.push(y < B.len / 2 ? [0, y] : [y, B.len]);
    return;
  }
  // 保留停止線和主線，退讓較靠端點的支線。虛線只裁實際碰到的那一節。
  const rank = (r: Run) => stop(r) ? 3 : r.m.d ? 0 : r.m.w === EDGE_W * 100 ? 1 : 2;
  const useA = rank(A) === rank(B) ? u < v : rank(A) < rank(B);
  const r = useA ? A : B, t = useA ? x : y;
  if (!r.m.d && endDistance(r, t) > 15) return;
  const radius = Math.min(2.5, (stop(A) || stop(B) ? 0.4 : 0.29) / sin);
  const start = Math.floor(t / period) * period;
  r.cuts.push(r.m.d ? [start, start + period] : [t - radius, t + radius]);
}

function findCrossings(runs: Run[]) {
  const parts: Segment[] = [];
  for (const r of runs) {
    if (r.m.c && (r.s.m.length !== 2 || !r.s.m.every(m => m.c && !m.d))) continue;
    for (let i = 1; i < r.line.length; i++) {
      const a = r.line[i - 1], b = r.line[i];
      parts.push({ r, a, v: sub(b, a), start: r.cum[i - 1], length: dist(a, b) });
    }
  }
  if (!parts.length) return;
  const index = new Flatbush(parts.length);
  const bounds = parts.map(({ a, v }) => box([a, [a[0] + v[0], a[1] + v[1]]]));
  for (const b of bounds) index.add(...b);
  index.finish();
  parts.forEach((a, i) => {
    for (const j of index.search(...bounds[i])) if (j > i) crossing(a, parts[j]);
  });
}

// 與 chunks.streetGeometry 同一批枕木四邊形和扣除路緣的綠帶，僅檢查縱向線的兩端。
function trimEnds(st: WorldStreet, runs: Run[]) {
  const masks: Pt[][] = [];
  for (const c of st.crosswalks) {
    const count = Math.max(1, Math.floor((2 * c.h / QUANT + BAR_GAP) / (BAR_W + BAR_GAP)));
    for (let i = 0; i < count; i++) {
      const t = (i - (count - 1) / 2) * (BAR_W + BAR_GAP);
      const corner = (x: number, z: number): Pt => [
        c.p[0] / QUANT + Math.cos(c.v / 1000) * (t + x * BAR_W / 2) + Math.cos(c.u / 1000) * z * BAR_LEN / 2,
        c.p[1] / QUANT + Math.sin(c.v / 1000) * (t + x * BAR_W / 2) + Math.sin(c.u / 1000) * z * BAR_LEN / 2,
      ];
      masks.push([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
    }
  }
  for (const md of st.medians) {
    const line = decode(md.pts), normals = miterNormals(line);
    const widths = md.ws.map((v) => v / 20 - MEDIAN_CURB);
    const side = (i: number, sign: number): Pt => {
      const { n, k } = normals[i], d = widths[i] * sign * k;
      return [line[i][0] + d * n[0], line[i][1] + d * n[1]];
    };
    for (let i = 1; i < line.length; i++) if (Math.min(widths[i - 1], widths[i]) > 0.1)
      masks.push([side(i - 1, 1), side(i, 1), side(i, -1), side(i - 1, -1)]);
  }
  if (!masks.length) return;
  const index = new Flatbush(masks.length);
  for (const mask of masks) index.add(...box(mask));
  index.finish();
  for (const r of runs) {
    if (stop(r)) continue;
    for (const start of [true, false]) {
      const [x, z] = r.line[start ? 0 : r.line.length - 1];
      if (!index.search(x - 6, z - 6, x + 6, z + 6).length) continue;
      let last = 0;
      for (let d = 0.05; d < Math.min(6, r.len / 2); d += 0.1) {
        const t = start ? d : r.len - d;
        if (!painted(r, t)) continue;
        const p = pointAt(r.line, r.cum, t).p;
        if (index.search(...p, ...p).some((j) => pointInPolygon(p, masks[j]))) last = d;
      }
      if (last) r.cuts.push(start ? [0, last + 0.25] : [r.len - last - 0.25, r.len]);
    }
  }
}

// 只拆出需裁切的單條白線，保留原有其他各線與偏移。虛線按完整週期分段，避免下游重新起算。
function pieces(r: Run) {
  const out: Strip[] = [];
  const add = (a: number, b: number) => {
    if (b - a < STRIP_MIN_LEN) return;
    const path = sliceLine(r.line, r.cum, a, b);
    const clean = decode(encode(path)).filter((p, i, all) => !i || dist(p, all[i - 1]) > 0);
    if (clean.length > 1) out.push({ pts: encode(clean), m: [{ ...r.m, o: 0 }] });
  };
  // 先處理首尾實塗。第一節收短後仍從原本 10 公尺處開始下一個週期。
  const keep = (a: number, b: number) => {
    b = Math.min(b, r.dashEnd ?? r.len);
    if (a === 0 && r.dashStart) {
      add(r.dashStart, Math.min(DASH_ON, b));
      a = period;
    }
    add(a, b);
  };
  // 短於一個週期的獨立虛線只保留原有實塗區，避免為避開枕木而整段刪除。
  if (r.m.d && r.len <= period && r.cuts.length === 1) {
    const [a, b] = r.cuts[0];
    keep(0, Math.min(a, DASH_ON));
    keep(b, Math.min(r.len, DASH_ON));
    return out;
  }
  let start = 0;
  for (const [a, b] of r.cuts.sort((x, y) => x[0] - y[0])) {
    const from = r.m.d ? Math.floor(Math.max(0, a) / period) * period : a;
    const to = r.m.d ? Math.ceil(b / period) * period : b;
    keep(start, from);
    start = Math.max(start, to);
  }
  keep(start, r.len);
  return out;
}

export function refineMarkings(json: WorldJson) {
  const st = json.street;
  if (!st) return;
  const runs: Run[] = [];
  for (const s of st.strips) {
    easeBends(s);
    const axis = decode(s.pts);
    for (const m of s.m) {
      const line = m.o ? offsetLine(axis, m.o / 100) : axis;
      const cum = cumLength(line);
      runs.push({ s, m, line, cum, len: cum.at(-1)!, cuts: [] });
    }
  }
  findCrossings(runs);
  trimEnds(st, runs);
  const additions: Strip[] = [];
  for (const r of runs) {
    if (r.replacement) additions.push(...r.replacement);
    else if (!r.cuts.length && r.dashStart === undefined && r.dashEnd === undefined) continue;
    else if (r.m.c && !r.m.d) {
      const pair = r.s.m.filter((m) => m.c && !m.d);
      if (pair.length !== 2) continue;
      const axis = decode(r.s.pts), cum = cumLength(axis);
      let a = 0, b = cum.at(-1)!;
      for (const [from, to] of r.cuts) {
        if (from === 0) a = Math.max(a, to);
        else b = Math.min(b, cum.at(-1)! - r.len + from);
      }
      if (b - a < STRIP_MIN_LEN) continue;
      additions.push({ pts: encode(sliceLine(axis, cum, a, b)), m: pair });
      r.s.m = r.s.m.filter((m) => !pair.includes(m));
      continue;
    } else {
      const kept = pieces(r);
      if (!kept.length) continue;
      additions.push(...kept);
    }
    r.s.m = r.s.m.filter((m) => m !== r.m);
  }
  st.strips = st.strips.filter((s) => s.m.length).concat(additions);
  json.meta.stats.streetStrips = st.strips.length;
}
