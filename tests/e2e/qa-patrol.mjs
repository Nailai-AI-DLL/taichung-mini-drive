// Taichung MINI Drive — 全地圖自動化 QA 巡檢腳本（Playwright + 真實 Chrome）
// 僅唯讀巡檢、絕不修改遊戲核心碼；產出截圖與遙測報告至 tests/e2e/out/qa-patrol/。
// 用法：
//   node tests/e2e/qa-patrol.mjs                  完整巡檢全圖
//   node tests/e2e/qa-patrol.mjs --only t74,n1      只跑指定區段（ui, t74, n1, arterials, landmarks, skyline, followup）
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT_DIR = join(ROOT, 'tests/e2e/out/qa-patrol');
const argVal = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : null;
};
const ONLY = argVal('only');
const shouldRun = (sec) => !ONLY || ONLY.split(',').includes(sec);

mkdirSync(OUT_DIR, { recursive: true });
for (const sub of ['01-ui', '02-t74', '03-n1', '04-arterials', '05-landmarks', '06-skyline', '07-followup']) {
  mkdirSync(join(OUT_DIR, sub), { recursive: true });
}

// 讀取本機 world.json 與 elevation.json 供精準對齊道路中心線、行向與預期相對高程
const worldData = JSON.parse(readFileSync(join(ROOT, 'public/map/range-a/world.json'), 'utf8'));
let elevData = null;
try {
  elevData = JSON.parse(readFileSync(join(ROOT, 'public/map/range-a/elevation.json'), 'utf8'));
} catch {
  // 忽略
}

function sampleTerrainY(x, z) {
  if (!elevData) return 0;
  const { minX, minZ, step, cols, rows, quant = 1, heights } = elevData;
  const u = Math.max(0, Math.min(cols - 1 - 1e-6, (x - minX) / step));
  const v = Math.max(0, Math.min(rows - 1 - 1e-6, (z - minZ) / step));
  const c0 = Math.floor(u), r0 = Math.floor(v);
  const tx = u - c0, tz = v - r0;
  const h00 = heights[r0 * cols + c0] / quant;
  const h10 = heights[r0 * cols + (c0 + 1)] / quant;
  const h01 = heights[(r0 + 1) * cols + c0] / quant;
  const h11 = heights[(r0 + 1) * cols + (c0 + 1)] / quant;
  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * tz;
}

/**
 * 從 world.json 尋找距離 (tx, tz) 最近且符合指定 highway / 方向（可選）的精準車道中線點與順向方位角。
 * 避免人工填寫座標偏離中心線或逆向（造成門架牌面背面朝前或 teleport 誤吸至平面車道）。
 */
function snapRoadInWorld(highwayList, tx, tz, preferHeadingDeg = null, minElevY = -1, maxElevY = 999) {
  let best = null;
  const radPrefer = preferHeadingDeg !== null ? (preferHeadingDeg * Math.PI) / 180 : null;
  const pfx = radPrefer !== null ? Math.sin(radPrefer) : 0;
  const pfz = radPrefer !== null ? -Math.cos(radPrefer) : 0;

  for (const r of worldData.roads) {
    if (!highwayList.includes(r.highway)) continue;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i] / 10, az = r.pts[i + 1] / 10;
      const bx = r.pts[i + 2] / 10, bz = r.pts[i + 3] / 10;
      const dx = bx - ax, dz = bz - az;
      const len2 = dx * dx + dz * dz;
      if (len2 < 0.25) continue;
      const len = Math.sqrt(len2);
      const t = Math.max(0, Math.min(1, ((tx - ax) * dx + (tz - az) * dz) / len2));
      const x = ax + dx * t, z = az + dz * t;
      const y0 = r.elev ? r.elev[i / 2] / 10 : 0;
      const y1 = r.elev ? r.elev[i / 2 + 1] / 10 : 0;
      const y = y0 + (y1 - y0) * t;
      if (y < minElevY || y > maxElevY) continue;

      let ux = dx / len, uz = dz / len;
      if (radPrefer !== null) {
        const dot = ux * pfx + uz * pfz;
        if (r.oneway && dot < 0.2) continue;
        if (!r.oneway && dot < 0) {
          ux = -ux;
          uz = -uz;
        }
      }
      const d = Math.hypot(x - tx, z - tz);
      if (!best || d < best.d) {
        const hdg = ((Math.atan2(ux, -uz) * 180) / Math.PI + 360) % 360;
        best = { d, x, z, y, hdg, osmId: r.osmId, name: r.name, highway: r.highway };
      }
    }
  }
  return best;
}

const server = await createServer({
  root: ROOT,
  server: { port: 5179, strictPort: true, hmr: false, watch: null },
  logLevel: 'error',
});
await server.listen();
const BASE_URL = 'http://localhost:5179/';

const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: ['--window-size=1600,1060'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });

