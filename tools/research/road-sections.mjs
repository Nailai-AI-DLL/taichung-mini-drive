// node --import tsx tools/research/road-sections.mjs [輸出 CSV] [地圖根目錄] [舊版 CSV]
// 以實際道路網格量測。需要 R0002、R0003 和 centerline-114.csv，暫存遮罩約 408 MB。
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fetchWorld } from '../../src/map/load.ts';
import { buildChunk } from '../../src/world/chunks.ts';

const output = process.argv[2] ?? 'tests/e2e/out/road-sections.csv';
const map = process.argv[3] ?? 'public/map';
const baseline = process.argv[4];
if (baseline) assert.notEqual(resolve(baseline), resolve(output), '新舊版 CSV 不可同名');
const gov = process.env.GOV ?? 'data/gov/roads';
const w = await fetchWorld('range-a', {
  fetchFn: async url => {
    assert.ok(url.startsWith('/map/'));
    return new Response(readFileSync(join(map, url.slice(5))));
  },
  initialTileRadius: Infinity,
});
assert.equal(w.tiles.loaded.size, w.tiles.available.size);
const { bounds, origin } = w.json.meta;
const [x0,z0,x1,z1] = bounds;
const scale = 2, width = scale*(x1-x0), height = scale*(z1-z0);
const mask = new Uint8Array(width*height);
const pixel = x => Math.min(width, Math.max(0, Math.ceil(x-0.5)));
const row = z => Math.min(height, Math.max(0, Math.ceil(z-0.5)));

// bit 0 為市府路面。對所有環做奇偶填色，保留安全島和河道等孔洞。
function drawReference() {
  const d = readFileSync(join(gov,'shp/surface/114期末_R0003_1106.shp'));
  assert.equal(d.readInt32LE(108),15);
  assert.equal(d.length,108+d.readInt32BE(104)*2, 'R0003 預期只有一筆 PolygonZ');
  const parts = d.readInt32LE(144), count = d.readInt32LE(148), start = 152+parts*4;
  const rows = Array.from({length:height}, () => []);
  for (let p=0; p<parts; p++) {
    const first = d.readInt32LE(152+p*4), end = p===parts-1 ? count : d.readInt32LE(156+p*4);
    let prevX, prevZ;
    for (let i=first; i<end; i++) {
      const x = (d.readDoubleLE(start+16*i)-origin.e-x0)*scale;
      const z = (origin.n-d.readDoubleLE(start+16*i+8)-z0)*scale;
      if (i>first) {
        const [ax,az,bx,bz] = z>prevZ ? [prevX,prevZ,x,z] : [x,z,prevX,prevZ];
        for (let j=row(az), last=row(bz); j<last; j++)
          rows[j].push(ax+(j+0.5-az)*(bx-ax)/(bz-az));
      }
      prevX=x;
      prevZ=z;
    }
  }
  rows.forEach((xs,j) => {
    assert.equal(xs.length%2,0,'路面邊界未閉合');
    xs.sort((a,b) => a-b);
    for (let i=0; i<xs.length; i+=2) mask.fill(1,j*width+pixel(xs[i]),j*width+pixel(xs[i+1]));
  });
}

// bit 1 為柏油與路口，bit 2 為人行道、路緣、分隔帶。只投影至 XZ 平面。
function triangle(ax,az,bx,bz,cx,cz,flag) {
  if (az>bz) return triangle(bx,bz,ax,az,cx,cz,flag);
  if (bz>cz) return triangle(ax,az,cx,cz,bx,bz,flag);
  for (let j=row(az), end=row(cz); j<end; j++) {
    const z = j+0.5, a = pixel(ax+(cx-ax)*(z-az)/(cz-az));
    const b = pixel(z<bz ? ax+(bx-ax)*(z-az)/(bz-az) : bx+(cx-bx)*(z-bz)/(cz-bz));
    for (let i=j*width+Math.min(a,b); i<j*width+Math.max(a,b); i++) mask[i] |= flag;
  }
}

drawReference();
for (const c of w.chunks.values()) {
  if (!c.roads.length && !c.street.junctions.length && !c.street.medians.length) continue;
  const m = buildChunk({
    // 廣場、停車通道、公園步道屬街廓內地表，不計入道路斷面。
    ...c, openSpaces:[], areas:[], waterways:[], buildings:[], landmarks:[],
    street:{...c.street, strips:[], crosswalks:[]},
    furniture:{...c.furniture, signals:[], busStops:[], signs:[], scooters:[], trees:[]},
  }, false, w.elevation, [], bounds);
  for (const mesh of [m.roadSurface,m.ground,m.roadMarks]) {
    const {position:v,index} = mesh;
    for (let j=0; j<index.length; j+=3) {
      const a=3*index[j], b=3*index[j+1], d=3*index[j+2];
      triangle((v[a]-x0)*scale,(v[a+2]-z0)*scale,(v[b]-x0)*scale,(v[b+2]-z0)*scale,
        (v[d]-x0)*scale,(v[d+2]-z0)*scale, mesh===m.roadSurface ? 2 : 4);
    }
  }
}

mkdirSync(dirname(output), {recursive:true});
const tmp = mkdtempSync(join(tmpdir(),'taichung-road-sections-'));
try {
  const program = fileURLToPath(new URL('./road_sections.py',import.meta.url));
  writeFileSync(join(tmp,'mask.bin'), mask);
  const result = spawnSync('python3',[program,gov,tmp,output,JSON.stringify({bounds,origin,scale,baseline})],{stdio:'inherit'});
  if (result.error) throw result.error;
  assert.equal(result.status,0,'斷面量測未完成');
} finally {
  rmSync(tmp,{recursive:true,force:true});
}
