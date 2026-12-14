// node --import tsx tools/research/glow-scroll.mjs
// 比較同一批合成街燈與店面在相同相機位置的 CPU 遮罩。計時不含 GPU 上傳。
import assert from 'node:assert/strict';
import { StreetGlow } from '../../src/render/street-glow.ts';

const lamps = Array.from({ length: 800 }, (_, i) => ({
  p: [i * 43 % 809 - 400, i * 157 % 821 - 410], a: i / 27,
}));
const shops = lamps.map(({ p: [x, z] }, i) => ({
  a: [x, z], b: [x + 12, z + 5], normal: [5 / 13, -12 / 13], bays: 3, code: i * 4096,
}));
const layers = [new StreetGlow(), new StreetGlow()];
for (const layer of layers) {
  layer.setNight(true);
  layer.setLights([], lamps);
  layer.setShops([], shops);
}
const times = [[], []];
for (let i = 0; i < 120; i++) {
  const x = [0, 64, 64, 0][i % 4], z = [0, 0, -64, -64][i % 4];
  for (const k of i % 2 ? [0, 1] : [1, 0]) {
    const layer = layers[k];
    if (!k) layer.dirty = true;
    const start = performance.now();
    layer.update(x, z);
    if (i >= 20) times[k].push(performance.now() - start);
  }
  const [a, b] = layers.map(layer => layer.mask.value.image.data);
  assert.equal(a.findIndex((v, j) => v !== b[j]), -1);
}
console.log(times.map((t, i) => {
  t.sort((a, b) => a - b);
  return { mode: i ? 'scroll' : 'full', n: t.length, medianMs: t[49], p95Ms: t[94] };
}));
