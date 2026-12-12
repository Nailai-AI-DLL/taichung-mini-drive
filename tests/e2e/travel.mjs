// npm run build && node tests/e2e/travel.mjs [建置目錄] [輸出檔]
// 將正常的大地圖移動及測試用直接定位分開執行，量關圖後第一幀和後續 65 幀。
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const outDir = process.argv[2] ?? 'dist';
const file = process.argv[3] ?? 'tests/e2e/out/travel.json';
const index = JSON.parse(readFileSync(join(outDir,'map/range-a/index.json'), 'utf8'));
const server = await preview({build:{outDir},preview:{host:'127.0.0.1',port:0,strictPort:true},logLevel:'error'});
const errors = [];
const browser = await chromium.launch({channel:'chrome',headless:true});

async function session() {
  const page = await browser.newPage({viewport:{width:1920,height:1080}});
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(() => window.__game);
  await page.click('button[data-play="free"]');
  await page.waitForTimeout(3000);
  return page;
}

try {
  const firstPage = await session();
  const map = await firstPage.evaluate(async ({place,bounds}) => {
    const g = window.__game, out = [], frame = () => new Promise(r => requestAnimationFrame(r));
    for (const mode of ['council','bridge','council','bridge']) {
      g.setBigMap(true);
      await frame();
      await frame();
      const canvas = document.querySelector('.bigmap canvas'), box = canvas.getBoundingClientRect();
      const [x0,z0,x1,z1] = bounds;
      const clientX = box.x + box.width*(place.x-x0)/(x1-x0), clientY = box.y + box.height*(place.z-z0)/(z1-z0);
      let last = await frame();
      const stamp = performance.now();
      if (mode === 'bridge') document.querySelectorAll('.bigmap-shortcut-btn')[4].click();
      else canvas.dispatchEvent(new MouseEvent('click',{clientX, clientY, bubbles:true}));
      const sync = performance.now()-stamp, pre = [], post = [];
      while (g.state().bigMapOpen && performance.now()-stamp < 15000) {
        const t = await frame();
        pre.push(t-last);
        last = t;
      }
      const s = g.state(), camOffset = Math.hypot(s.cameraPos[0]-s.x, s.cameraPos[2]-s.z);
      if (s.bigMapOpen || s.travelling) throw Error('快速移動未完成');
      for (let i=0; i<65; i++) {
        const t = await frame();
        post.push(t-last);
        last = t;
      }
      out.push({mode,x:s.x,z:s.z,sync,camOffset,total:pre.reduce((a,b) => a+b,0),
        preMax:pre.length ? Math.max(...pre) : null,first:post[0],postMax:Math.max(...post),
        loaded:s.chunksLoaded,settled:g.state().chunksLoaded});
    }
    return out;
  },{place:index.places.find(pl => pl.id === 'council'),bounds:index.meta.bounds});
  await firstPage.close();
  const nextPage = await session();
  const direct = await nextPage.evaluate(async () => {
    const g = window.__game, orig = g.state(), frame = () => new Promise(r => requestAnimationFrame(r));
    const out = [], route = [[-3200,orig.z],[-2417.2,2132.2],[8010.6,-3991],[orig.x,orig.z]];
    for (const [x,z] of [...route,...route]) {
      const t0 = await frame(), stamp = performance.now();
      g.teleport(x,z,90);
      const sync = performance.now()-stamp, loaded = g.state().chunksLoaded;
      const t1 = await frame(), t2 = await frame(), dt = [];
      let last = t2;
      for (let i=0; i<65; i++) {
        const t = await frame();
        dt.push(t-last);
        last = t;
      }
      const s = g.state();
      out.push({x,z,sync,loaded,dt1:t1-t0,dt2:t2-t1,both:t2-t0,worst65:Math.max(...dt),
        over34:dt.filter(v => v > 34).length,settled:s.chunksLoaded,y:s.y});
    }
    return out;
  });
  mkdirSync(dirname(file),{recursive:true});
  writeFileSync(file,JSON.stringify({map,direct,errors},null,2)+'\n');
  assert.deepEqual(errors,[]);
  for (const [i,r] of map.entries()) {
    const prev = map[i-1];
    if (prev) assert.ok(Math.hypot(r.x-prev.x,r.z-prev.z) > 8000);
    // 已載入的第一站在 click 內同步完成，攝影機要到下一個 frame 才更新。
    if (r.total > 0) assert.ok(r.camOffset < 15);
  }
  assert.ok(direct.every(r => Number.isFinite(r.y) && r.settled > 0));
  console.log(file);
} finally {
  await browser.close();
  await server.close();
}
