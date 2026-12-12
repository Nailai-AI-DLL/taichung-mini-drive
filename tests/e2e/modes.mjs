// 使用 npm run build 產物。自由探索與接送分別開新工作階段，避免沿用上一輪進度。
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const output = 'tests/e2e/out';
mkdirSync(output, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'error' });
const index = JSON.parse(readFileSync('public/map/range-a/index.json', 'utf8'));
let browser;
const errors = [], summary = {};
const url = server.resolvedUrls.local[0] + '?traffic=off';
const state = page => page.evaluate(() => window.__game.state());
async function open(dpr) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: dpr });
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  return page;
}
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await open(1);
  let releaseSky;
  const sky = new Promise(done => { releaseSky = done; });
  await p.route('**/skyline.json*', async route => { await sky; await route.continue().catch(() => {}); });
  await p.goto(url);
  await p.waitForFunction(() => window.__game);
  assert.equal((await state(p)).skylinesLoaded, false);
  releaseSky();
  await p.screenshot({ path: output + '/title.jpg' });
  const sound = p.locator('.drive-settings input[type=checkbox]');
  assert.equal(await sound.isChecked(), false);
  await sound.check();
  await p.selectOption('.drive-settings select[name=quality]', 'low');
  await p.click('[data-play="free"]');
  await p.keyboard.press('h');
  await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => !!document.activeElement.closest('#overlay, .bigmap')), false);
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.action), 'pause');
  assert.equal((await state(p)).quality, 'low');
  assert.equal(await sound.isChecked(), true);
  await sound.uncheck();
  await p.selectOption('.drive-settings select[name=quality]', 'high');
  assert.equal((await state(p)).gtao, true);
  await p.selectOption('.drive-settings select[name=quality]', 'balanced');
  await p.keyboard.press('Escape');
  assert.equal((await state(p)).paused, false);
  assert.equal(await p.evaluate(() => document.getElementById('overlay').inert), true);
  await p.waitForFunction(() => window.__game.state().carModelLoaded);
  for (const night of [false, true]) {
    for (let mode = 0; mode < 4; mode++) {
      await p.evaluate(({ night, mode }) => { window.__game.setCamera(mode); window.__game.setNight(night); }, { night, mode });
      await p.waitForTimeout(350);
      const s = await state(p);
      assert.equal(s.firstPerson, mode === 2);
      assert.equal(s.headlightIntensity > 0, night);
      await p.screenshot({ path: output + '/' + (night ? 'night' : 'day') + mode + '.jpg', quality: 84 });
    }
  }
  const place = index.places.find(pl => pl.id === 'council');
  await p.keyboard.press('m');
  const box = await p.locator('.bigmap canvas').boundingBox();
  const [x0,z0,x1,z1] = index.meta.bounds;
  await p.mouse.click(box.x + box.width * (place.x-x0)/(x1-x0), box.y + box.height * (place.z-z0)/(z1-z0));
  await p.waitForFunction(() => !window.__game.state().bigMapOpen);
  const council = await state(p);
  summary.councilMetres = Math.hypot(council.x-place.px,council.z-place.pz);
  assert.ok(summary.councilMetres < 10, String(summary.councilMetres));
  let releaseTiles;
  const delayed = new Promise(done => { releaseTiles = done; });
  await p.route('**/tiles/*.json*', async route => { await delayed; await route.continue().catch(() => {}); });
  await p.keyboard.press('m');
  await p.locator('.bigmap-shortcut-btn').nth(4).click();
  await p.waitForFunction(() => window.__game.state().travelling);
  await p.waitForTimeout(300);
  await p.keyboard.press('Escape');
  releaseTiles();
  await p.waitForTimeout(500);
  const cancel = await state(p);
  assert.ok(!cancel.bigMapOpen && !cancel.travelling && Math.hypot(cancel.x-council.x, cancel.z-council.z) < 1 && Math.abs(cancel.y - council.y) < 1);
  await p.keyboard.press('m');
  await p.locator('.bigmap-shortcut-btn').nth(4).click();
  await p.waitForFunction(() => !window.__game.state().bigMapOpen);
  await p.waitForTimeout(700);
  const elevated = await state(p);
  assert.ok(elevated.x > 5000);
  await p.keyboard.press('r');
  await p.waitForTimeout(600);
  const reset = await state(p);
  assert.ok(Math.abs(reset.y - elevated.y) < 1);
  summary.bridge = { y: elevated.y, resetY: reset.y, road: reset.roadName };
  await p.keyboard.press('Escape');
  await p.click('[data-action="title"]');
  await p.click('[data-play="pickup"]');
  await p.waitForFunction(() => window.__game.state().pickup.target, null, { timeout: 3000 });
  const restart = await state(p);
  summary.switchToPickup = { x: restart.x, z: restart.z, phase: restart.pickup.phase };
  assert.equal(restart.pickup.phase, 'pickup');
  await p.close();
  for (const dpr of [1, 2]) {
    const page = await open(dpr);
    await page.goto(url);
    await page.click('[data-play="pickup"]');
    await page.waitForFunction(() => window.__game.state().pickup.target);
    await page.keyboard.press('m');
    assert.equal(await page.locator('.bigmap-shortcut-btn:disabled').count(), 8);
    await page.keyboard.press('Escape');
    const phases = [];
    for (const phase of ['dropoff', 'success']) {
      const s = await state(page);
      const t = s.pickup.target;
      console.log('pickup', dpr, s.pickup.phase, t);
      // 保留遊戲的物理、到站和結算流程，只省略兩點間手動開車的時間。
      await page.evaluate(t => window.__game.teleport(t.x,t.z,0,t.surfaceY),t);
      await page.waitForFunction(expected => window.__game.state().pickup.phase === expected, phase, { timeout: 8000 });
      phases.push((await state(page)).pickup.phase);
    }
    const delivered = await state(page);
    assert.equal(delivered.pickup.respect, 1);
    await page.keyboard.press('Escape');
    await page.click('[data-action="title"]');
    await page.click('[data-play="free"]');
    assert.equal(await page.locator('.cici-banner.show').count(), 0);
    summary['dpr'+dpr] = { phases, respect: delivered.pickup.respect };
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(summary));
} finally {
  writeFileSync(output + '/modes.json',JSON.stringify({summary,errors},null,2));
  await browser?.close();
  await server.close();
}
