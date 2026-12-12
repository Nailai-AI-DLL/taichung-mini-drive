// From repo root: node audio-check.mjs > sound-offline.json
import { chromium } from 'playwright-core';
import { stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
const file = readFileSync('src/audio/drive-sound.ts', 'utf8');
const source =
  stripTypeScriptTypes(file, { mode: 'transform' }).replace(/^export /gm, '') + '\nexports.DriveSound=DriveSound;';
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
try {
  const page = await browser.newPage();
  const report = await page.evaluate(async (source) => {
    const api = {};
    new Function('exports', source)(api);
    const sr = 48000;
    const clips = {};
    async function render(name, setup, actions = []) {
      const ctx = new OfflineAudioContext(1, sr, sr);
      const sound = new api.DriveSound(() => ctx);
      if (name !== 'muted') sound.setEnabled(true);
      setup(sound);
      const jobs = actions.map(([at, act]) =>
        ctx.suspend(at).then(async () => {
          act(sound);
          await ctx.resume();
        }),
      );
      const wave = await ctx.startRendering();
      await Promise.all(jobs);
      const signal = wave.getChannelData(0);
      if (signal.some((x) => !Number.isFinite(x))) throw new Error('invalid signal: ' + name);
      clips[name] = signal;
    }
    const idle = (s) => s.drive(0, 0, false, 'pickup');
    const go = (s) => s.drive(80, 1, false, 'pickup');
    const horn = (s) => s.horn();
    const hit = (s, v = 12, kind = 'car') => s.impact(v, kind);
    const cue = (s) => s.drive(0, 0, false, 'success');
    const quiet = (s) => s.quiet();
    await render('muted', (s) => {
      go(s);
      horn(s);
      hit(s);
    });
    await render('idle', idle);
    await render('fullThrottle', go);
    await render('coast', (s) => s.drive(80, 0, false, ''));
    await render('air', (s) => s.drive(80, 0, false, '', 0, 0, false));
    await render('brake', (s) => s.drive(80, 0, false, '', 1));
    await render('slide', (s) => s.drive(80, 0, false, '', 0, 6, true));
    await render('skid', (s) => s.drive(80, 0, true, ''));
    await render('airSkid', (s) => s.drive(80, 0, true, '', 1, 6, false));
    await render('horn', idle, [[0.4, horn]]);
    await render('car', idle, [[0.4, (s) => hit(s)]]);
    await render('carRepeat', idle, [
      [
        0.4,
        (s) => {
          hit(s);
          hit(s);
          hit(s);
        },
      ],
    ]);
    await render('wall', idle, [[0.4, (s) => hit(s, 12, 'wall')]]);
    await render('gentle', idle, [[0.4, (s) => hit(s, 2)]]);
    await render('quiet', idle, [
      [
        0.4,
        (s) => {
          horn(s);
          cue(s);
          hit(s);
        },
      ],
      [0.425, quiet],
      [
        0.5,
        (s) => {
          horn(s);
          hit(s);
        },
      ],
    ]);
    await render('disable', go, [
      [0.4, (s) => s.setEnabled(false)],
      [
        0.5,
        (s) => {
          go(s);
          horn(s);
          hit(s);
        },
      ],
    ]);
    await render('resume', idle, [
      [0.4, cue],
      [0.425, quiet],
      [0.5, cue],
    ]);
    await render('reference', idle, [
      [0.425, quiet],
      [0.5, cue],
    ]);
    await render('mixed', go, [
      [
        0.4,
        (s) => {
          s.drive(120, 1, true, 'success', 1, 6, true);
          horn(s);
          hit(s, 30);
        },
      ],
      [0.6, (s) => hit(s, 30, 'wall')],
    ]);
    function stats(name, start = 0, end = 1, baseline) {
      const a = clips[name],
        b = clips[baseline];
      let peak = 0,
        sum = 0;
      for (let i = Math.round(start * sr); i < Math.round(end * sr); i++) {
        const x = a[i] - (b?.[i] ?? 0);
        sum += x * x;
        peak = Math.max(peak, Math.abs(x));
      }
      return { peak, rms: Math.sqrt(sum / ((end - start) * sr)) };
    }
    const levels = Object.fromEntries(Object.keys(clips).map((k) => [k, stats(k)]));
    const differences = {
      rolling: stats('coast', 0.4, 1, 'air'),
      braking: stats('brake', 0.4, 1, 'coast'),
      lateral: stats('slide', 0.4, 1, 'coast'),
      airborne: stats('airSkid', 0.4, 1, 'air'),
      paused: stats('quiet', 0.5, 1),
      mutedAgain: stats('disable', 0.5, 1),
      staleCue: stats('resume', 0.55, 1, 'reference'),
      repeatedImpact: stats('carRepeat', 0.4, 1, 'car'),
      collision: stats('car', 0.4, 0.65, 'idle'),
      gentle: stats('gentle', 0.4, 0.65, 'idle'),
      wallVsCar: stats('wall', 0.4, 0.65, 'car'),
      horn: stats('horn', 0.4, 0.65, 'idle'),
    };
    const checks = {
      muted: levels.muted.peak === 0,
      noClipping: Object.values(levels).every((v) => v.peak < 1),
      noResidual: ['paused', 'mutedAgain', 'staleCue', 'repeatedImpact', 'airborne'].every(
        (k) => differences[k].peak < 0.00001,
      ),
      audibleDifferences: ['rolling', 'braking', 'lateral', 'wallVsCar', 'horn'].every(
        (k) => differences[k].rms > 0.001,
      ),
      impactDynamicRange: differences.collision.rms > 1.5 * differences.gentle.rms,
      engineLoad: levels.fullThrottle.rms > levels.coast.rms,
    };
    return {
      conditions: {
        renderer: 'OfflineAudioContext',
        sampleRate: sr,
        channels: 1,
        secondsPerClip: 1,
        engine: 'idle, 80 km/h coasting, full throttle, air, braking, 6 m/s lateral, handbrake',
        impacts:
          '0.40 s, 2 or 12 m/s; mixed peak full throttle then W+S, handbrake, success, horn, 30 m/s car then wall',
        pause: 'horn + cue + hit at 0.4 s, quiet at 0.425 s, measure 0.5-1.0 s',
        limits: 'fixed inputs, not device output, speaker or listener acceptance',
      },
      checks,
      levels,
      differences,
    };
  }, source);
  console.log(
    JSON.stringify({ chrome: browser.version(), ...report }, (_, v) => (typeof v === 'number' ? +v.toFixed(7) : v), 2),
  );
  if (!Object.values(report.checks).every(Boolean)) process.exitCode = 1;
} finally {
  await browser.close();
}
