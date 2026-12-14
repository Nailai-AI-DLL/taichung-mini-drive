import { describe, expect, it } from 'vitest';
import { isInterchangeRampEnabled, playableRoads, rampChains } from '../../src/map/elevated';
import { readMapJson } from '../helpers/load-map';

const roads = readMapJson('range-a', 'index.json').roads;
const base = roads.filter((r) => isInterchangeRampEnabled(r.highway, r.name));
const extra = playableRoads(roads).filter((r) => !isInterchangeRampEnabled(r.highway, r.name));
const ids = new Set(rampChains.flatMap((c) => [...c.ids]));
describe('台 74 上下匝道按方向與高度成組啟用', () => {
  it('只開放驗收的 28 條匝道及南屯平面迴轉，不開放同名支道', () => {
    expect(roads.length - base.length).toBe(175);
    expect(new Set(extra.map((r) => r.osmId))).toEqual(new Set([...ids, 617530099]));
    expect(rampChains).toHaveLength(28);
    expect(extra).toHaveLength(55);
    const branch = { ...extra[0], osmId: 999999999 };
    expect(playableRoads([...roads, branch])).not.toContain(branch);
  });
  it('編號相同但內部線形、縱坡或承接路斷面有變時不套用舊配置', () => {
    const plan = rampChains.find((c) => c.layout?.reverseKink)!;
    const r = roads.find((q) => q.osmId === plan.ids.at(-1))!;
    const upstream = roads.find((q) => q.osmId === plan.from)!;
    for (const replacement of [
      { ...r, pts: r.pts.map((v, i) => (i === 2 ? v + 1 : v)) },
      { ...r, elev: r.elev!.map((v, i) => (i === 1 ? v + 1 : v)) },
      { ...upstream, width: upstream.width + 0.1 },
    ]) {
      const played = playableRoads(roads.map((q) => (q.osmId === replacement.osmId ? replacement : q)));
      expect(played.some((q) => plan.ids.includes(q.osmId))).toBe(false);
      expect(played.some((q) => q.osmId === rampChains[0].ids[0])).toBe(true);
    }
  });
  it.each(rampChains)('$name 至 $to 缺中段或前後承接路時均不放行', ({ from, to, ids }) => {
    const set = new Set<number>(ids);
    for (const id of [from, ...ids, to]) {
      const kept = playableRoads(roads.filter((r) => r.osmId !== id));
      expect(kept.some((r) => set.has(r.osmId))).toBe(false);
    }
  });
  it('量化高度差、反向或重複道路不能造成半條路懸空', () => {
    const chain = rampChains[4];
    const part = extra.find((r) => r.osmId === chain.ids[1])!;
    const rest = roads.filter((r) => r !== part);
    for (const bad of [
      [{ ...part, elev: part.elev!.map((y) => y + 1) }],
      [{ ...part, oneway: false }],
      [{ ...part, pts: [...part.pts].reverse() }],
      [part, part],
    ]) {
      const survivors = playableRoads([...rest, ...bad]);
      expect(
        survivors
          .filter((r) => r.name === chain.name && r.highway === 'trunk_link')
          .map((r) => r.osmId)
          .sort(),
      ).toEqual([...rampChains[5].ids].sort());
    }
  });
});
