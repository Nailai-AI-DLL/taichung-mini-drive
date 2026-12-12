// Exact horizontal transects through source and exported footprints. Distances are in metres.
// Signed coordinate increases to the left of the R0002 path. Holes are handled by parity.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import Flatbush from 'flatbush';

export function cuts(rings, x, z, dx, dz) {
  const hits = [];
  for (const ring of rings) {
    let [a,b] = ring.at(-1);
    let s = (a-x)*dx + (b-z)*dz;
    for (const [c,d] of ring) {
      const t = (c-x)*dx + (d-z)*dz;
      if ((s>0) !== (t>0)) {
        const u = s/(s-t);
        hits.push((a-x+u*(c-a))*dz - (b-z+u*(d-b))*dx);
      }
      a=c; b=d; s=t;
    }
  }
  assert.equal(hits.length%2, 0);
  hits.sort((a,b) => a-b);
  const spans = [];
  for (let i=0; i<hits.length; i+=2) {
    if (hits[i+1]-hits[i]>1e-7) spans.push([hits[i], hits[i+1]]);
  }
  return spans;
}

function index(polygons) {
  const tree = new Flatbush(polygons.length);
  for (const {rings} of polygons) {
    let l=Infinity, r=-Infinity, b=Infinity, t=-Infinity;
    for (const [x,z] of rings[0]) {
      l=Math.min(l,x); r=Math.max(r,x); b=Math.min(b,z); t=Math.max(t,z);
    }
    tree.add(l,b,r,t);
  }
  tree.finish();
  return ({x,z}, dx, dz) => {
    const w = Math.abs(dz)*60, h = Math.abs(dx)*60;
    const result = [];
    for (const i of tree.search(x-w,z-h,x+w,z+h)) {
      const {id,rings} = polygons[i];
      for (const [l,r] of cuts(rings,x,z,dx,dz)) {
        if (l<60 && r>-60) result.push([Math.max(-60,l), Math.min(60,r),id]);
      }
    }
    return result.sort((a,b) => a[0]-b[0] || a[1]-b[1] || String(a[2]).localeCompare(String(b[2])));
  };
}

// Keep every side, including unmatched cases. Limit both searches by the SAME reference edge.
export function first(spans, sign, limit) {
  let nearest = null;
  for (const [lo,hi,id] of spans) {
    const [start,end] = sign===1 ? [lo,hi] : [-hi,-lo];
    if (end<=0 || start>limit) continue;
    if (!nearest || start<nearest.start) nearest = {id,start};
  }
  return nearest;
}

export function trace(source, game, profiles, output) {
  const ref = index(source), model = index(game);
  const lines = [];
  for (const line of readFileSync(profiles,'utf8').trim().split('\n')) {
    const p = JSON.parse(line);
    if (p.status !== 'ok' && p.id !== 64709) continue;
    for (const s of p.samples) {
      assert.ok(s.ref && s.street);
      s.govBuildings = ref(s,p.dx,p.dz);
      s.gameBuildings = model(s,p.dx,p.dz);
      delete s.sensitivity;
    }
    lines.push(JSON.stringify(p));
  }
  writeFileSync(output, lines.join('\n')+'\n');
}