const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
const pageEvents = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(`${m.text()} @ ${m.location()?.url ?? ''}`);
});
page.on('pageerror', (e) => pageErrors.push(String(e)));
page.on('crash', () => pageEvents.push('PAGE_CRASH'));
page.on('close', () => pageEvents.push('PAGE_CLOSE'));
page.on('framenavigated', (f) => {
  if (f === page.mainFrame()) pageEvents.push(`NAV:${f.url()}`);
});
page.on('response', (res) => {
  if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
});
page.on('requestfailed', (req) => {
  failedRequests.push(`FAILED ${req.url()} (${req.failure()?.errorText ?? ''})`);
});

const sleep = (ms) => page.waitForTimeout(ms);

async function ensureGameReady() {
  const ok = await page.evaluate(() => !!window.__game).catch(() => false);
  if (!ok) {
    console.warn('! window.__game 遺失，重新載入頁面並進入自由探索…');
    await page.goto(BASE_URL);
    await page.waitForFunction(() => window.__game, null, { timeout: 30000 });
    await page.evaluate(() => window.__game.start('free'));
    await sleep(600);
  }
}

async function waitAreaReady(x, z, headingDeg, expectRelY = null) {
  await ensureGameReady();
  const terrY = sampleTerrainY(x, z);
  const explicitY = expectRelY !== null && expectRelY > 0.5 ? terrY + expectRelY : undefined;

  await page.evaluate(
    ([px, pz, hd, sy]) => {
      window.__game.inspect(null);
      window.__game.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
      window.__game.teleport(px, pz, hd, sy ?? undefined);
    },
    [x, z, headingDeg, explicitY ?? null],
  );
  // 等待 1 km 分區 Tile 與 250 m 分塊串流穩定
  await sleep(950);
  let lastChunks = -1;
  for (let i = 0; i < 8; i++) {
    const s = await page.evaluate(() => window.__game.state());
    if (i >= 2 && s.chunksLoaded === lastChunks) break;
    lastChunks = s.chunksLoaded;
    await sleep(200);
  }
  const beforeSnap = await page.evaluate(() => window.__game.state());
  // 再瞬移一次貼合已串流完成的路網並穩定 400 ms，檢查物理是否會穿模或掉落
  await page.evaluate(
    ([px, pz, hd, sy]) => {
      window.__game.teleport(px, pz, hd, sy ?? undefined);
      window.__game.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true });
    },
    [x, z, headingDeg, explicitY ?? null],
  );
  await sleep(380);
  const afterSnap = await page.evaluate(() => window.__game.state());
  const firstRelY = beforeSnap.y - sampleTerrainY(beforeSnap.x, beforeSnap.z);
  const relY = afterSnap.y - sampleTerrainY(afterSnap.x, afterSnap.z);
  return {
    beforeSnap,
    afterSnap,
    terrY,
    firstRelY,
    relY,
    elevMismatch: expectRelY !== null ? Math.abs(relY - expectRelY) > 1.8 : false,
    droppedDuringLoad: expectRelY !== null && expectRelY > 3 ? firstRelY < expectRelY - 2.0 : false,
  };
}

