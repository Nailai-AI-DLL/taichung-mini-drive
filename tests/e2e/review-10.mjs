// node tests/e2e/review-10.mjs [截圖目錄] [本機 QA 根目錄]
// 直接打開 Git 內的檔案，在離線的 Chrome 逐對驗證五個階段的照片、來源連結和待查位置。
import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
const [out = 'tests/e2e/out/qa-10', dir = 'docs/qa/taichung-10-2026-12-13'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const from = (file) => pathToFileURL(join(dir, file)).href;
const read = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
const groups = ['sections', 'access', 'ramps', 'land', 'final/median'];
const images = groups.flatMap((group) =>
  read(group + '/after/capture.json').results.map(({ name: id, night }) => ({ id, group, night })),
);
assert.equal(new Set(images.map((r) => r.id)).size, 79);
const cases = read('remaining-summary.json');
const initial = read('final/drive.json').runs;
const runs = read('final/drive-repeat.json').runs;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const report = { chrome: browser.version(), offline: true, checks: [] };
try {
  for (const width of [1440, 390]) {
    const mobile = width < 500;
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 900 },
      isMobile: mobile,
      hasTouch: mobile,
      offline: true,
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.setDefaultTimeout(5500);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('requestfailed', (r) => errors.push(r.url()));
    const fit = async (name) => {
      const dims = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert(dims[0] <= dims[1], name + ' ' + dims.join(' > '));
    };
    const shot = async (name) => {
      await fit(name);
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await page.screenshot({ path: join(out, name + '-' + width + '.jpg'), quality: 90, fullPage: true });
    };
    const el = (id) => page.locator('#' + id);
    const press = (k) => page.keyboard.press(k);
    const click = (target) => (mobile ? target.tap() : target.click());
    const open = async (file, hash = '') => {
      await page.goto(from(file) + hash);
      assert.deepEqual(errors, []);
    };
    const hash = () => new URL(page.url()).hash.slice(1);
    const ready = async (id) =>
      page.waitForFunction(
        (id) =>
          document.getElementById('now').src.endsWith('/' + id + '.jpg') &&
          !document.getElementById('view').classList.contains('loading'),
        id,
      );
    await open('compare.html');
    for (const [i, { group, id, night }] of images.entries()) {
      await ready(id);
      assert.equal(hash(), id);
      const { pair, link, day, order } = await page.evaluate(() => ({
        pair: ['old', 'now'].map((key, i) => {
          const img = document.getElementById(key);
          return [img.src, img.naturalWidth, img.naturalHeight, document.getElementById(i ? 'later' : 'prior').href];
        }),
        link: document.getElementById('evidence').href,
        day: document.getElementById('time').textContent,
        order: document.getElementById('counter').textContent,
      }));
      for (const [j, [url, w, h, href]] of pair.entries()) {
        assert.equal(url, from(group + (j ? '/after/' : '/before/') + id + '.jpg'));
        assert.equal(href, url);
        assert(w >= 1000 && h >= 560);
      }
      assert.deepEqual(pair[0].slice(1, 3), pair[1].slice(1, 3));
      assert.equal(day, night ? '夜間' : '日間');
      assert.equal(order, String(i + 1).padStart(2, '0') + ' / ' + images.length);
      assert(existsSync(fileURLToPath(link)));
      if (group === 'sections') assert.equal(new URL(link).searchParams.get('id'), id.split('-')[0]);
      await fit(id);
      if (id.startsWith('median-')) {
        const divider = await page.locator('.divider svg').boundingBox();
        const view = await el('view').boundingBox();
        assert(divider.y > view.y + view.height * 0.66);
      }
      if (
        ['1376-over', '8037106496-night', 'chongde', 'minquan-night', 'rice', 'median-close', 'median-night'].includes(
          id,
        )
      )
        await shot(id);
      await press('d');
    }
    await ready(images[0].id);
    await press('a');
    await ready(images.at(-1).id);
    await click(page.locator('[data-at="0"]'));
    assert.equal(await el('split').inputValue(), '0');
    await press('ArrowRight');
    assert.equal(await el('split').inputValue(), '2');
    await press('0');
    assert.equal(await el('split').inputValue(), '50');
    await el('split').click({ position: { x: Math.round((await el('split').boundingBox()).width * 0.25), y: 18 } });
    assert(Math.abs(+(await el('split').inputValue()) - 25) < 3);
    await click(el('expand'));
    assert.equal(await el('expand').getAttribute('aria-pressed'), 'true');
    await press('Escape');
    assert.equal(await el('expand').getAttribute('aria-pressed'), 'false');
    await press('0');
    await click(page.locator('#stage button').nth(1));
    await ready(images[28].id);
    await click(page.locator('#list button').last());
    await ready(images[37].id);
    await el('period').selectOption('night');
    assert.equal(await page.locator('#list button').count(), 5);
    await el('search').fill('民權');
    await ready('minquan-night');
    assert.equal(await page.locator('#list button').count(), 1);
    await el('search').fill('查無機位');
    assert(await el('next').isDisabled());
    await click(el('reset'));
    assert.equal(await page.locator('#list button').count(), 22);
    await open('compare.html', '#minquan-night');
    await ready('minquan-night');
    assert.equal(await el('time').innerText(), '夜間');
    await el('search').fill('1376');
    await ready('1376-over');
    const url = await el('evidence').getAttribute('href');
    await click(el('reset'));
    const pos = await page.evaluate(() => {
      const p = locations.find((p) => p.s.id.startsWith('6812-'));
      return { x: p.x, y: p.y };
    });
    await el('map').click({ position: pos });
    assert.match(hash(), /^6812-/);
    await page.goto(new URL(url, from('compare.html')).href);
    assert.match(await el('info').innerText(), /柳川東路三段/);
    assert.match(await el('place').innerText(), /#1376$/);
    await shot('section');
    await open('sections/scale-view.html', '?id=9999999');
    assert.equal(await el('query').inputValue(), '');
    await open('remaining.html');
    const buttons = page.locator('#tabs button');
    const count = () => page.locator('#list button').count();
    const fullMap = async () => {
      const result = await page.evaluate(async () => {
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        const xs = points.map((p) => p.x);
        const ys = points.map((p) => p.y);
        return {
          scale,
          visible: points.length,
          spanX: (Math.max(...xs) - Math.min(...xs)) / W,
          spanY: (Math.max(...ys) - Math.min(...ys)) / H,
          label: document.getElementById('barText').textContent,
        };
      });
      assert.equal(result.visible, 531);
      assert(result.scale > 0 && result.spanX > 0.55 && result.spanY > 0.45, JSON.stringify(result));
      assert.match(result.label, /^[1-9]\d*(?:\.\d+)? k?m$/);
    };
    await fullMap();
    for (const [i, { n, groups }] of cases.counts.entries()) {
      await click(buttons.nth(i));
      assert.equal(await count(), n);
      assert.equal(await buttons.nth(i).getAttribute('aria-pressed'), 'true');
      assert(existsSync(fileURLToPath(await el('csv').evaluate((a) => a.href))));
      for (const [label, total] of Object.entries(groups)) {
        await el('filter').selectOption(label);
        assert.equal(await count(), total, label);
      }
      await click(el('reset'));
      await fit('remaining ' + i);
    }
    await click(buttons.first());
    await shot('pending');
    await fullMap();
    // 重現桌面全頁截圖和面板收折過程中的暫時尺寸，確認還原後比例尺和分布正常。
    await el('plot').evaluate(async (plot) => {
      plot.style.width = '26px';
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      plot.style.width = '';
    });
    await fullMap();
    await el('filter').selectOption('matched');
    assert.equal(await count(), 153);
    await el('paired').check();
    assert.equal(await count(), 4);
    const joint = await page
      .locator('#list button')
      .evaluateAll((items) => items.map((item) => Number(item.dataset.id.slice(2))).sort((a, b) => a - b));
    assert.deepEqual(joint, [3061, 8128, 12068, 130045]);
    await click(page.locator('#list [data-id="w-8128"]'));
    assert.match(await el('station').innerText(), /市府 4\.50 m.*遊戲 8\.25 m/);
    assert.match(await el('facts').innerText(), /8\.00 m/);
    assert.deepEqual(await page.evaluate(() => buildings(current)), ['8032463936', '8032452544']);
    await shot('joint');
    await click(page.locator('#list [data-id="w-12068"]'));
    await shot('jingmao');
    await click(el('reset'));
    await el('paired').check();
    assert.equal(await count(), 29);
    const original = hash();
    await click(page.locator('#links button').first());
    assert.match(hash(), /^s-/);
    await click(page.locator('#links button').first());
    assert.equal(hash(), original);
    await click(buttons.nth(1));
    await el('paired').check();
    assert.equal(await count(), 30);
    await open('remaining.html', '#w-100158');
    await page.waitForFunction(() => document.querySelector('#ref').innerText === '#100158');
    assert.match(await el('facts').innerText(), /向量絕對差/);
    const link = await el('links')
      .locator('a')
      .first()
      .evaluate((a) => a.href);
    await page.goto(link);
    assert.match(await el('place').innerText(), /#100158$/);
    await open('remaining.html', '#b-478915379-1');
    await click(page.locator('#links button').first());
    assert.equal(await count(), 1);
    assert.equal(hash(), 'b-478915379-1');
    await open('remaining.html', '#b-8029184320-1');
    await page.waitForFunction(() => document.getElementById('ref').textContent.includes('8029184320'));
    await click(page.locator('#links button').first());
    assert.equal(await el('search').inputValue(), '首筆遮擋 8035322944');
    assert.equal(await count(), 11);
    await click(el('locate'));
    await shot('doors');
    const pick = hash();
    await el('city').press('ArrowRight');
    assert.notEqual(hash(), pick);
    await el('city').press('ArrowLeft');
    assert.equal(hash(), pick);
    const bar = async () => el('barText').innerText();
    const zoomed = await bar();
    await click(el('fit'));
    await page.waitForFunction((t) => document.getElementById('barText').textContent !== t, zoomed);
    await click(el('locate'));
    await page.waitForFunction((t) => document.getElementById('barText').textContent === t, zoomed);
    await el('search').fill('無此路段');
    assert((await el('blank').isVisible()) && (await el('locate').isDisabled()));
    await open('remaining.html', '#r-205603148');
    await page.waitForFunction(() => document.getElementById('action').textContent.includes('2.28'));
    await shot('ramp');
    await open('final/drive-view.html');
    assert.match(await page.title(), /10E/);
    assert.equal(await page.locator('nav button').count(), 3);
    assert.equal(await el('repeat').getAttribute('aria-pressed'), 'true');
    for (const [i, r] of runs.entries()) {
      await click(page.locator('nav button').nth(i));
      assert.equal(await el('pos').getAttribute('max'), String(r.windows.length - 1));
      await click(el('next'));
      assert.equal(await el('pos').inputValue(), '1');
      await el('pos').press('End');
      assert(await el('next').isDisabled());
      assert((await el('readout').innerText()).includes(Math.round(r.progress) + ' m'));
      await click(el('peak'));
      assert.equal(await el('pos').inputValue(), String(r.windows.findIndex((w) => w.max === r.timing.max)));
      assert((await el('readout').innerText()).includes(r.timing.max.toFixed(1) + ' ms'));
      if (r.timing.max > 25) {
        const peakFrame = r.slowFrames.find((f) => f.ms === r.timing.max);
        assert((await el('readout').innerText()).includes(peakFrame.t.toFixed(2) + ' 秒'));
      }
      assert.equal(await page.locator('#events button').count(), r.slowFrames.length);
      if (i === 0) await shot('repeat');
      for (const [j, event] of r.slowFrames.entries()) {
        const button = page.locator('#events button').nth(j);
        await click(button);
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
        assert.equal(await el('dot').innerText(), '單幀位置');
        assert(await el('cells').isVisible());
        assert((await el('readout').innerText()).includes(event.t.toFixed(2) + ' 秒'));
        assert.equal(await el('pos').inputValue(), String(r.windows.findIndex((w) => w.t >= event.t)));
        if (j === 0) await shot('join');
      }
      await click(el('peak'));
      await click(el('first'));
      const prior = initial[i];
      assert.equal(await el('dot').innerText(), '區間終點');
      assert.equal(await page.locator('#events button').count(), 0);
      assert(!(await el('cells').isVisible()));
      assert.equal(await el('first').getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('nav button').nth(i).getAttribute('aria-pressed'), 'true');
      const ref = r.windows.find((w) => w.max === r.timing.max).metres;
      const nearest = prior.windows.reduce((a, w) => Math.min(a, Math.abs(w.metres - ref)), Infinity);
      assert.equal(Math.abs(prior.windows[Number(await el('pos').inputValue())].metres - ref), nearest);
      assert((await el('first').innerText()).includes(prior.timing.max.toFixed(1) + ' ms'));
      assert((await el('repeat').innerText()).includes(r.timing.max.toFixed(1) + ' ms'));
      await click(el('peak'));
      assert.equal(await el('pos').inputValue(), String(prior.windows.findIndex((w) => w.max === prior.timing.max)));
      assert((await el('readout').innerText()).includes(prior.timing.max.toFixed(1) + ' ms'));
      if (i === 0) await shot('peak');
      await click(el('repeat'));
      await el('plot').click({ position: { x: 120, y: 50 } });
      assert(!(await el('next').isDisabled()));
    }
    const { width: w, height: h } = await el('map').boundingBox();
    const scale = Math.min((w - 44) / 5050, (h - 65) / 4260);
    const pickWindow = runs[0].windows[5];
    await el('map').click({
      position: { x: w / 2 + (pickWindow.x - 1920) * scale, y: h / 2 + (pickWindow.z + 1860) * scale },
    });
    assert.equal(await el('pos').inputValue(), '5');
    assert.equal(await page.locator('nav button').first().getAttribute('aria-pressed'), 'true');
    await shot('drive');
    await open('final/drive-view.html', '?run=10D');
    assert.equal(await el('first').getAttribute('aria-pressed'), 'true');
    await click(el('peak'));
    assert((await el('readout').innerText()).includes(initial[0].timing.max.toFixed(1) + ' ms'));
    const sizes = mobile ? [320, 360, 430] : [768, 930, 1024, 1280, 1920];
    for (const size of sizes) {
      await page.setViewportSize({ width: size, height: mobile ? 710 : 800 });
      for (const path of ['compare.html', 'remaining.html', 'sections/scale-view.html', 'final/drive-view.html']) {
        await open(path);
        await fit(size + ' ' + path);
      }
    }
    assert.deepEqual(errors, []);
    report.checks.push({
      width,
      mobile,
      additionalWidths: sizes,
      images: images.length * 2,
      night: images.filter((r) => r.night).length,
      categories: cases.counts.map((c) => c.n),
      paired: [29, 30],
      joint,
      fullMapAfterResize: true,
      middleStation: 8128,
      shared: 11,
      stations: [1376, 100158],
      routes: runs.map((r) => r.id),
      peaks: [initial, runs].map((list) => list.map((r) => r.timing.max)),
      errors,
    });
    console.log(width, 'offline review passed');
    await page.close();
  }
  writeFileSync(join(out, 'review.json'), JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
}
