// npm run build 後，以發行版驗證低地鏡頭及東北高地邊界。
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'error' });
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(server.resolvedUrls.local[0] + '?traffic=off');
  await page.waitForFunction(() => window.__game);
  await page.click('button[data-play="free"]');
  const state = () => page.evaluate(() => window.__game.state());
  await page.evaluate(() => window.__game.teleport(-2417.2, 2132.2, 0));
  await page.waitForFunction(() => {
    const s = window.__game.state();
    return s.y < 0 && Math.abs(s.cameraPos[1] - s.y - 3.2) < 0.2;
  });
  const low = await state();
  await page.evaluate(() => window.__game.teleport(8010.6, -3991, 2.35));
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__game.state().z < -3996);
  await page.waitForTimeout(2300);
  await page.keyboard.up('w');
  const high = await state();
  assert.ok(high.y > 260 && high.z >= -4000 && high.z < -3991, JSON.stringify(high));
  // Force an overshoot beyond every edge and corner of the pinned range-a map.
  // Re-enter at the same interior checkpoint and confirm physics resumes.
  for (const [x,z] of [[-4110,0],[8660,0],[0,-4010],[0,4010],
    [-4110,-4010],[-4110,4010],[8660,-4010],[8660,4010]]) {
    await page.evaluate(([x,z]) => {
      const g = window.__game;
      g.teleport(-2417.2,2132.2,0);
      g.teleport(x,z,0,350);
    },[x,z]);
    await page.waitForFunction(() => {
      const s = window.__game.state();
      return Math.hypot(s.x+2417.2,s.z-2132.2)<1 && s.y<0 && Number.isFinite(s.speedKmh);
    },null,{timeout:5000});
  }
  await page.keyboard.down('w');
  await page.waitForFunction(()=>window.__game.state().speedKmh>3,null,{timeout:5000});
  await page.keyboard.up('w');
  assert.deepEqual(errors, []);
  console.log({ cameraDelta: low.cameraPos[1] - low.y, boundaryZ: high.z, elevation: high.y });
} finally {
  await browser?.close();
  await server.close();
}
