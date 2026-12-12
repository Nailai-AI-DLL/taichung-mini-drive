// node --import tsx tools/research/district-signs.mjs <9C checkout> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { decodeWorld } from '../../src/world/chunks.ts';
import { SHOPS, SHOP_DISTRICTS, shopId } from '../../src/world/gen/shop-signs.ts';
import { DISTRICT } from '../../src/world/gen/district.ts';
const [root, out] = process.argv.slice(2);
const prior = await import(pathToFileURL(resolve(root, 'src/world/gen/shop-signs.ts')));
const w = decodeWorld(JSON.parse(readFileSync('public/map/range-a/world.json')));
const signs = [...w.chunks.values()].flatMap((c) => c.furniture.signs);
const grid = new Map(),
  key = (x, z) => x + ',' + z;
const result = { signs: signs.length, types: SHOPS.length, near: 0, before: 0, after: 0, byStyle: {} };
for (const s of signs) {
  const [x, z] = s.p,
    x0 = Math.floor(x / 6),
    z0 = Math.floor(z / 6);
  const id = shopId(s.p, s.c),
    style = Object.keys(DISTRICT)[SHOP_DISTRICTS[id]];
  result.byStyle[style] = (result.byStyle[style] ?? 0) + 1;
  for (let gx = x0 - 1; gx <= x0 + 1; gx++)
    for (let gz = z0 - 1; gz <= z0 + 1; gz++)
      for (const t of grid.get(key(gx, gz)) ?? []) {
        if (Math.hypot(t.p[0] - x, t.p[1] - z) >= 6 || Math.cos(t.a - s.a) <= 0.95) continue;
        result.near++;
        if (prior.SHOPS[prior.shopId(s.p, s.c)] === prior.SHOPS[prior.shopId(t.p, t.c)]) result.before++;
        if (SHOPS[shopId(t.p, t.c)] === SHOPS[id]) result.after++;
      }
  if (!grid.has(key(x0, z0))) grid.set(key(x0, z0), []);
  grid.get(key(x0, z0)).push(s);
}
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
