// 不依賴 npm 套件，供 CI 在安裝 node_modules 前核對地圖。
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const [action, root = 'public/map'] = process.argv.slice(2);
const area = join(root, 'range-a');
const manifest = join(area, 'manifest.json');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const sources = [
  ...['area', 'nodes', 'rail', 'signals', 'surfaces'].map(s => 'osm/raw/range-a/range-a_' + s + '.json'),
  'gov/roads/centerline-114.csv', 'gov/roads/lanes-range-a.json', 'gov/road-width/widths-range-a.json',
  'gov/roads/shp/centerline/114期末_R0002_1226.shp', 'gov/roads/shp/centerline/114期末_R0002_1226.dbf',
  'gov/roads/shp/surface/114期末_R0003_1106.shp', 'gov/trees/trees-range-a.json', 'gov/sidewalk/shp/sidewalk.shp',
  'gov/buildings/shp/01-SHP/b114.shp', 'gov/buildings/shp/01-SHP/b114.dbf',
  'elevation/moi_dtm20_taichung/taichung_dem20.zip', 'landmarks/landmarks.json',
  'landmarks/places.json', 'overrides/road-width.json',
];

async function inventory(dir, names) {
  const files = {};
  for (const name of names) {
    const path = join(dir, name);
    const size = statSync(path).size;
    assert.ok(size > 0, name);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    files[name] = { bytes: size, sha256: hash.digest('hex') };
  }
  return files;
}

if (action === 'inputs') {
  for (const s of sources) assert.ok(existsSync(join('data', s)), '發行建圖缺少 ' + s);
} else {
  assert.ok(['write', 'verify'].includes(action));
  const index = json(join(area, 'index.json'));
  const expected = [...index.tiles].sort();
  assert.ok(expected.length && expected.every(k => /^-?\d+_-?\d+$/.test(k)));
  assert.deepEqual(readdirSync(join(area, 'tiles')).sort(), expected.map(k => k + '.json').sort());
  for (const k of expected) {
    const tile = json(join(area, 'tiles', k + '.json'));
    assert.equal(tile.tx + '_' + tile.tz, k);
  }
  const world = json(join(area, 'world.json'));
  assert.deepEqual(world.meta, index.meta);
  assert.deepEqual(world.roads, index.roads);
  assert.equal(world.version, index.version);
  assert.ok(index.meta.stats.corridorsCalibrated > 0 && index.meta.stats.govBuildingsFinal > 0);
  const files = await inventory(area, ['world.json', 'index.json', 'elevation.json', 'skyline.json',
    ...expected.map(k => 'tiles/' + k + '.json')]);
  if (action === 'write') {
    const inputs = await inventory('data', sources);
    writeFileSync(manifest, JSON.stringify({ version: 1, builtAt: index.meta.builtAt, inputs, files }, null, 2) + '\n');
  } else {
    const saved = json(manifest);
    assert.equal(saved.version, 1);
    assert.equal(saved.builtAt, index.meta.builtAt);
    assert.deepEqual(saved.files, files);
  }
  console.log(`已核對 ${expected.length} 個分區及骨架、整圖、地形、天際線`);
}
