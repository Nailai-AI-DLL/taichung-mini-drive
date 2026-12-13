// node tests/e2e/section-view.mjs [10A QA 目錄] [輸出目錄]
// 直接打開交付的單一 HTML，包含手機、桌面與離線瀏覽，不需要啟動 Vite。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const [dir = 'docs/qa/taichung-10-2026-12-13/sections', out = 'tests/e2e/out/section-view'] = process.argv.slice(2);
const html = pathToFileURL(join(dir, 'scale-view.html')).href;
const stats = JSON.parse(readFileSync(join(dir, 'section-candidates.json'), 'utf8'));
const walls = JSON.parse(readFileSync(join(dir, 'setback-audit.json'), 'utf8'));
const { before, after } = JSON.parse(readFileSync(join(dir, 'stations.json'), 'utf8')).find(
  (s) => s.before.id === 1376,
);
assert.equal(before.road, after.road);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const rows = [],
  errors = [];
try {
  for (const width of [1440, 390]) {
    const mobile = width < 500;
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 950 },
      isMobile: mobile,
      hasTouch: mobile,
      offline: true,
    });
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (r.url().startsWith('http')) errors.push(r.url());
    });
    await page.goto(html);
    const q = page.locator('#query'),
      filters = page.locator('.filters button'),
      versions = page.locator('.segment button');
    const counts = async () =>
      (await page.locator('.filters b').allTextContents()).slice(0, -1).map((v) => Number(v.replaceAll(',', '')));
    const tally = await counts();
    assert.equal(tally[0], stats.paired);
    assert.equal(tally[1], stats.recovered.length);
    assert.equal(tally[2] + tally[3], stats.above2After);
    assert.equal(tally[5], walls.current.segments);
    await q.fill('R0002-1376');
    assert.equal(await page.locator('h2').innerText(), before.road);
    assert.equal(await page.locator('.profile rect').count(), 3);
    await page.getByTitle('放大至已選斷面').click();
    const size = await page.evaluate(() => ({
      viewport: window.innerWidth,
      content: document.documentElement.scrollWidth,
    }));
    assert.equal(size.viewport, size.content);
    const map = page.locator('canvas');
    const beforeShot = await map.screenshot();
    await page.screenshot({ path: join(out, width + '.jpg'), fullPage: true, quality: 86 });
    await versions.first().click();
    assert.match(await page.locator('.tag').innerText(), /^9A/);
    assert(!beforeShot.equals(await map.screenshot()), '地圖版本切換無效');
    await filters.last().click();
    const previous = await counts();
    assert.equal(previous[2] + previous[3], stats.above2Before);
    assert.equal(previous[5], walls.baseline.segments);
    await versions.last().click();
    await filters.nth(5).click();
    assert((await page.locator('#info').innerText()).includes('同源待查'));
    await filters.nth(1).click();
    const first = await page.locator('#place').innerText();
    await map.press('ArrowRight');
    assert.notEqual(await page.locator('#place').innerText(), first);
    await q.fill('找不到這一條道路');
    assert(await page.locator('#empty').isVisible());
    await filters.last().click();
    assert.deepEqual(await counts(), tally);
    rows.push({ width, size, previous, tally });
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log(rows);
} finally {
  await browser.close();
  writeFileSync(join(out, 'checks.json'), JSON.stringify({ rows, errors }, null, 2) + '\n');
}
