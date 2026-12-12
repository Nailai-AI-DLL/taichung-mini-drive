// 正式建置，成都路 × 寧夏路。由遊戲物理時鐘換相，暫停後截圖。
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const output = process.argv[2] || 'tests/e2e/out/signals';
const view = {x:128.684,y:17.788,z:-59.302,lx:140.447,ly:21.006,lz:-64.913};
const server = await preview({preview:{host:'127.0.0.1',port:0,strictPort:true},logLevel:'error'});
const results = [], errors = [];
mkdirSync(output,{recursive:true});
let browser;
try {
  browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1});
  page.on('response', r => { if (r.status() >= 400) errors.push([r.url(),r.status()]); });
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(server.resolvedUrls.local[0]+'?traffic=off');
  await page.waitForFunction(() => window.__game?.state().carModelLoaded);
  await page.evaluate(v => {
    const g = window.__game;
    g.inspect(v);
    window.pole = () => g.trafficSignals().find(s => Math.hypot(s.p[0]-142.1,s.p[1]+62) < 0.2);
  }, view);
  await page.waitForFunction(() => !!window.pole());
  await page.click('button[data-play="free"]');
  await page.addStyleTag({content:'body > :not(#game){ visibility:hidden!important }'});
  for (const color of ['green','yellow','red']) {
    await page.waitForFunction(want => window.pole()?.color === want, color, {timeout:65000});
    await page.keyboard.press('Escape');
    const state = await page.evaluate(() => {
      const g = window.__game;
      const active = g.trafficSignals();
      return {pole:window.pole(),paused:g.state().paused,frames:g.state().frames,cars:g.trafficCars().length,
        active:active.length, stopLines:active.filter(h=>h.stopLineMatched).length};
    });
    assert.equal(state.paused,true);
    assert.equal(state.cars,0);
    assert.ok(state.stopLines > 0);
    assert.equal(state.pole.color,color);
    await page.waitForFunction(n => window.__game.state().frames > n+45,state.frames);
    assert.deepEqual(await page.evaluate(() => window.pole()),state.pole);
    await page.screenshot({path:join(output,color+'.jpg'),quality:94});
    results.push(state);
    await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
} finally {
  writeFileSync(join(output,'signals.json'),JSON.stringify({view,results,errors},null,2)+'\n');
  await browser?.close();
  await server.close();
}
