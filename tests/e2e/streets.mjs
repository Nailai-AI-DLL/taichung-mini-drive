// npm run build && node tests/e2e/streets.mjs [輸出目錄] [要拍的機位，以逗號分隔]
// 取固定鏡位、固定地形基準。預設關閉車流與 UI。末尾加 --quality 可含車流切換三檔畫質。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// 比較存檔版本時，地形和前端必須來自同一份建置。
const outDir = process.env.STREET_BUILD_DIR ?? 'dist';
const output = process.argv[2] || 'tests/e2e/out/streets';
const matrix = process.argv.includes('--quality');
const filter = process.argv[3] === '--quality' ? undefined : process.argv[3]?.split(',');
const qualities = matrix ? ['balanced', 'low', 'high', 'balanced'] : [null];
const { minX, minZ, cols, rows, step, heights, quant } = JSON.parse(readFileSync(join(outDir, 'map/range-a/elevation.json'), 'utf8'));
function ground(x, z) {
  const u = Math.max(0, Math.min(cols-1.001,(x-minX)/step)), v = Math.max(0, Math.min(rows-1.001,(z-minZ)/step));
  const i = Math.floor(u), j = Math.floor(v), at = (row) => (heights[row*cols+i]*(1+i-u)+heights[row*cols+i+1]*(u-i))/quant;
  return at(j)*(1+j-v)+at(j+1)*(v-j);
}
// 名稱、視點 X/Z、相對地面高度、方位角、望向距離、目標高度、夜間。
const shots = process.env.STREET_SHOTS ? JSON.parse(readFileSync(process.env.STREET_SHOTS, 'utf8')) : [
  ['sun', -1970, -560, 135, 235, 165, 228],
  ['moon', -1970, -560, 135, 235, 165, 228, true],
  ['hall', -1260, 338, 26, 211, 150, 19],
  ['hall-back', -1411, 592, 30, 31, 140, 20],
  ['seventh', -1820, 123, 57, 114, 260, 28],
  ['market-hall', 1951, 2654, 12, 303, 58, 6],
  ['taiyuan-night', 3754, 129, 3.6, 75, 26, 1.9, true],
  ['arcade', -752.2, -84.7, 1.9, 313, 10, 1.8],
  ['arcade-east', 842.2, 1557.7, 1.9, 217, 10, 1.8],
  ['taiyuan', 3754, 129, 3.6, 75, 26, 1.9],
  ['gongyi', -798, 1673, 3.5, 79, 29, 1.6],
  ['hankou', 3042, -94, 4.5, 90, 27, 1.7],
  ['huanzhong', 6193, -592, 65, 3, 64, 0],
  ['rongde', 1172, -2534, 48, 141, 52, 0],
  ['avenue', -2072, -319, 57, 128, 115, 1],
  ['avenue-drive', -1990, -237, 2.6, 129, 34, 2],
  ['wenxin', 1004, -828, 2.5, 85, 30, 3],
  ['shizheng', -1497, 1132, 3.4, 292, 37, 3.8],
  ['huilai', -1894, 393, 2.7, 33, 30, 3.5],
  ['fengjia', -1506, -1290, 2.6, 177, 26, 3.3],
  ['fuxing', -1508, -1260, 2.6, 8, 24, 3.7],
  ['market', -1506, -1290, 2.6, 177, 26, 3.3, true],
  ['wenhua', -1359, -1296, 2.1, 356, 22, 3],
  ['central', 1936, 2664, 2.5, 227, 28, 3.4],
  ['green-river', 2355, 3130, 2.5, 130, 32, 4.2],
  ['museum', -464, -2978, 4.3, 271, 90, 11],
  ['park', -544, -2321, 4.2, 269, 75, 8],
  ['opera', -2052, 284, 3.7, 124, 90, 9.5],
  ['station', 2639, 3031, 5, 154, 155, 14],
  ['station-night', 2639, 3031, 5, 154, 155, 14,true],
  ['avenue-night', -1990, -237, 2.6, 129, 34, 2, true],
  ['city', -1970, -560, 100, 159, 545, 7],
  ['city-night', -1970, -560, 100, 159, 545, 7,true],
  ['rongde-north', 860, -3660, 52, 180, 60, 0],
  ['huanzhong-over', 6185, -652, 60, 181, 62, 0],
  ['huanzhong-drive', 6172, -636, 2.7, 181, 38, 1.8],
  ['civic', 5522, 3192, 38, 171, 32, 0],
  ['taiyuan-bridge', 4525, 144, 44, 92, 53, 0],
  ['west-night', -1741, -1346, 2.4, 95.19443, 11.04536, 3.8, true],
  ['west-day', -1741, -1346, 2.4, 95.19443, 11.04536, 3.8],
  ['shop-night', -1401, -1428, 1.9, 302.47119, 13.03840, 2.5, true],
  ['shop-day', -1401, -1428, 1.9, 302.47119, 13.03840, 2.5],
  ['west-repeat', -1741, -1346, 2.4, 95.19443, 11.04536, 3.8, true],
];
const server = await preview({build:{outDir},preview:{host:'127.0.0.1',port:0,strictPort:true},logLevel:'error'});
const results = [], errors = [];
mkdirSync(output, { recursive:true });
let browser;
try {
  browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
  page.on('response',r=>{if(r.status()>=400) errors.push([r.url(),r.status()])});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text())});
  await page.goto(server.resolvedUrls.local[0]+(matrix ? '?traffic=on' : '?traffic=off'));
  await page.click('button[data-play="free"]');
  await page.waitForFunction(()=>window.__game?.state().carModelLoaded);
  await page.keyboard.press('Escape');
  await page.addStyleTag({content:'body > :not(#game){ visibility:hidden!important }'});
  for(const [name,x,z,h,heading,d,aim,night=false] of shots) {
    if(filter && !filter.includes(name)) continue;
    const a=heading*Math.PI/180, lx=x+Math.sin(a)*d, lz=z-Math.cos(a)*d;
    const view={x,y:ground(x,z)+h,z,lx,lz,ly:ground(lx,lz)+aim};
    const start=await page.evaluate(({view,night})=>{
      const g=window.__game;
      g.setNight(night);
      g.inspect(view);
      return g.state().frames;
    },{view,night});
    await page.waitForFunction(start=>window.__game.state().frames>start+95,start,{timeout:45000});
    // 街道物件比建築晚生成。只等固定幀數時，電腦忙碌會拍到缺攤車與路燈的畫面。舊版建置沒有這個查詢。
    await page.waitForFunction(([x,z])=>window.__game.areaReady?.(x,z)??true,[x,z],{timeout:45000});
    for (const [pass, quality] of qualities.entries()) {
      if (quality) {
        const frame = await page.evaluate(q => {
          window.__game.setQuality(q);
          return window.__game.state().frames;
        }, quality);
        await page.waitForFunction(f => window.__game.state().frames > f + 14, frame);
      }
      const s = await page.evaluate(() => window.__game.state());
      assert.ok(s.chunksLoaded > 0 && s.tilesLoaded > 0 && s.triangles > 0, name);
      assert.ok(s.cameraPos.every((n,i) => Math.abs(n-[x,view.y,z][i]) < .01));
      if (quality) {
        assert.equal(s.quality, quality);
        assert.equal(s.shadowSize, quality === 'low' ? 1024 : 2048);
        assert.equal(s.shadowAutoUpdate, !night);
        assert.equal(s.gtao, quality === 'high');
        assert.equal(s.bloom, quality !== 'low');
        assert.ok(s.trafficCars > 0);
      }
      const file = quality ? name + '-' + pass + '-' + quality : name;
      await page.screenshot({path:join(output,file+'.jpg'),quality:90});
      results.push({name,view,night,tiles:s.tilesLoaded,chunks:s.chunksLoaded,triangles:s.triangles,calls:s.drawCalls,
        ...(quality && {quality, vehicles:s.trafficCars, textures:s.textures, geometries:s.geometries})});
      console.log(file,s.drawCalls,s.triangles,errors.length);
    }
  }
  assert.equal(results.length, (filter?.length ?? shots.length) * qualities.length);
  assert.deepEqual(errors,[]);
} finally {
  writeFileSync(join(output,'capture.json'),JSON.stringify({results,errors},null,2)+'\n');
  await browser?.close();
  await server.close();
}
