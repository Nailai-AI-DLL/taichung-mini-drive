// 已核對 R0002 路段的分幅過渡。只用於完整留在圖內且與原量測相符的車行單向線。
// 正位移朝行車右側（外側），負值收回中央。絕不以規劃總寬當成柏油寬。
import type { WorldRoad } from '../../../src/map/types';
import { QUANT } from '../../../src/map/types';
import type { Pt } from '../../../src/world/gen/geom';
import { cumLength, pointAt } from '../../../src/world/gen/polyline';

interface Source {
  id: number;
  line: Pt[];
  nodes: number[];
  pieces: WorldRoad[];
}
type Shift = [reference: number, from: Pt, to: Pt, metres: number];
interface Treatment {
  name: string;
  width: number;
  sidewalk: number;
  section?: [width: number, sidewalk: number];
  runs: Shift[];
  junctionFactor?: number;
}

// 區間兩端取自 R0002 的實際段界，並非斷面測試點。側移量受分隔帶、路口和局部路幅限制。
const dunhua: Shift = [12446, [985.5,-2494.4], [1041.4,-2523.1], 2.8];
const dunhuaEast: Shift = [12471, [1041.4,-2523.1], [1149.1,-2579.5], 4.2];
const transitions = new Map<number, Treatment>([
  // 敦化三街至榮德路。兩向軸距小於兩幅柏油半寬之和。保留相鄰 25 m 段的分配。
  [584334879, {name:'敦化路一段', width:6, sidewalk:6, junctionFactor:8.5, runs:[dunhua, dunhuaEast]}],
  [584334881, {name:'敦化路一段', width:5.44, sidewalk:6, section:[6,6], junctionFactor:8.5, runs:[dunhua]}],
  [584334882, {name:'敦化路一段', width:6.3, sidewalk:4, section:[6.3,6], runs:[dunhuaEast]}],
  // 7197 只有一段，兩側各一線。對向 508000602 為 14.36 + 1.5，沿用其外緣分配。
  [508000601, {name:'崇美路', width:16, sidewalk:4, section:[14.36,1.5], runs:[]}],
  // 榮德路兩向外移僅限外緣不足的一側，保留中央明渠與既有車道寬。
  [584870105, {name:'榮德路', width:7.2, sidewalk:6.15, runs:[
    [12465,[1267.7,-2420.8],[1327.5,-2342.7],2.1],
    [12470,[1327.5,-2342.7],[1397.4,-2258.5],3.5],
  ]}],
  [444913341, {name:'榮德路', width:7.2, sidewalk:5.49, runs:[
    [12462,[861.5,-3849.8],[860,-3692.3],2.2],
  ]}],
  // 環中東。避開東山路口的明渠段與 205709391 側道。11463 的兩條同向車道局部重疊。
  [205604288, {name:'環中東路二段', width:6, sidewalk:1, section:[6,1.5], runs:[]}],
  [205620843, {name:'環中東路二段', width:12.6, sidewalk:1, runs:[
    [6514,[6184.1,-422.4],[6184.4,-485.1],-1.2],
    [6546,[6188.7,-880.3],[6189,-978.5],-1.2],
  ]}],
  [747528546, {name:'環中東路二段', width:12.6, sidewalk:1, runs:[
    [11586,[6218.9,-1340.1],[6243.2,-1546.3],-2.8],
  ]}],
  // 文心路保留捷運周邊中央淨空。不調整 100158 旁的停車場徑。
  [1050828247, {name:'文心路三段', width:16, sidewalk:4, runs:[
    [100212,[-433,-351.8],[-386.9,-390.4],-1.9],
  ]}],
  [340040500, {name:'文心路三段', width:14.08, sidewalk:1.5, runs:[
    [103251,[-865.3,59.4],[-819.5,6.2],-2.4],
  ]}],
  [362871962, {name:'文心路三段', width:16, sidewalk:4, runs:[
    [103346,[-865.3,59.4],[-914.6,130.8],-1.5],
  ]}],
]);

const smooth = (n: number) => {
  const t = Math.min(1, Math.max(0, n));
  return t * t * (3 - 2 * t);
};

function displacement(p: Pt, runs: Shift[], junction: number, junctionFactor: number) {
  let move = 0, weight = 0;
  for (const [,a,b,metres] of runs) {
    const dx = b[0]-a[0], dz = b[1]-a[1], len = Math.hypot(dx,dz);
    const s = ((p[0]-a[0])*dx+(p[1]-a[1])*dz)/len;
    const offset = Math.abs((p[0]-a[0])*dz-(p[1]-a[1])*dx)/len;
    if (offset > 25) continue;
    const reach = Math.min(s,len-s);
    // 兩段相鄰時互相銜接。以至少十倍位移長度完成漸變，交會節點位移為零。
    const taper = Math.max(16,10*Math.abs(metres));
    const influence = smooth(0.5 + reach / taper);
    move += metres * influence;
    weight += influence;
  }
  move /= Math.max(1, weight);
  // 短街廓需在保留節點前收回。最近共用節點控制回正距離，至少維持 16 m 漸變。
  return move * smooth(junction / Math.max(16, junctionFactor * Math.abs(move)));
}

