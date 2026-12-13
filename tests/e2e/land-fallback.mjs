// 依照 Pages workflow 設定 VITE_BASE、VITE_MAP_REVISION 後建置。需要支援 WEBGL_multi_draw 的測試機。
// node tests/e2e/land-fallback.mjs [輸出目錄] [建置目錄]
// 同一瀏覽器在三個畫質級別分別走多重繪圖和逐格繪圖。比較遊戲畫布的像素與資源路徑。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
const [out = 'tests/e2e/out/land-fallback', outDir = 'dist'] = process.argv.slice(2);
const base = '/taichung-mini-drive/';
const version = readFileSync('map-data.lock', 'utf8').match(/^id=(.*)$/m)[1];
const sha = (data) => createHash('sha256').update(data).digest('hex');
const build = sha(readFileSync(join(outDir, 'index.html')));
const views = JSON.parse(readFileSync('docs/qa/taichung-10-2026-12-13/land/after/capture.json')).results;
const names = ['rice', 'taiyuan-lot', 'minquan-night'];
const report = { version, base, build, viewport: { width: 1280, height: 720 }, errors: [], runs: [], comparisons: [] };
mkdirSync(out, { recursive: true });
const server = await preview({
  base,
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
  logLevel: 'error',
});
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  report.chrome = browser.version();
  const url = server.resolvedUrls.local[0];
  assert.equal(new URL(url).pathname, base);
  for (const fallback of [false, true]) {
    const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1 });
    const run = { fallback, samples: [] };
    report.runs.push(run);
    const files = new Set();
    page.on('pageerror', (e) => report.errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') report.errors.push(m.text());
    });
    page.on('requestfailed', (r) => report.errors.push(r.url()));
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (!['https:', 'http:'].includes(u.protocol)) return;
      if (!u.href.startsWith(url) || r.status() >= 400) report.errors.push([u.pathname, r.status()]);
      if (u.pathname.startsWith(base + 'map/range-a/')) {
        if (u.searchParams.get('rev') !== version) report.errors.push('錯誤圖資版本 ' + u.pathname);
        files.add(u.pathname.slice(base.length));
      }
    });
    if (fallback)
      await page.addInitScript(() => {
        const proto = WebGL2RenderingContext.prototype,
          ext = proto.getExtension,
          all = proto.getSupportedExtensions;
        proto.getExtension = function (name) {
          return name.toLowerCase() === 'webgl_multi_draw' ? null : ext.call(this, name);
        };
        proto.getSupportedExtensions = function () {
          return all.call(this)?.filter((n) => n !== 'WEBGL_multi_draw') ?? null;
        };
      });
    await page.goto(url + '?traffic=off');
    await page.click('button[data-play=free]');
    await page.waitForFunction(() => window.__game?.state().carModelLoaded);
    await page.keyboard.press('Escape');
    await page.addStyleTag({ content: 'body > :not(#game){visibility:hidden!important}' });
    assert.equal(
      await page.evaluate(
        () => !!document.querySelector('#game').getContext('webgl2').getExtension('WEBGL_multi_draw'),
      ),
      !fallback,
    );
    for (const name of names) {
      const { view, night } = views.find((v) => v.name === name);
      for (const quality of ['balanced', 'low', 'high']) {
        const start = await page.evaluate(
          ({ view, night, quality }) => {
            const g = window.__game;
            g.setQuality(quality);
            g.setNight(night);
            g.inspect(view);
            return g.state().frames;
          },
          { view, night, quality },
        );
        await page.waitForFunction(
          (t) => window.__game.state().frames > t,
          start + (quality === 'balanced' ? 110 : 24),
        );
        const s = await page.evaluate(() => {
          const gl = document.querySelector('#game').getContext('webgl2');
          if (gl.isContextLost() || gl.getError()) throw Error('WebGL 狀態錯誤');
          return window.__game.state();
        });
        assert.equal(s.quality, quality);
        assert.equal(s.shadowSize, quality === 'low' ? 1024 : 2048);
        assert.equal(s.shadowAutoUpdate, !night);
        assert.equal(s.bloom, quality !== 'low');
        assert.equal(s.gtao, quality === 'high');
        assert(s.cameraPos.every((v, i) => Math.abs(v - [view.x, view.y, view.z][i]) < 0.01));
        assert(s.tilesLoaded > 0 && s.chunksLoaded > 0 && s.triangles > 0 && s.drawCalls > 0);
        const id = name + '-' + quality;
        const file = join(out, id + '.png');
        const image = await page.screenshot({ path: fallback ? join(out, id + '-fallback.png') : file });
        const m = {
          id,
          night,
          quality,
          calls: s.drawCalls,
          triangles: s.triangles,
          tiles: s.tilesLoaded,
          chunks: s.chunksLoaded,
          png: sha(image),
        };
        run.samples.push(m);
        if (fallback) {
          const standard = report.runs[0].samples[run.samples.length - 1];
          for (const k of ['id', 'quality', 'night', 'tiles', 'chunks', 'triangles'])
            assert.equal(m[k], standard[k], id + ' ' + k);
          assert(m.calls >= standard.calls);
          const diff = await page.evaluate(
            async (data) => {
              const [a, b] = await Promise.all(
                data.map(async (png) => {
                  const img = new Image();
                  img.src = 'data:image/png;base64,' + png;
                  await img.decode();
                  const c = document.createElement('canvas');
                  c.width = img.width;
                  c.height = img.height;
                  const ctx = c.getContext('2d');
                  ctx.drawImage(img, 0, 0);
                  return ctx.getImageData(0, 0, img.width, img.height).data;
                }),
              );
              if (a.length !== b.length) throw Error('兩版尺寸不同');
              let changed = 0,
                total = 0,
                lo = 255,
                hi = 0;
              for (let i = 0; i < a.length; i += 4) {
                const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
                if (d > 12) changed++;
                total += d;
                lo = Math.min(lo, b[i]);
                hi = Math.max(hi, b[i]);
              }
              return {
                pixels: a.length / 4,
                over12: changed,
                meanMaxChannel: +((4 * total) / a.length).toFixed(5),
                redRange: hi - lo,
              };
            },
            [readFileSync(file).toString('base64'), image.toString('base64')],
          );
          report.comparisons.push({ id, extraCalls: m.calls - standard.calls, ...diff });
          console.log(id, standard.calls, m.calls, diff.over12, diff.meanMaxChannel);
          assert(
            diff.redRange > 50 && diff.over12 < diff.pixels * 0.01 && diff.meanMaxChannel < 1,
            id + ' 畫面有明顯差異',
          );
        }
      }
    }
    assert(files.has('map/range-a/index.json') && files.has('map/range-a/elevation.json'));
    run.mapFiles = files.size;
    run.tileFiles = [...files].filter((p) => p.startsWith('map/range-a/tiles/')).length;
    assert(run.tileFiles > 6);
    await page.close();
  }
  assert.equal(report.comparisons.length, names.length * 3);
  assert(report.comparisons.some((c) => c.extraCalls > 0));
  assert.deepEqual(report.errors, []);
} finally {
  writeFileSync(join(out, 'fallback.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await server.close();
}
