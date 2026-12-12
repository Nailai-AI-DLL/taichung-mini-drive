import { describe, expect, it } from 'vitest';
import { QUANT, type WorldRoad } from '../../src/map/types';
import type { Pt } from '../../src/world/gen/geom';
import { applyCorridorTransitions, transitionLine } from '../../tools/map-build/lib/corridor-transitions';

const quant = (line: Pt[]) => line.flatMap(p => p.map(v => Math.round(v * QUANT)));
function source(id: number, line: Pt[], width: number, sidewalk: number, nodes: number[]) {
  const road: WorldRoad = {
    osmId: id, name: '敦化路一段', nameEn: '', highway: 'tertiary', oneway: true,
    width, sidewalk, lanes: 2, widthFrom: 'gov', pts: quant(line),
  };
  return { id, line, nodes, pieces: [road] };
}

describe('寬路分幅漸變', () => {
  it('保留端點、交會點與零位移緩衝，原線長直段不因局部偏移而整段歪斜', () => {
    let next = 0;
    const { line, nodes } = transitionLine([[0,0],[150,0],[500,0]], [11,12,13],
      [[90,[90,0],[210,0],3]], new Set([12]), () => --next);
    expect(new Set(nodes).size).toBe(line.length);
    expect(line[nodes.indexOf(12)]).toEqual([150,0]);
    expect(line[0]).toEqual([0,0]);
    expect(line.at(-1)).toEqual([500,0]);
    expect(Math.max(...line.map(p => p[1]))).toBeCloseTo(3,1);
    expect(line.find(p => p[0] > 225 && p[0] < 250)?.[1]).toEqual(0);
    for (let i=1; i<line.length; i++) {
      const ds = line[i][0] - line[i-1][0];
      expect(ds).toBeGreaterThan(0);
      expect(Math.abs(line[i][1]-line[i-1][1])/ds).toBeLessThan(0.21);
    }
  });

  it('不同方向均向右側展開，敦化相交的兩幅柏油分開，行穿節點與共享接點不變', () => {
    const a = source(584334879, [[1137.3,-2577.2],[1040.4,-2525.5],[984.9,-2495]], 6,6,[1,2,3]);
    const b = source(584334881, [[987.6,-2491.1],[994.4,-2494.9],[1043,-2521.7]],5.44,6,[4,5,6]);
    const c = source(584334882, [[1043,-2521.7],[1129.1,-2565.8]],6.3,4,[6,7]);
    const crossing = [994.4,-2494.9];
    // 服務道路校正已先配置 -1、-2，另有行穿線保留 -3。
    const service = source(1234, [[200,300],[202,304]],4.5,0,[-1,-2]);
    service.pieces[0].highway = 'service';
    const updated = applyCorridorTransitions([service,a,b,c],[{nodes:[5,-3]}]);
    expect(updated).toHaveLength(3);
    expect(b.line[b.nodes.indexOf(5)]).toEqual(crossing);
    expect(b.line.at(-1)).toEqual(c.line[0]);
    expect(b.pieces[0].width).toBe(6);
    expect(c.pieces[0].sidewalk).toBe(6);
    for (const w of [a,b,c]) {
      expect(w.line.length).toBe(w.nodes.length);
      expect(w.pieces[0].pts).toEqual(quant(w.line));
      expect(w.pieces[0].lanes).toBe(2);
    }
    const virtual = [a,b,c].flatMap(w => w.nodes.filter(n=>n<0));
    expect(service.nodes).toEqual([-1,-2]);
    expect(virtual.every(id => id < -3)).toBe(true);
    expect(new Set(virtual).size).toBe(virtual.length);
    for (const [x,z,other] of [[1013.52,-2508.64,b],[1095.34,-2551.17,c]] as const) {
      const signed = (w: typeof a) => {
        const offsets = w.line.map(([px,pz]) => [(px-x)*0.886-(pz-z)*0.464,(px-x)*0.464+(pz-z)*0.886]);
        const i = offsets.findIndex(([s],j) => j>0 && (s>0) !== (offsets[j-1][0]>0));
        const [s,t] = offsets[i-1], [end,v] = offsets[i];
        return t+(v-t)*s/(s-end);
      };
      expect(signed(other)-signed(a)).toBeGreaterThan((a.pieces[0].width+other.pieces[0].width)/2+1.5);
    }
  });

  it('不修改非目標道路、跨區裁切、其他圖層或手動指定的路幅', () => {
    const ways = Array.from({length:6}, (_,i) =>
      source(584334882,[[1043,-2521.7],[1129.1,-2565.8]],6.3,4,[i*2+1,i*2+2]));
    ways[0].pieces[0].layer = 1;
    ways[1].pieces[0].widthFrom = 'override';
    ways[2].pieces[0].width = 10;
    ways[3].pieces[0].pts[0] += 10;
    ways[4].pieces[0].oneway = false;
    ways[5].id = 100158;
    const before = structuredClone(ways);
    expect(applyCorridorTransitions(ways,[])).toEqual([]);
    expect(ways).toEqual(before);
  });
});

describe('環中東路北向分流', () => {
  const nodes = [2155713193,2155770748,2155770762,10595111828,2155770768];
  function north() {
    const w=source(205604288,[[6197.1,-779.8],[6203.8,-824.9],[6205.3,-862.1],[6206.4,-878.3],[6206.6,-882.3]],6,1,[...nodes]);
    w.pieces[0].name='環中東路二段';
    return w;
  }
  it('分流鼻端及行穿線不動，東側外緣沿市府路界，車道不折返', () => {
    const w=north(), original=w.line;
    expect(applyCorridorTransitions([w],[{nodes:nodes.slice(3)}])).toHaveLength(1);
    expect(w.line[0]).toEqual(original[0]);
    expect(w.line.slice(-2)).toEqual(original.slice(-2));
    expect(w.nodes.filter(n=>n>0)).toEqual(nodes);
    expect(w.pieces[0]).toMatchObject({width:6,sidewalk:1.5,pts:quant(w.line)});
    w.line.forEach(([x,z],i)=>{
      if (i===0) return;
      expect(z).toBeLessThan(w.line[i-1][1]);
      expect(x).toBeGreaterThanOrEqual(w.line[i-1][0]);
      const s=-779.8-z;
      if (s>=21 && s<=74) expect(x+4.5).toBeCloseTo(6207.6+0.0098*s,3);
    });
  });
  it('不移動新增共用節點或來源偏移的支線', () => {
    const w=north();
    expect(applyCorridorTransitions([w],[{nodes:[nodes[1]]}])).toEqual([]);
    w.line[2][0]++;
    w.pieces[0].pts=quant(w.line);
    expect(applyCorridorTransitions([w],[])).toEqual([]);
  });
});