export function transitionLine(line: Pt[], nodes: number[], runs: Shift[], fixed: Set<number>, next: () => number, junctionFactor = 10) {
  if (nodes.length !== line.length || line.length < 2) throw new Error('道路節點與折線長度不符');
  const arc = cumLength(line);
  const locks = arc.filter((_,i) => i===0 || i===line.length-1 || fixed.has(nodes[i]));
  const result: Pt[] = [], ids: number[] = [];
  const samples: { p: Pt; node?: number; shifted: boolean }[] = [];
  const emit = (s: number, p: Pt, node: number | undefined) => {
    const move = displacement(p,runs,Math.min(...locks.map(t=>Math.abs(t-s))),junctionFactor);
    if (Math.abs(move)<0.05) samples.push({p, node, shifted:false});
    else {
      const a = pointAt(line,arc,s-4).p, b = pointAt(line,arc,s+4).p;
      const dx = b[0]-a[0], dz = b[1]-a[1], length = Math.hypot(dx,dz);
      if (length<1) throw new Error('局部路幅折返');
      samples.push({p:[p[0]-move*dz/length,p[1]+move*dx/length], node, shifted:true});
    }
  };
  for (let i=0; i<line.length; i++) {
    emit(arc[i],line[i],nodes[i]);
    if (i===line.length-1) break;
    const length = arc[i+1]-arc[i];
    const n = Math.ceil(length/6);
    for (let k=1; k<n; k++) {
      const s = arc[i]+length*k/n;
      emit(s,pointAt(line,arc,s).p,undefined);
    }
  }
  // 保留漸變區兩端最近的零位移點，避免變形沿著一條長直線延伸至遠方路口。
  for (const [i,s] of samples.entries()) {
    if (s.node === undefined && !s.shifted && !samples[i-1]?.shifted && !samples[i+1]?.shifted) continue;
    result.push(s.p);
    ids.push(s.node ?? next());
  }
  return { line:result, nodes:ids };
}

// 軍福十五路以南的北向分流。起點至終點沿 -Z 前進，東側為 +X。
// R0003 在分流段的東緣約為 X=6207.60+0.0098s。先平滑展開兩幅，再沿東緣平行，
// 最後於行穿線前接回原軸。分流鼻端保留相交柏油，不畫穿過車流的分隔島。
export function huanzhongFork(line: Pt[], nodes: number[], fixed: Set<number>, next: () => number) {
  const expected=[2155713193,2155770748,2155770762,10595111828,2155770768];
  const positions:Pt[]=[[6197.1,-779.8],[6203.8,-824.9],[6205.3,-862.1],[6206.4,-878.3],[6206.6,-882.3]];
  if (line.length!==5 || nodes.length!==5 || expected.some((n,i)=>n!==nodes[i]) ||
      fixed.has(nodes[1]) || fixed.has(nodes[2]) ||
      positions.some(([x,z],i)=>Math.hypot(line[i][0]-x,line[i][1]-z)>.2)) return;
  const first=line[0], end=line[3], limit=first[1]-end[1];
  const out:Pt[]=[first], ids=[nodes[0]];
  const axis=(s:number)=>6207.6+0.0098*s-4.5; // 3 m 半幅、1.5 m 步道
  function lateral(s:number){
    // 三次 Hermite 起點切線向外，終點與平行段相切，避免等速橫移產生兩個硬折角。
    const t=Math.min(s/21,1), fan=t*(1.52+t*(-0.04-0.48*t));
    const x=first[0]+(axis(s)-first[0])*fan;
    return x+(end[0]-x)*smooth(1-(limit-s)/24);
  }
  for(let i=1;i<=3;i++){
    const from=line[i-1][1],to=line[i][1];
    if (from-to<4) return;
    const count=Math.ceil((from-to)/4);
    for(let k=1;k<=count;k++){
      const z=from+(to-from)*k/count;
      out.push(i===3&&k===count ? end : [lateral(first[1]-z),z]);
      ids.push(k===count?nodes[i]:next());
    }
  }
  out.push(line[4]);
  ids.push(nodes[4]);
  return {line:out,nodes:ids};
}

export function applyCorridorTransitions(ways: Source[], crossings: { nodes: number[] }[]) {
  const seen=new Set<number>(), fixed=new Set<number>();
  for (const way of ways) for (const id of way.nodes) {
    if (seen.has(id)) fixed.add(id);
    seen.add(id);
  }
  for (const c of crossings) for (const id of c.nodes) fixed.add(id);
  let extra = -1;
  const next = () => {
    while (seen.has(extra) || fixed.has(extra)) extra--;
    return extra--;
  };
  const audit = [];
  for (const w of ways) {
    const profile = transitions.get(w.id);
    if (!profile || w.pieces.length !== 1 || w.nodes.length !== w.line.length) continue;
    const road=w.pieces[0];
    if (road.osmId!==w.id || !road.oneway || road.elev || road.layer || road.widthFrom==='override' ||
        road.name!==profile.name || road.width!==profile.width || road.sidewalk!==profile.sidewalk ||
        road.pts.length!==w.line.length*2 ||
        w.line.some((p,i)=>Math.abs(p[0]-road.pts[2*i]/QUANT)>.06 || Math.abs(p[1]-road.pts[2*i+1]/QUANT)>.06)) continue;
    const before = { pts:road.pts, width:road.width, sidewalk:road.sidewalk };
    const shape=w.id===205604288 ? huanzhongFork(w.line,w.nodes,fixed,next)
      : transitionLine(w.line,w.nodes,profile.runs,fixed,next,profile.junctionFactor);
    if (!shape) continue;
    const pts=shape.line.flatMap(([x,z])=>[Math.round(x*QUANT),Math.round(z*QUANT)]);
    const [width,sidewalk]=profile.section ?? [road.width,road.sidewalk];
    const after={pts,width,sidewalk};
    Object.assign(w,shape);
    Object.assign(road,after);
    audit.push({osmId:w.id,before,after});
  }
  return audit;
}