async function capturePair(subDir, slug, label, x, z, hdg, opts = {}) {
  const { expectRelY = null, driveSecs = 0, driveHeading = null, inspectRelLook = null } = opts;
  const res = await waitAreaReady(x, z, hdg, expectRelY);

  await page.evaluate(() => window.__game.setCamera(0));
  await sleep(450);
  const chasePath = join(OUT_DIR, subDir, `${slug}-chase.jpg`);
  await page.screenshot({ path: chasePath, quality: 82 });

  await page.evaluate(() => window.__game.setCamera(3));
  await sleep(300);
  const topPath = join(OUT_DIR, subDir, `${slug}-top.jpg`);
  await page.screenshot({ path: topPath, quality: 82 });

  let inspectPath = null;
  if (inspectRelLook) {
    const view = {
      x: inspectRelLook.x,
      y: sampleTerrainY(inspectRelLook.x, inspectRelLook.z) + inspectRelLook.relY,
      z: inspectRelLook.z,
      lx: inspectRelLook.lx,
      ly: sampleTerrainY(inspectRelLook.lx, inspectRelLook.lz) + inspectRelLook.relLy,
      lz: inspectRelLook.lz,
    };
    await page.evaluate((v) => window.__game.inspect(v), view);
    await sleep(300);
    inspectPath = join(OUT_DIR, subDir, `${slug}-inspect.jpg`);
    await page.screenshot({ path: inspectPath, quality: 82 });
    await page.evaluate(() => window.__game.inspect(null));
  }

  let driveStats = null;
  if (driveSecs > 0) {
    const terrY = sampleTerrainY(x, z);
    const explicitY = expectRelY !== null && expectRelY > 0.5 ? terrY + expectRelY : null;
    await page.evaluate(
      ([px, pz, hd, sy]) => {
        window.__game.setCamera(0);
        window.__game.teleport(px, pz, hd, sy ?? undefined);
        window.__game.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false });
      },
      [x, z, driveHeading ?? hdg, explicitY],
    );
    const startS = await page.evaluate(() => window.__game.state());
    const samples = [];
    const steps = Math.ceil((driveSecs * 1000) / 250);
    for (let i = 0; i < steps; i++) {
      await sleep(250);
      await ensureGameReady();
      const s = await page.evaluate(() => window.__game.state());
      samples.push({ x: s.x, y: s.y, z: s.z, relY: s.y - sampleTerrainY(s.x, s.z), speedKmh: s.speedKmh, autoRight: s.autoRight });
    }
    await page.evaluate(() => window.__game.setInput({ throttle: 0, brake: 0, steer: 0, handbrake: true }));
    const drivePath = join(OUT_DIR, subDir, `${slug}-after-drive.jpg`);
    await page.screenshot({ path: drivePath, quality: 82 });
    const minRelY = Math.min(...samples.map((p) => p.relY));
    const maxRelY = Math.max(...samples.map((p) => p.relY));
    const endSample = samples[samples.length - 1];
    driveStats = {
      startRelY: Number((startS.y - sampleTerrainY(startS.x, startS.z)).toFixed(2)),
      minRelY: Number(minRelY.toFixed(2)),
      maxRelY: Number(maxRelY.toFixed(2)),
      endRelY: Number(endSample.relY.toFixed(2)),
      endPos: [Number(endSample.x.toFixed(1)), Number(endSample.z.toFixed(1))],
      endSpeedKmh: Number(endSample.speedKmh.toFixed(1)),
      autoRightDelta: endSample.autoRight - startS.autoRight,
      driveShot: drivePath,
    };
  }

  const s = res.afterSnap;
  const entry = {
    section: subDir,
    slug,
    label,
    target: [Number(x.toFixed(1)), Number(z.toFixed(1)), Number(hdg.toFixed(1))],
    actual: [Number(s.x.toFixed(1)), Number(s.y.toFixed(2)), Number(s.z.toFixed(1))],
    terrY: Number(res.terrY.toFixed(2)),
    firstRelY: Number(res.firstRelY.toFixed(2)),
    relY: Number(res.relY.toFixed(2)),
    expectRelY: expectRelY !== null ? Number(expectRelY.toFixed(2)) : null,
    elevMismatch: res.elevMismatch,
    droppedDuringLoad: res.droppedDuringLoad,
    roadName: s.roadName,
    fps: s.fps,
    drawCalls: s.drawCalls,
    chunksLoaded: s.chunksLoaded,
    tilesLoaded: s.tilesLoaded,
    shots: { chase: chasePath, top: topPath, ...(inspectPath && { inspect: inspectPath }) },
    ...(driveStats && { drive: driveStats }),
  };
  console.log(
    `[${subDir}] ${slug} (${s.x.toFixed(0)}, ${s.z.toFixed(0)}) relY=${entry.relY}m (first=${entry.firstRelY}m) road="${s.roadName}" fps=${s.fps.toFixed(0)} dc=${s.drawCalls}` +
      (entry.elevMismatch ? ' [ELEV_MISMATCH!]' : '') +
      (entry.droppedDuringLoad ? ' [DROPPED_ON_LOAD!]' : '') +
      (driveStats ? ` driveMinY=${driveStats.minRelY}m endY=${driveStats.endRelY}m spd=${driveStats.endSpeedKmh}` : ''),
  );
  return entry;
}

const telemetry = {
  startedAt: new Date().toISOString(),
  url: BASE_URL,
  uiChecks: {},
  checkpoints: [],
  errors: { consoleErrors, pageErrors, failedRequests, pageEvents },
};

