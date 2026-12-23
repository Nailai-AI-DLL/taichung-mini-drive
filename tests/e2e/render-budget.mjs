// npm run build && node tests/e2e/render-budget.mjs <輸出目錄> [建置目錄] [--land] [--median] [--areas]
// 3 次新頁面開場與 8 個基本機位。分開記錄畫面間隔及 WebGL 送繪區間，未取得有效 GPU 計時時回傳 null。
import assert from 'node:assert/strict';
import { preview } from 'vite';
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const out = process.argv[2] || 'tests/e2e/out/budget',
  dist = process.argv[3] || 'dist';
fs.mkdirSync(out, { recursive: true });
const server = await preview({
  build: { outDir: dist },
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
  logLevel: 'error',
});
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const errors = [];
const { minX, minZ, cols, rows, step, heights, quant } = JSON.parse(
  fs.readFileSync(dist + '/map/range-a/elevation.json'),
);
const ground = (x, z) => {
  const u = (x - minX) / step,
    v = (z - minZ) / step,
    i = Math.floor(u),
    j = Math.floor(v);
  const y = (r) => (heights[r * cols + i] * (1 + i - u) + heights[r * cols + i + 1] * (u - i)) / quant;
  return y(j) * (1 + j - v) + y(j + 1) * (v - j);
};
// 10E 額外納入大面積地表、沿路近景和騎樓夜景。原有八站順序不變。
const additions = process.argv.includes('--land') ? [
  ['rice', -2838, -2145, 61, 3, 105, 0],
  ['rice-drive', -2888, -2240, 3, 83, 68, 1.3],
  ['taiyuan-lot', 6285, 353, 93, 0, 120, 0],
  ['minquan-night', 1060.7, 1591.7, 2.05, -73, 9.5, 1.5, true],
] : [];
// 0064 的特色區：一中街攤位、旱溪夜市、草悟道、一般街區透天。
if (process.argv.includes('--areas')) additions.push(
  ['campus', 2361.7, 1958.7, 2.5, 291, 26, 3.6], ['campus-night', 2361.7, 1958.7, 2.5, 291, 26, 3.6, true],
  ['hanxi', 4118, 3584.5, 5, 90, 40, 3], ['hanxi-night', 4118, 3584.5, 5, 90, 40, 3, true],
  ['grove-night', 669, 1830, 2.5, 180, 26, 3.6, true], ['homes', 4893.7, 1317, 2.5, 336, 26, 3.6],
);
if (process.argv.includes('--median')) {
  additions.push(...JSON.parse(fs.readFileSync('docs/qa/taichung-10-2026-12-13/final/median/views.json', 'utf8')));
}
const views = [
  ['seventh', -1820, 123, 57, 114, 260, 28],
  ['city', -1970, -560, 100, 159, 545, 7],
  ['city-night', -1970, -560, 100, 159, 545, 7, true],
  ['arcade', -752.2, -84.7, 1.9, 313, 10, 1.8],
  ['central', 1936, 2664, 2.5, 227, 28, 3.4],
  ['market', -1506, -1290, 2.6, 177, 26, 3.3, true],
  ['taiyuan', 3754, 129, 3.6, 75, 26, 1.9],
  ['seventh-back', -1820, 123, 57, 114, 260, 28],
  ...additions,
].map(([name, x, z, h, heading, d, aim, night = false]) => {
  const a = (heading * Math.PI) / 180,
    lx = x + Math.sin(a) * d,
    lz = z - Math.cos(a) * d;
  return { name, night, view: { x, y: ground(x, z) + h, z, lx, lz, ly: ground(lx, lz) + aim } };
});
const taiyuan = process.argv.includes('--taiyuan');
const profile = taiyuan || process.argv.includes('--profile');
const focus = process.argv.includes('--focus');
const quality = process.argv.find(a => a.startsWith('--quality='))?.split('=')[1];
if (quality) assert(['low','balanced','high'].includes(quality));
const cases = focus ? views.filter(v => ['city','taiyuan'].includes(v.name)) : profile ? views.filter(v => taiyuan ? v.name === 'taiyuan' : v.name.startsWith('city')).flatMap(v =>
  ['full', 'solid', 'road', ...(taiyuan ? ['land','smaa','bloom'] : []), ...(v.night ? ['bloom'] : ['shadow']), 'repeat'].map(layer =>
    ({ ...v, layer, name: v.name + '-' + layer }))) : views;
