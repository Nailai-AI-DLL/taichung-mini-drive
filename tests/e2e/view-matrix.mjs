// Run against the local game only. Capture all view states at the same spawn.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const out = 'tests/e2e/out/view-matrix';
mkdirSync(out,{recursive:true});
const server = await createServer({server:{host:'127.0.0.1', port:0},logLevel:'error'});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:'chrome',headless:true});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  const errors = [];
  page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForFunction(()=>window.__game);
  await page.evaluate(()=>window.__game.start());
  for (const night of [false,true]) for (const mode of [0,1,2,3]) {
    const state = await page.evaluate(async ([night,mode])=>{
      const g = window.__game;
      g.setCamera(mode);
      g.setNight(night);
      for(let i=0;i<6;i++) await new Promise(requestAnimationFrame);
      return g.state();
    },[night,mode]);
    assert.equal(state.firstPerson,mode===2);
    assert.equal(state.headlightIntensity>0,night);
    assert.ok(state.cameraPos.every(Number.isFinite) && state.drawCalls>0);
    await page.screenshot({path:`${out}/${night?'night':'day'}-${mode}.png`});
  }
  assert.deepEqual(errors,[]);
  console.log('8 view states passed');
} finally {
  await browser?.close();
  await server.close();
}
