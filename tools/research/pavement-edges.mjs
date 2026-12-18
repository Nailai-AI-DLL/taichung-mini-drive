import { TERRAIN_CHUNK_DIVS } from '../../src/world/gen/terrain.ts';

// 地形折線是 X、Z 或 X+Z 等值線。逐一檢查交點，補充三角形中心取樣。
export function auditPavementEdges(meshes, road, terrain, drop, chunkSize) {
  const step = chunkSize / TERRAIN_CHUNK_DIVS;
  let edges = 0, samples = 0, missing = 0, above = 0, exposed = 0, maxM = 0;
  const examples = [], rawExamples = [];
  let rawAbove = 0, rawExposed = 0, rawMaxM = -Infinity;
  for (const {position:p,index} of meshes) {
    const seen = new Set();
    for (let i=0;i<index.length;i+=3) for (let j=0;j<3;j++) {
      const a = 3*index[i+j], b = 3*index[i+(j+1)%3];
      const key = Math.min(a,b)*p.length + Math.max(a,b);
      if (seen.has(key)) continue;
      seen.add(key);
      edges++;
      const test = t => {
        const x = p[a]+(p[b]-p[a])*t, z = p[a+2]+(p[b+2]-p[a+2])*t;
        const y = p[a+1]+(p[b+1]-p[a+1])*t;
        const h = terrain.at(x,z,true);
        samples++;
        if (h === null) { missing++; return; }
        const delta = h-drop-y;
        rawMaxM = Math.max(rawMaxM, h-y);
        if (h-y > 0.02) {
          rawAbove++;
          const top = Math.max(y,road.at(x,z,true) ?? y);
          if (h-top > 0.02) {
            rawExposed++;
            if (rawExamples.length < 12) rawExamples.push({x,z,delta:h-top});
          }
        }
        maxM = Math.max(maxM,delta);
        if (delta <= 0.02) return;
        above++;
        const height = h-drop-Math.max(y,road.at(x,z,true) ?? y);
        if (height <= 0.02) return;
        exposed++;
        if (examples.length < 40) examples.push({x,z,height});
      };
      const cross = (u,v) => {
        for (let k=Math.floor(Math.min(u,v)/step)+1;k*step<Math.max(u,v);k++) test((k*step-u)/(v-u));
      };
      test(0.5);
      cross(p[a],p[b]);
      cross(p[a+2],p[b+2]);
      cross(p[a]+p[a+2],p[b]+p[b+2]);
    }
  }
  return {step, edges, samples, missing, above, exposed, maxM, rawAbove, rawExposed, rawMaxM, rawExamples, examples};
}
