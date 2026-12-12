// node tests/e2e/review-9.mjs [本機截圖目錄] [QA 根目錄]
// 離線驗收三個檢視頁面，逐張比對相機清單與實際解碼的圖檔。
import { chromium } from 'playwright-core';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const [out = 'tests/e2e/out/qa-9', dir = 'docs/qa/taichung-9-2026-12-13'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const from = (path) => pathToFileURL(join(dir, path)).href;
const read = (path) => JSON.parse(readFileSync(join(dir, path), 'utf8'));
const images = ['scale', 'bridges', 'markings', 'districts'].flatMap((group) =>
  read(group + '/views.json').map(([id]) => ({ id, group })),
);
assert.equal(images.length, 43);
assert.equal(new Set(images.map((r) => r.id)).size, 43);
const runs = read('final/drive.json').runs;
const report = { chrome: browser.version(), checks: [] };
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: width < 400 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('requestfailed', (req) => errors.push(req.url()));
    page.setDefaultTimeout(6000);
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const shot = async (name) => {
      assert(await fits(), name + ' 超寬');
      await page.screenshot({ path: join(out, name + '-' + width + '.jpg'), quality: 90, fullPage: true });
    };
    await page.goto(from('compare.html'));
    for (const { id, group } of images) {
      await page.waitForFunction(
        (id) =>
          document.getElementById('now').src.endsWith('/' + id + '.jpg') &&
          !document.getElementById('view').classList.contains('loading'),
        id,
      );
      const pair = await page.evaluate(() =>
        ['old', 'now'].map((id) => {
          const el = document.getElementById(id);
          return [el.src, el.naturalWidth, el.naturalHeight];
        }),
      );
      for (const [j, [url, w, h]] of pair.entries()) {
        assert.equal(url, from(group + (j ? '/after/' : '/before/') + id + '.jpg'));
        assert(w >= 1000 && h > 0);
      }
      assert.deepEqual(pair[0].slice(1), pair[1].slice(1));
      assert(await fits(), id);
      if (id === 'huilai' || id === 'xitun-turn') await shot(id);
      await page.keyboard.press('d');
    }
    await page.keyboard.press('a');
    assert.equal(await page.locator('#idx').innerText(), '43 / 43');
    await page.locator('[data-at="0"]').click();
    assert.equal(await page.locator('#split').inputValue(), '0');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#split').inputValue(), '2');
    await page.keyboard.press('0');
    assert.equal(await page.locator('#split').inputValue(), '50');
    await page.locator('#stages button').nth(1).click();
    await page.locator('#thumbs .thumb').last().click();
    await page.waitForFunction(() => !document.getElementById('view').classList.contains('loading'));
    assert.equal(await page.locator('#idx').innerText(), '16 / 43');
    await page.goto(from('compare.html') + '#market');
    await page.waitForFunction(() => document.getElementById('now').src.endsWith('/market.jpg'));
    assert.equal(await page.locator('#time').innerText(), '夜間');
    await page.goto(from('scale/scale-view.html'));
    await page.fill('#query', '17236');
    assert.match(await page.locator('#info').innerText(), /永春東七路/);
    await page.locator('.segment button').first().click();
    await page.locator('.segment button').last().click();
    await page.getByLabel('放大', { exact: true }).click();
    await shot('scale');
    await page.goto(from('final/drive-view.html'));
    await page.waitForFunction(() => document.querySelectorAll('nav button').length === 3);
    await shot('wenxin');
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      await page.locator('nav button').nth(i).click();
      assert.equal(await page.locator('#pos').getAttribute('max'), String(r.windows.length - 1));
      await page.locator('#next').click();
      assert.equal(await page.locator('#pos').inputValue(), '1');
      await page.locator('#pos').press('End');
      assert(await page.locator('#next').isDisabled());
      assert((await page.locator('#readout').innerText()).includes(Math.round(r.progress) + ' m'));
      await page.locator('#plot').click({ position: { x: 125, y: 50 } });
      assert(!(await page.locator('#next').isDisabled()));
    }
    await shot('drive');
    const map = page.locator('#map');
    const { width: w, height: h } = await map.boundingBox();
    const scale = Math.min((w - 44) / 5050, (h - 65) / 4260);
    const pick = runs[0].windows[5];
    await map.click({ position: { x: w / 2 + (pick.x - 1920) * scale, y: h / 2 + (pick.z + 1860) * scale } });
    assert.equal(await page.locator('#pos').inputValue(), '5');
    assert.equal(await page.locator('nav button').first().getAttribute('aria-pressed'), 'true');
    assert.deepEqual(errors, []);
    report.checks.push({
      width,
      pairs: images.length,
      images: images.length * 2,
      routes: runs.map((r) => r.id),
      errors,
      passed: [
        'image decode and dimensions',
        'horizontal fit',
        'keyboard and slider',
        'stage and thumbnail selection',
        'night deep link',
        'scale query 17236',
        'scale zoom',
        'timeline and route selection',
        'map position',
      ],
    });
    console.log(width, images.length, 'pairs, 3 routes, scale query and controls OK');
    await page.close();
  }
  writeFileSync(join(out, 'review.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
}
