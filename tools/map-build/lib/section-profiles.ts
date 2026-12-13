// 在 OSM 原有節點切換路幅。產出的 WorldRoad 與 StreetWay 成對，讓柏油、路口、
// 車道標線、建物避讓、傢俱與車流都讀取同一套分段。保留原始 osmId 和連接節點。
import { QUANT, type WorldRoad } from '../../../src/map/types';
import type { Pt } from '../../../src/world/gen/geom';
import { transitionLine } from './corridor-transitions';

interface Source {
  id: number;
  line: Pt[];
  nodes: number[];
  pieces: WorldRoad[];
}
export interface Profile {
  osmId: number;
  name: string;
  refs: number[];
  // 以原始量化端點辨識，插入或刪除中間節點不會造成整條路的索引位移。
  start: Pt;
  end: Pt;
  before: [number, number];
  after: [number, number];
  // 10A 包含少數路名相異且按形狀比對的街段。中間折點、車道或來源更新時須重查。
  source?: { highway: string; lanes: number | null; widthFrom: WorldRoad['widthFrom']; via: number[] };
  shift?: number; // 順 OSM 行進方向，右側為正
  oneway?: boolean;
  sharedLane?: true;
  runs?: Parameters<typeof transitionLine>[2]; // 連續街廓可分別控制偏移，R0002 起訖點以公尺表示
}
export const mixedStreets: Profile[] = [
  // 向上南橋入口及五權西側之後的寬段維持原斷面。三站 R0003 約 10.0、10.0、10.2。
  {
    osmId: 764101832,
    name: '向上南路一段',
    refs: [97709, 97295, 97700],
    start: [-3338, 23297],
    end: [-5012, 23286],
    before: [12, 4],
    after: [7, 1.5],
  },
];

export function applySectionProfiles<T extends Source>(
  roads: WorldRoad[],
  ways: T[],
  crossings: { nodes: number[] }[],
  profiles: Profile[],
  disabled: ReadonlySet<number> = new Set(),
) {
  const fixed = new Set<number>(),
    seen = new Set<number>();
  for (const w of ways)
    for (const n of w.nodes) {
      if (seen.has(n)) fixed.add(n);
      seen.add(n);
    }
  for (const c of crossings) for (const id of c.nodes) fixed.add(id);
  let extra = -1;
  const next = () => {
    while (seen.has(extra) || fixed.has(extra)) extra--;
    return extra--;
  };
  const byId = new Map<number, Profile[]>();
  for (const p of profiles) {
    const list = byId.get(p.osmId) ?? [];
    list.push(p);
    byId.set(p.osmId, list);
  }
  const audit = [];
  for (let i = ways.length - 1; i >= 0; i--) {
    const w = ways[i],
      rules = byId.get(w.id);
    if (!rules || disabled.has(w.id) || w.pieces.length !== 1 || w.line.length !== w.nodes.length) continue;
    const r = w.pieces[0],
      pos = roads.indexOf(r);
    if (
      pos < 0 ||
      r.osmId !== w.id ||
      r.layer ||
      r.elev ||
      r.ls !== undefined ||
      r.widthFrom === 'override' ||
      r.pts.length !== 2 * w.line.length ||
      w.line.some(([x, z], j) => Math.round(x * QUANT) !== r.pts[2 * j] || Math.round(z * QUANT) !== r.pts[2 * j + 1])
    )
      continue;
    const index = ([x, z]: Pt) => {
      const j = w.line.findIndex((_, n) => r.pts[2 * n] === x && r.pts[2 * n + 1] === z);
      return j >= 0 && w.line.some((_, n) => n > j && r.pts[2 * n] === x && r.pts[2 * n + 1] === z) ? -1 : j;
    };
    const spans = rules.map((rule) => ({ rule, a: index(rule.start), b: index(rule.end) })).sort((x, y) => x.a - y.a);
    if (
      spans.some(
        ({ rule: p, a, b }, j) =>
          a < 0 ||
          b <= a ||
          (j > 0 && a < spans[j - 1].b) ||
          p.name !== r.name ||
          r.oneway !== !!p.oneway ||
          p.before[0] !== r.width ||
          p.before[1] !== r.sidewalk ||
          !p.refs.length ||
          (p.source &&
            (p.source.highway !== r.highway ||
              p.source.lanes !== (r.lanes ?? null) ||
              p.source.widthFrom !== r.widthFrom ||
              p.source.via.length !== 2 * (b - a - 1) ||
              p.source.via.some((v, k) => v !== r.pts[2 * (a + 1) + k]))) ||
          (p.sharedLane
            ? r.highway !== 'residential' || r.oneway || (r.lanes ?? 1) !== 1 || r.widthFrom !== 'default' ||
              p.after[1] !== 0 || !(p.after[0] >= 3.5 && p.after[0] < 5)
            : !(p.after[0] >= 2.5 * (r.lanes ?? 1) * (r.oneway ? 1 : 2))) ||
          !(p.after[1] >= 0) ||
          (p.runs &&
            (p.shift !== undefined ||
              !p.runs.length ||
              p.runs.some(
                ([ref, u, v, d]) =>
                  !p.refs.includes(ref) || !(Math.hypot(v[0] - u[0], v[1] - u[1]) > 0) || !(Math.abs(d) <= 5),
              ))) ||
          !(Math.abs(p.shift ?? 0) <= 5),
      )
    )
      continue;
    const parts: T[] = [];
    const emit = (a: number, b: number, p?: Profile) => {
      if (a >= b) return;
      const line = w.line.slice(a, b + 1),
        nodes = w.nodes.slice(a, b + 1);
      const runs =
        p?.runs ?? (p?.shift ? ([[p.refs[0], line[0], line.at(-1)!, p.shift]] as Profile['runs']) : undefined);
      const shape = runs ? transitionLine(line, nodes, runs, fixed, next) : { line, nodes };
      const road = { ...r, pts: shape.line.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]) };
      if (p) {
        [road.width, road.sidewalk] = p.after;
        if (road.width !== r.width) road.widthFrom = 'gov';
      }
      parts.push({ ...w, ...shape, pieces: [road] });
    };
    let from = 0;
    for (const { a, b, rule } of spans) {
      emit(from, a);
      emit(a, b, rule);
      from = b;
    }
    emit(from, w.line.length - 1);
    const after = parts.map((s) => s.pieces[0]);
    if (
      after.some((t) =>
        t.pts.some((x, j) => j >= 2 && j % 2 === 0 && x === t.pts[j - 2] && t.pts[j + 1] === t.pts[j - 1]),
      )
    )
      continue;
    // 先完成整條路的檢查再替換，任一段來源過期則保留原路。
    audit.push({ osmId: r.osmId, before: r, after, rules });
    ways.splice(i, 1, ...parts);
    roads.splice(pos, 1, ...after);
  }
  return audit;
}