const report = { chrome: browser.version(), errors, dpr: 1, boot: [], views: [] };
const save = () => fs.writeFileSync(out + '/budget.json', JSON.stringify(report, null, 2) + '\n');
try {
  let page;
  for (let run = 0; run < (focus ? 1 : 3); run++) {
    page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(90000);
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      const times = (window.__boot = {});
      function tick() {
        const g = window.__game;
        if (g) {
          times.menu ??= performance.now();
          const s = g.state();
          if (s.frames > 0) times.first ??= performance.now();
          if (s.carModelLoaded) times.car ??= performance.now();
          if (s.frames > 20 && times.car) return;
        }
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    await page.goto(url + '?traffic=off' + (profile ? '&profileGpu' : ''));
    await page.waitForFunction(() => window.__boot.car && window.__boot.first);
    const data = await page.evaluate(() => {
      const times = window.__boot,
        resources = performance.getEntriesByType('resource');
      const tiles = resources.filter((r) => r.name.includes('/tiles/') && r.responseEnd <= times.menu);
      const gl = document.querySelector('#game').getContext('webgl2'),
        ext = gl.getExtension('WEBGL_debug_renderer_info');
      return {
        ...times,
        renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),
        chunks: window.__game.state().chunksLoaded,
        tiles: tiles.length,
        bytes: tiles.reduce((n, t) => n + t.decodedBodySize, 0),
        startup: performance
          .getEntriesByType('mark')
          .filter((m) => m.name.startsWith('drive:'))
          .map((m) => [m.name, m.startTime]),
      };
    });
    report.boot.push(data);
    save();
    console.log('boot', run, data.menu, data.first, data.tiles, data.bytes);
    if (!focus && run < 2) await page.close();
  }
  await page.click('button[data-play=free]');
  await page.waitForFunction(() => window.__game?.state().carModelLoaded);
  await page.keyboard.press('Escape');
  if (quality) {
    await page.evaluate(q => window.__game.setQuality(q), quality);
    report.quality = quality;
  }
  for (const scene of cases) {
    const record = await page.evaluate(async ({ name, night, view, layer }) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r)),
        g = window.__game;
      g.setNight(night);
      g.inspect(view);
      for (let i = 0; i < 95; i++) await frame();
      if (layer) {
        g.profileGpu(layer);
        g.setFx({ bloom: layer !== 'bloom', smaa: layer !== 'smaa' });
        for (let i = 0; i < 24; i++) await frame();
      }
      const gl = document.querySelector('#game').getContext('webgl2'),
        ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');

      const clear = gl.clear,
        values = [],
        intervals = [],
        queries = [];
      let t = await frame();
      let q = null,
        disjoint = false;
      try {
        gl.clear = function (...args) {
          if (ext && !q) {
            q = gl.createQuery();
            gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
          }
          return clear.apply(this, args);
        };
        const consume = () => {
          if (gl.getParameter(ext.GPU_DISJOINT_EXT)) disjoint = true;
          while (queries.length && gl.getQueryParameter(queries[0], gl.QUERY_RESULT_AVAILABLE)) {
            const prev = queries.shift();
            values.push(gl.getQueryParameter(prev, gl.QUERY_RESULT) / 1e6);
            gl.deleteQuery(prev);
          }
        };
        for (let i = 0; i < 48; i++) {
          const now = await frame();
          intervals.push(now - t);
          t = now;
          if (!q) continue;
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          queries.push(q);
          q = null;
          consume();
        }
        gl.clear = clear;
        for (let i = 0; i < 24 && queries.length; i++) {
          await frame();
          consume();
        }
      } finally {
        gl.clear = clear;
        if (q) {
          gl.endQuery(ext.TIME_ELAPSED_EXT);
          gl.deleteQuery(q);
        }
        for (const x of queries) gl.deleteQuery(x);
      }
      const quant = (a) =>
        [0.05, 0.5, 0.95].map((q) => +([...a].sort((x, y) => x - y)[Math.floor(q * a.length)] || 0).toFixed(3));
      const s = g.state();
      return {
        name,
        night,
        calls: s.drawCalls,
        tri: s.triangles,
        geometries: s.geometries,
        textures: s.textures,
        chunks: s.chunksLoaded,
        tiles: s.tilesLoaded,
        frame: quant(intervals),
        gpu: !disjoint && values.length === 48 ? quant(values) : null,
        disjoint,
        samples: values.length,
      };
    }, scene);
    console.log(record.name, record.calls, record.tri, record.frame, record.gpu);
    assert(record.calls > 0 && record.tri > 0);
    report.views.push(record);
    save();
  }
  assert.deepEqual(errors, []);
} finally {
  save();
  await browser.close();
  await server.close();
}