try {
  await page.goto(BASE_URL);
  await page.waitForFunction(() => window.__game && document.getElementById('status')?.textContent === '選擇玩法', null, {
    timeout: 45000,
  });
  await sleep(1000);

  if (shouldRun('ui')) {
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '01-title.jpg'), quality: 84 });

    await page.click('.mode-buttons button[data-play="pickup"]');
    await sleep(1000);
    await page.keyboard.press('m');
    await sleep(500);
    const pickupBigMap = await page.evaluate(() => ({
      open: window.__game.state().bigMapOpen,
      hint: document.querySelector('.bigmap-head span')?.textContent ?? '',
      shortcutDisabled: [...document.querySelectorAll('.bigmap-shortcut-btn')].every((b) => b.disabled),
    }));
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '02-pickup-bigmap.jpg'), quality: 84 });
    await page.keyboard.press('m');
    await sleep(300);
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '03-pickup-hud.jpg'), quality: 84 });

    await page.keyboard.press('Escape');
    await sleep(300);
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '04-pause-menu.jpg'), quality: 84 });
    await page.click('.pause-menu button[data-action="title"]');
    await sleep(400);
    await page.click('.mode-buttons button[data-play="free"]');
    await sleep(700);

    await page.keyboard.press('m');
    await sleep(500);
    const canvasBox = await page.locator('.bigmap canvas').boundingBox();
    if (canvasBox) {
      await page.mouse.move(canvasBox.x + canvasBox.width * 0.35, canvasBox.y + canvasBox.height * 0.55);
      await sleep(250);
    }
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '05-free-bigmap.jpg'), quality: 84 });

    const shortcutLabels = await page.evaluate(() =>
      [...document.querySelectorAll('.bigmap-shortcut-btn')].map((b) => b.textContent?.trim() ?? ''),
    );
    const shortcuts = [];
    for (let i = 0; i < shortcutLabels.length; i++) {
      if (i > 0) {
        await page.keyboard.press('m');
        await sleep(350);
      }
      await page.click(`.bigmap-shortcut-btn:nth-of-type(${i + 1})`);
      await page.waitForFunction(() => !window.__game.state().bigMapOpen, null, { timeout: 12000 });
      await sleep(1200);
      const st = await page.evaluate(() => window.__game.state());
      const relY = Number((st.y - sampleTerrainY(st.x, st.z)).toFixed(2));
      const shotName = `06-shortcut-${String(i + 1).padStart(2, '0')}.jpg`;
      await page.screenshot({ path: join(OUT_DIR, '01-ui', shotName), quality: 82 });
      shortcuts.push({
        index: i + 1,
        label: shortcutLabels[i],
        x: Number(st.x.toFixed(1)),
        z: Number(st.z.toFixed(1)),
        relY,
        road: st.roadName,
        shot: join(OUT_DIR, '01-ui', shotName),
      });
    }

    await page.keyboard.press('m');
    await sleep(400);
    if (canvasBox) {
      await page.mouse.click(canvasBox.x + canvasBox.width * 0.194, canvasBox.y + canvasBox.height * 0.519);
    }
    await page.waitForFunction(() => !window.__game.state().bigMapOpen, null, { timeout: 10000 });
    await sleep(1100);
    const clickGround = await page.evaluate(() => window.__game.state());
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '08-bigmap-click-ground.jpg'), quality: 84 });

    await page.keyboard.press('n');
    await sleep(600);
    await page.screenshot({ path: join(OUT_DIR, '01-ui', '09-night-city.jpg'), quality: 84 });
    await page.keyboard.press('n');
    await sleep(400);

    telemetry.uiChecks = {
      pickupBigMap,
      shortcutCount: shortcuts.length,
      shortcuts,
      clickGround: { x: clickGround.x, z: clickGround.z, road: clickGround.roadName },
    };
    console.log('[01-ui] checks:', JSON.stringify(telemetry.uiChecks));
  } else {
    await page.evaluate(() => window.__game.start('free'));
    await sleep(600);
  }

  if (shouldRun('t74')) {
    const t74Specs = [
      ['01-dali-south', '台74南端大里/霧峰方向邊界 (北上)', 4740, 3915, 24, 5.0, { driveSecs: 2.0 }],
      ['02-taiping-south', '台74太平南段 (南下)', 5097, 3126, 187, 5.0, {}],
      ['03-taiping-main-nb', '台74太平交流道主線 (北上)', 5350, 2270, 25, 5.0, { driveSecs: 2.5 }],
      [
        '03b-taiping-dangling-stub',
        '太平交流道 osm=205582594 懸空斷頭端點 (南下實測斷口)',
        5410,
        2155,
        205,
        5.0,
        {
          driveSecs: 2.5,
          inspectRelLook: { x: 5340, relY: 22, z: 2295, lx: 5385, relLy: 7, lz: 2225 },
        },
      ],
      ['04-taiping-north-narrow', '台74太平北側縮窄段 (北上)', 5556, 1811, 21, 5.0, {}],
      ['05-dongying-taiyuan', '台74太平往太原段 (北上)', 5902, 706, 18, 5.0, {}],
      ['06-taiyuan', '台74太原段 (M鍵快速上橋區，北上)', 6165, 43, 15, 5.0, {}],
      ['07-songzhu', '台74松竹段 (南下)', 6243, -1563, 187, 5.0, {}],
      ['08-tanzi-tanxing', '台74潭子彎道 (潭興路一段 BUG-004)', 6026, -3383, 313, 5.0, {}],
      ['09-tanzi-interchange', '台74潭子系統交流道區 (往西北)', 5726, -3638, 310, 5.0, {}],
      [
        '10-huanzhong-e-daxin',
        '台74環中東路一段／大新路43巷 (BUG-003，西行)',
        4912,
        -3825,
        270,
        5.0,
        {
          driveSecs: 2.0,
          inspectRelLook: { x: 4860, relY: 24, z: -3775, lx: 4920, relLy: 8.5, lz: -3825 },
        },
      ],
      ['11-tanzi-14m-climb', '台74潭子14m三層高架爬坡段 (西行)', 4565, -3840, 278, 5.0, { driveSecs: 2.0 }],
      ['12-tanzi-14m-top', '台74 14.0m 三層高架頂層段 (西行)', 4002, -3898, 267, 5.0, {}],
      ['13-chongde-14m-down', '台74崇德東側 14m→9.3m 下坡段 (西行)', 3597, -3885, 270, 5.0, {}],
      ['14-chongde', '台74崇德路一段交會處 (西行)', 2714, -3884, 270, 5.0, {}],
      ['15-zhouji-siping', '台74洲際路／四平路二段東西向 (BUG-004，東行)', 2100, -3872, 90, 5.0, {}],
      ['16-zhouji-west', '台74洲際路西段 (w=9.5m，東行)', 1200, -3871, 90, 5.0, {}],
      ['17-daya-sys', '台74大雅系統交會區 (西行)', 560, -3885, 270, 5.0, {}],
      [
        '18-zhongqing-east-portal',
        '台74中清地下道東口懸空斷橋 (BUG-001，西行)',
        -215,
        -3810,
        258,
        5.0,
        {
          driveSecs: 2.2,
          inspectRelLook: { x: -210, relY: 20, z: -3745, lx: -275, relLy: 5, lz: -3795 },
        },
      ],
      ['19-zhongqing-underpass-floor', '中清地下道平面段與兩側灰地', -401, -3750, 246, -1, { forceGround: true }],
      [
        '20-zhongqing-west-portal',
        '台74中清地下道西口懸空斷橋 (BUG-001，東行)',
        -585,
        -3655,
        65,
        5.0,
        {
          driveSecs: 2.2,
          inspectRelLook: { x: -580, relY: 20, z: -3710, lx: -526, relLy: 5, lz: -3690 },
        },
      ],
      ['21-beitun-kenan', '台74科湳愛琴橋北側彎道 (西南行)', -1190, -3394, 246, 5.0, {}],
      ['22-xitun-north', '台74西屯北段 (逢甲/青海西側，南下)', -2383, -2070, 206, 5.0, {}],
      ['23-xitun-chaoma', '台74西屯朝馬／臺灣大道交會段 (南下)', -2978, -99, 203, 5.0, {}],
      ['24-nantun-mid', '台74南屯公益／五權西路交會段 (南下)', -3694, 1510, 193, 5.0, {}],
      ['25-nantun-south', '台74南屯南端邊界 (近烏日，南下)', -3947, 3520, 201, 5.0, { driveSecs: 2.0 }],
    ];
    for (const [slug, label, tx, tz, prefHdg, minElev, opts] of t74Specs) {
      if (opts.forceGround) {
        telemetry.checkpoints.push(await capturePair('02-t74', slug, label, tx, tz, prefHdg, { expectRelY: 0 }));
      } else {
        const snap = snapRoadInWorld(['trunk'], tx, tz, prefHdg, minElev);
        if (!snap) throw new Error(`找不到 trunk 座標 (${tx}, ${tz})`);
        telemetry.checkpoints.push(await capturePair('02-t74', slug, label, snap.x, snap.z, snap.hdg, { ...opts, expectRelY: snap.y }));
      }
    }
  }

  if (shouldRun('n1')) {
    const n1Specs = [
      ['01-south-bound', '國道一號南端邊界 (北上)', -4075, 1600, 6, {}],
      ['02-wuquanxi-cross', '國道一號跨越五權西路二段 (北上)', -4066, 1460, 6, {}],
      ['03-gongyi-mid', '國道一號南屯～西屯中段 (北上)', -3765, 220, 23, {}],
      ['04-taiwanblvd-cross-nb', '國道一號跨越臺灣大道四段 (北上)', -2945, -1035, 35, {}],
      ['05-taiwanblvd-cross-sb', '國道一號跨越臺灣大道四段 (南下)', -2960, -1025, 215, {}],
      ['06-xitun-curve', '國道一號西屯中段 (北上)', -2610, -1680, 20, {}],
      ['07-daya-zhongqing', '國道一號中清／大雅段 (北上)', -2360, -2300, 22, {}],
      ['08-guangfu-rd-cross', '國道一號跨越廣福路 (北上)', -1730, -3355, 41, {}],
      [
        '09-guangfu-overpass-cross',
        '國道一號與廣福陸橋交會處 (北上)',
        -1275,
        -3700,
        41,
        {
          inspectRelLook: { x: -1190, relY: 22, z: -3610, lx: -1260, relLy: 4, lz: -3725 },
        },
      ],
      ['10-north-bound', '國道一號北端邊界 (北上)', -1050, -3950, 41, { driveSecs: 1.5 }],
    ];
    for (const [slug, label, tx, tz, prefHdg, opts] of n1Specs) {
      const snap = snapRoadInWorld(['motorway'], tx, tz, prefHdg, 4.0);
      if (!snap) throw new Error(`找不到 motorway 座標 (${tx}, ${tz})`);
      telemetry.checkpoints.push(await capturePair('03-n1', slug, label, snap.x, snap.z, snap.hdg, { ...opts, expectRelY: snap.y }));
    }
  }

  if (shouldRun('arterials')) {
    const arterialPoints = [
      ['01-guangming-overpass-climb', '光明陸橋東側上橋引道', -2225, -445, 310, { expectRelY: 1.5, driveSecs: 3.0 }],
      ['02-guangming-overpass-top', '光明陸橋橋頂 (8.5m)', -2370, -555, 310, { expectRelY: 8.5 }],
      [
        '03-guangfu-overpass-ground',
        '廣福陸橋路面與國一交會實測',
        -1380,
        -3865,
        68,
        {
          expectRelY: 0.0,
          driveSecs: 3.0,
          inspectRelLook: { x: -1350, relY: 20, z: -3790, lx: -1250, relLy: 4, lz: -3740 },
        },
      ],
      ['04-kenan-bridge', '科湳愛琴橋／環中路交會處', -820, -3520, 215, { expectRelY: 0.0 }],
      ['05-taiwanblvd-qixi', '臺灣大道三段 (七期百貨區)', -1630, 80, 125, { expectRelY: 0.0, snapTypes: ['primary', 'secondary'] }],
      ['06-taiwanblvd-sogo', '臺灣大道二段 (廣三SOGO前)', 200, 1120, 122, { expectRelY: 0.0, snapTypes: ['primary', 'secondary'] }],
      ['07-taiwanblvd-station', '臺灣大道一段 (近台中車站)', 2480, 3000, 135, { expectRelY: 0.0, snapTypes: ['primary', 'secondary'] }],
      ['08-wenxin-mrt-nantun', '文心路一段／捷運南屯站高架段', -1370, 2815, 0, { expectRelY: 0.0 }],
      ['09-wenxin-mrt-yinghua', '文心路三段／捷運文心櫻花站', -600, -200, 60, { expectRelY: 0.0 }],
      ['10-beitun-mrt-songzhu', '北屯路／捷運松竹站', 4200, -1620, 65, { expectRelY: 0.0 }],
      ['11-chongde-3', '崇德路三段 (北屯段)', 2678, -2172, 0, { expectRelY: 0.0 }],
      ['12-zhongqing-2', '中清路二段 (水湳經貿東側)', 320, -2360, 330, { expectRelY: 0.0 }],
      ['13-gongyi-2', '公益路二段', -878, 1673, 90, { expectRelY: 0.0 }],
      ['14-wuquanxi-2', '五權西路二段 (國一下方實測)', -4020, 1455, 270, { expectRelY: 0.0, driveSecs: 2.0 }],
      ['15-jingwu-bridge', '精武大橋 (跨旱溪)', 4050, 2005, 90, { expectRelY: 0.0 }],
      ['16-pink-lover-bridge', '大坑粉紅情人橋／廍子溪地形區', 6845, -45, 90, { expectRelY: 0.0 }],
      ['17-dakeng-roundabout', '東側大坑圓環 (山地高差區)', 8104, -1436, 90, { expectRelY: 0.0 }],
    ];
    for (const [slug, label, x, z, hdg, opts] of arterialPoints) {
      if (opts.snapTypes) {
        const snap = snapRoadInWorld(opts.snapTypes, x, z, hdg, -1, 1.5);
        if (!snap) throw new Error(`找不到平面幹道座標 (${x}, ${z})`);
        telemetry.checkpoints.push(await capturePair('04-arterials', slug, label, snap.x, snap.z, snap.hdg, opts));
      } else {
        telemetry.checkpoints.push(await capturePair('04-arterials', slug, label, x, z, hdg, opts));
      }
    }
  }

  if (shouldRun('landmarks')) {
    const landmarkPoints = [
      ['01-opera', '臺中國家歌劇院', -2050, 294, 45],
      ['02-cityhall', '臺中市政府市政大樓', -1375, 532, 30],
      ['03-shinkong-topcity', '新光三越＋大遠百', -1637, 56, 120],
      [
        '04-autumn-valley',
        '秋紅谷廣場 (下沉地形 sink)',
        -2192,
        -188,
        120,
        { inspectRelLook: { x: -2220, relY: 38, z: -230, lx: -2128, relLy: -4, lz: -138 } },
      ],
      ['05-thelin-tigercity', '林酒店＋老虎城', -2345, 64, 150],
      ['06-ikea-fulfillment', 'IKEA 台中店＋圓滿戶外劇場', -1762, 2017, 160],
      ['07-station-new-old', '臺中車站新站＋舊站', 2706, 3101, 200],
      ['08-miyahara', '宮原眼科', 2380, 3138, 120],
      ['09-lalaport-sugar', '三井 LaLaport＋帝國製糖廠', 3325, 3370, 270],
      ['10-taichung-park', '臺中公園湖心亭', 2389, 2541, 45],
      ['11-nmns-greenhouse', '科博館熱帶雨林溫室', 847, 761, 180],
      ['12-cmp-parklane', '勤美誠品綠園道', 392, 1671, 0],
      ['13-ntmofa', '國立臺灣美術館', 334, 2859, 0],
      ['14-chungyo-yizhong', '中友百貨＋一中街', 2538, 1533, 350],
      ['15-green-museumbrary', '臺中綠美圖＋會展中心', -515, -3028, 290],
      ['16-intercontinental', '洲際棒球場＋漢神洲際', 2701, -3720, 270],
      ['17-costco-beitun', '好市多北屯店＋北屯總站', 4840, -2341, 0],
    ];
    for (const [slug, label, x, z, hdg, extra] of landmarkPoints) {
      telemetry.checkpoints.push(await capturePair('05-landmarks', slug, label, x, z, hdg, extra ?? {}));
    }
  }

  if (shouldRun('skyline')) {
    await waitAreaReady(6165, 43, 15, 8.5);
    const tyTaiyuan = sampleTerrainY(6165, 43);
    const skyViews = [
      ['01-t74-look-east-dakeng', '台74太原高架(8.5m)往東看大坑山脈', { x: 6165, y: tyTaiyuan + 12.5, z: 43, lx: 7500, ly: tyTaiyuan + 10, lz: 43 }],
      ['02-t74-look-north', '台74太原高架(8.5m)往北看', { x: 6165, y: tyTaiyuan + 12.5, z: 43, lx: 6165, ly: tyTaiyuan + 10, lz: -1500 }],
      ['03-t74-look-west-dadu', '台74太原高架(8.5m)往西看市區與大肚山', { x: 6165, y: tyTaiyuan + 12.5, z: 43, lx: 4000, ly: tyTaiyuan + 10, lz: 43 }],
      ['04-t74-look-south', '台74太原高架(8.5m)往南看', { x: 6165, y: tyTaiyuan + 12.5, z: 43, lx: 6165, ly: tyTaiyuan + 10, lz: 1500 }],
    ];
    for (const [slug, label, v] of skyViews) {
      await page.evaluate((view) => window.__game.inspect(view), v);
      await sleep(450);
      const p = join(OUT_DIR, '06-skyline', `${slug}.jpg`);
      await page.screenshot({ path: p, quality: 82 });
      console.log(`[06-skyline] ${slug} -> ${p}`);
      telemetry.checkpoints.push({ section: '06-skyline', slug, label, shot: p });
    }
    await waitAreaReady(4002, -3898, 267, 14.0);
    const tyTanzi = sampleTerrainY(4002, -3898);
    for (const [slug, label, v] of [
      ['05-t74-14m-look-east', '台74潭子14m高架往東看山脈與地平線', { x: 4002, y: tyTanzi + 18, z: -3898, lx: 5600, ly: tyTanzi + 15, lz: -3898 }],
      ['06-t74-14m-look-south', '台74潭子14m高架往南看市區地平線', { x: 4002, y: tyTanzi + 18, z: -3898, lx: 4002, ly: tyTanzi + 12, lz: -2200 }],
    ]) {
      await page.evaluate((view) => window.__game.inspect(view), v);
      await sleep(450);
      const p = join(OUT_DIR, '06-skyline', `${slug}.jpg`);
      await page.screenshot({ path: p, quality: 82 });
      console.log(`[06-skyline] ${slug} -> ${p}`);
      telemetry.checkpoints.push({ section: '06-skyline', slug, label, shot: p });
    }
    await page.evaluate(() => window.__game.inspect(null));
  }

  if (shouldRun('followup')) {
    // 1. osm=205582594 太平交流道北側懸空支線：直接放置於支線高架 (5416, 2157, relY=8.5) 往南衝向斷頭 (5375.5, 2243.8)
    telemetry.checkpoints.push(
      await capturePair('07-followup', '01-taiping-stub-drive', '台74太平交流道支線(osm=205582594)南端斷頭實駕墜落', 5416, 2157, 205.2, {
        expectRelY: 8.5,
        driveSecs: 2.8,
        inspectRelLook: { x: 5335, relY: 18, z: 2290, lx: 5376, relLy: 8.5, lz: 2240 },
      }),
    );

    // 2. 地圖南端邊界高速公路/快速道路封閉性檢查（貼近邊界實測紅白紐澤西護欄與物理阻擋）
    const edgeSpecs = [
      ['02-dali-south-bound', '台74大里霧峰南端邊界 (z=4000 南下)', ['trunk'], 4712, 3955, 195, 5.0],
      ['03-nantun-edge-south', '台74南屯烏日南端邊界 (z=4000 南下)', ['trunk'], -4076, 3955, 192, 5.0],
      ['04-n1-south-bound', '國道一號西界南端 (x=-4100 南下)', ['motorway'], -4095, 1605, 188, 4.0],
    ];
    for (const [slug, label, hwList, tx, tz, hdg, minE] of edgeSpecs) {
      const snap = snapRoadInWorld(hwList, tx, tz, hdg, minE);
      if (!snap) throw new Error(`找不到邊界座標 (${tx}, ${tz})`);
      telemetry.checkpoints.push(
        await capturePair('07-followup', slug, label, snap.x, snap.z, snap.hdg, {
          expectRelY: snap.y,
          driveSecs: 2.6,
        }),
      );
    }

    // 3. BUG-003 & BUG-004 在 21:58 最新建置中的精準複檢
    const bugRechecks = [
      ['05-bug003-4740', 'BUG-003 複檢：環中東路一段/大新路西行 (4740, -3828)', 4740, -3828, 270, { driveSecs: 1.8 }],
      ['06-bug003-5022', 'BUG-003 複檢：環中東路一段西行 (5022, -3824)', 5022, -3824, 270, {}],
      ['07-bug003-5176', 'BUG-003 複檢：環中東路一段東行 (5176, -3811)', 5176, -3811, 90, {}],
      ['08-bug003-5548', 'BUG-003 複檢：潭子系統東行 (5548, -3756)', 5548, -3756, 90, {}],
      ['09-bug004-tanxing-nb', 'BUG-004 複檢：潭興路一段彎道北上 (6188, -3084)', 6188, -3084, 345, {}],
      ['10-bug004-zhouji-eb', 'BUG-004 複檢：洲際路四平路東行 (2500, -3875)', 2500, -3875, 90, {}],
    ];
    for (const [slug, label, tx, tz, hdg, opts] of bugRechecks) {
      const snap = snapRoadInWorld(['trunk'], tx, tz, hdg, 5.0);
      if (!snap) throw new Error(`找不到 BUG 複檢點 (${tx}, ${tz})`);
      telemetry.checkpoints.push(
        await capturePair('07-followup', slug, label, snap.x, snap.z, snap.hdg, { ...opts, expectRelY: snap.y }),
      );
    }

    // 4. 補巡地標/日月湖/河川橋樑
    const extraGround = [
      ['11-ntmofa-main', '國立臺灣美術館主館與廣場', 345.7, 2865.1, 0, { expectRelY: 0.0, inspectRelLook: { x: 380, relY: 24, z: 2785, lx: 341, relLy: 4, lz: 2707 } }],
      ['12-park-lake', '臺中公園日月湖與湖心亭俯瞰', 2395.1, 2556.8, 45, { expectRelY: 0.0, inspectRelLook: { x: 2410, relY: 32, z: 2560, lx: 2455, relLy: 1, lz: 2480 } }],
      ['13-fengjia-nightmarket', '逢甲夜市福星路商圈', -1506.5, -1296.5, 340, { expectRelY: 0.0 }],
      ['14-central-park', '水湳中央公園啟航路', -536.4, -2281.5, 180, { expectRelY: 0.0 }],
      ['15-fazi-bridge', '筏子溪橋（向上路四段跨溪）', -3899.2, 2288.3, 250, { expectRelY: 0.0 }],
      ['16-pink-lover-bridge-arch', '大坑粉紅情人橋／景賢路橋塔近看', 6865, -45, 90, { expectRelY: 0.0, inspectRelLook: { x: 6820, relY: 16, z: -15, lx: 6885, relLy: 4, lz: -45 } }],
    ];
    for (const [slug, label, x, z, hdg, opts] of extraGround) {
      telemetry.checkpoints.push(await capturePair('07-followup', slug, label, x, z, hdg, opts));
    }
    const guangfuSnap = snapRoadInWorld(['primary', 'secondary', 'tertiary', 'unclassified', 'trunk'], -1255, -3745, 68, 3.0);
    if (guangfuSnap) {
      telemetry.checkpoints.push(
        await capturePair('07-followup', '17-guangfu-overpass-top', '廣福陸橋立體跨國一橋頂 (10.5m)', guangfuSnap.x, guangfuSnap.z, guangfuSnap.hdg, {
          expectRelY: guangfuSnap.y,
          driveSecs: 2.0,
        }),
      );
    }
    const chaomaNbSnap = snapRoadInWorld(['trunk'], -2960, -102, 22, 5.0);
    if (chaomaNbSnap) {
      telemetry.checkpoints.push(
        await capturePair('07-followup', '18-bug018-chaoma-nb', 'BUG-018 複檢：台74西屯朝馬段北上 (-2960, -102)', chaomaNbSnap.x, chaomaNbSnap.z, chaomaNbSnap.hdg, {
          expectRelY: chaomaNbSnap.y,
        }),
      );
    }
  }
} finally {
  telemetry.finishedAt = new Date().toISOString();
  const telemetryName = ONLY ? `telemetry-${ONLY.replace(/[^a-z0-9_-]+/gi, '_')}.json` : 'telemetry.json';
  writeFileSync(join(OUT_DIR, telemetryName), JSON.stringify(telemetry, null, 2));
  console.log('\n=== QA 巡檢遙測摘要 ===');
  console.log(`Checkpoints: ${telemetry.checkpoints.length}`);
  console.log(`Console errors: ${consoleErrors.length}, Page errors: ${pageErrors.length}, Failed HTTP: ${failedRequests.length}, Page events: ${pageEvents.length}`);
  if (consoleErrors.length) console.log('ConsoleErrors:', consoleErrors.slice(0, 5));
  if (pageErrors.length) console.log('PageErrors:', pageErrors.slice(0, 5));
  if (failedRequests.length) console.log('FailedRequests:', failedRequests.slice(0, 5));
  if (pageEvents.length) console.log('PageEvents:', pageEvents.slice(0, 10));
  await browser.close();
  await server.close();
}
