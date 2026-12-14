// node tools/research/remaining-10.mjs [output-dir]
// 以 10D 交付後實際留下的記錄為準。每個類別保留自己的辨識碼、量測粒度和來源檔。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { sections } from './section-candidates.mjs';

const latest = process.argv[3] === '11E';
const base = latest ? 'docs/qa/taichung-11' : 'docs/qa/taichung-10-2026-12-13';
const out = process.argv[2] ?? base;
const hashes = {};
function read(file) {
  const data = readFileSync(file.startsWith('public/') ? file : join(base, file));
  hashes[file] = createHash('sha256').update(data).digest('hex');
  return data.toString();
}
const csv = (file) => {
  const [header, ...rows] = read(file).trim().split(/\r?\n/);
  const names = header.split(',');
  return rows.map((row) => {
    const fields = [...(row + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].replace(/^"|"$/g, '').replaceAll('""', '"'),
    );
    assert.equal(fields.length, names.length);
    return Object.fromEntries(names.map((k, i) => [k, fields[i]]));
  });
};
const { roads, meta, tiles } = JSON.parse(read('public/map/range-a/index.json'));
const byOsm = Map.groupBy(roads, (r) => String(r.osmId));
const measurements = sections(read('sections/current.csv'));
const widths = csv('sections/section-candidates.csv');
const walls = csv('sections/setback-audit.csv').filter((r) => r.newMasked === '1');
const bays = csv('land/frontage/entry-unresolved.csv');
const inventory = latest ? 'ramp-inventory.csv' : 'ramps/ramp-inventory.csv';
const ramps = csv(inventory);
const vector = new Map(csv(latest ? 'sections/wide-vector.csv' : 'sections/wide-regression.csv')
  .map(r => [r.id, latest ? {...r, error_after:r.error} : r]));
const plans = new Map(JSON.parse(read('access/passage-review.json')).map((r) => [r.host + '/' + r.bay, r]));
const byWidth = new Map(widths.map((r) => [r.id, r]));
const byWall = Map.groupBy(walls, (r) => r.id);
const paired = [...byWall.keys()].filter((id) => byWidth.has(id));
// 縮小聯查範圍用。三站都超差不等於能直接改寬，還要確認路口、相鄰建物及現地用途。
const matched = widths.filter(
  (r) => r.matches === '1' && r.name === 'same' && r.gaps === '0' && r.stationsOver2 === '3' && r.group !== 'wide',
);
const matchedIds = new Set(matched.map((r) => r.id));
const stages = [
  {
    id: 'width',
    name: '街寬超差',
    unit: '斷面',
    file: 'sections/section-candidates.csv',
    hint: '遊戲街寬與市府圖面相差超過 2 m。路口、平行車道或明渠都可能影響光柵讀值。',
    rows: [],
  },
  {
    id: 'wall',
    name: '牆面待查',
    unit: '街側',
    file: 'sections/setback-audit.csv',
    hint: '同一棟建物的牆面位置差超過 2 m，街緣至牆面的間距差卻小於 1 m。位置取斷面中站，左右依量測方向。',
    rows: [],
  },
  {
    id: 'bay',
    name: '入口受阻',
    unit: '開間',
    file: 'land/frontage/entry-unresolved.csv',
    hint: '遊戲步行膠囊的指定路線未通過。不同開間可能被同一棟建物擋住，並不表示現場店面無法進入。',
    rows: [],
  },
  {
    id: 'ramp',
    name: '尚未開放',
    unit: '匝道路段',
    file: inventory,
    hint: '橘線是遊戲目前停用的匝道路段。圖面相接無法保證車體可通行，仍需檢查坡度、護欄、橋下空間與接續車道。',
    rows: [],
  },
];
const widthLabels = {
  mixed: '路口或多幅',
  defaultResidential: '住宅預設寬度',
  defaultService: '服務路預設寬度',
  narrow: '路幅偏窄',
  asphalt: '柏油偏寬',
  sidewalk: '人行道待查',
  gaps: '斷面缺口',
  wide: '向量已通過',
};
const wallLabels = { centre: '中心偏移為主', width: '寬度差為主', combined: '兩者並存' };
const entranceStatus = {
  otherBuilding: ['其他建築形體', '核對相鄰建物是否確有獨立外牆，先保留碰撞。'],
  walls: ['開口條件不足', '核對牆角、門深與兩側可保留的支撐寬度。'],
  curb: ['車道餘裕不足', '起點離車道不足 0.32 m，需先確認路緣與步道位置。'],
  otherTile: ['跨圖磚', '入口和遮擋分屬不同圖磚，需驗證單邊載入及反覆卸載。'],
  otherStructure: ['結構條件不同', '不符合本期一層鐵架開口條件，保留現有外牆。'],
};
const rampLabels = {
  unanchored: '接續不完整',
  linked: '成組銜接',
  ground: '平面連接',
  boundary: '圖界截斷',
  step: '接合高差',
  clearance: '橋下淨空',
  direct: '端點相接',
  missing: '缺少承接',
  steep: '坡度過大',
};
const rejected = {
  205603148: '試調版在軍福十五路上方只剩約 2.28 m 淨空，保留關閉。',
  1315486472: '這條連接鏈試調後仍干涉原有車道，保留關閉。',
  205631847: '這條連接鏈試調後仍干涉原有車道，保留關閉。',
  1051964741: '這條連接鏈試調後仍干涉原有車道，保留關閉。',
};
const m = (n) => (+n).toFixed(2) + ' m';
const baseSection = (r) => ({ name: r.road || '無名路', region: r.district, x: +r.x, z: +r.z, section: +r.id });
const direction = (r) => (r.direction === 'left' ? '左側' : '右側');
for (const r of widths) {
  const current = measurements.get(+r.id);
  assert(current && current.delta === +r.delta && Math.abs(current.delta) > 2);
  const wide = vector.get(r.id);
  const side = byWall.get(r.id);
  const facts = [
    ['市府圖面', m(r.gov)],
    ['遊戲街寬', m(r.game)],
    ['中軸偏移', m(Math.abs(+r.centre))],
    ['超差站點', r.stationsOver2 + ' / 3'],
  ];
  let action = r.action;
  if (r.group === 'wide') {
    assert(wide && Math.abs(+wide.error_after) <= 2);
    facts[3] = ['向量絕對差', m(Math.abs(+wide.error_after))];
    action = '向量重算已在 2 m 內，保留分幅，不依光柵單獨改寬。';
  }
  stages[0].rows.push({
    ...baseSection(r),
    id: 'w-' + r.id,
    ref: '#' + r.id,
    score: Math.abs(+r.delta),
    value: (+r.delta > 0 ? '寬 ' : '窄 ') + m(Math.abs(+r.delta)),
    group: widthLabels[r.group],
    matched: matchedIds.has(r.id),
    roadId: r.osmId || undefined,
    facts,
    action,
    related: side?.map((t) => 's-' + r.id + '-' + t.direction),
  });
}
for (const r of walls) {
  assert(measurements.has(+r.id) && r.newCategory === 'same' && Math.abs(+r.faceDiff) > 2 && Math.abs(+r.gapDiff) < 1);
  const w = byWidth.get(r.id);
  stages[1].rows.push({
    ...baseSection(r),
    owner: r.newSource,
    id: 's-' + r.id + '-' + r.direction,
    ref: '#' + r.id + ' ' + direction(r),
    score: Math.abs(+r.faceDiff),
    value: m(Math.abs(+r.faceDiff)),
    group: wallLabels[r.driver],
    facts: [
      ['牆面絕對差', m(Math.abs(+r.faceDiff))],
      ['街緣絕對差', m(Math.abs(+r.edgeDiff))],
      ['遊戲間距', m(r.gameGap)],
      ['市府間距', m(r.refGap)],
    ],
    action:
      '來源建物 ' +
      r.newSource +
      '。' +
      (w ? '先聯查同斷面街寬，避免單側改動壓縮另一側。' : '比對兩側街緣和同源牆線後，再評估是否調整道路位置。'),
    related: w ? ['w-' + r.id] : undefined,
  });
}
const obstacles = Map.groupBy(bays, (r) => r.obstacleBuildings.split(' ')[0]);
for (const r of bays) {
  const doc = plans.get(r.building + '/' + r.bay);
  const hits = r.obstacleBuildings.split(/\s+/);
  assert(doc && hits.includes(String(doc.id)) && r.firstObstacle === 'neighbor');
  const road = byOsm.get(r.roadId);
  assert(road?.length && new Set(road.map((a) => a.name)).size === 1);
  const [group, action] = entranceStatus[doc.status];
  const shared = obstacles.get(hits[0]).length;
  stages[2].rows.push({
    owner: r.building,
    id: 'b-' + r.building + '-' + r.bay,
    name: road[0].name || '無名路',
    x: +r.x,
    z: +r.z,
    ref: r.building + ' · ' + r.bay + ' 號開間',
    group,
    value: '共 ' + shared + ' 開間',
    score: shared,
    facts: [
      ['門廊深度', m(r.depthM)],
      ['整戶開間', r.bays],
      ['道路編號', r.roadId],
      ['首筆遮擋', hits[0]],
    ],
    action: action + (hits.length > 1 ? ' 同時命中 ' + hits.slice(1).join('、') + '。' : ''),
    obstacles: hits,
  });
}
for (const r of ramps) {
  const routes = byOsm.get(r.osmId);
  assert.equal(routes?.length, 1);
  const line = routes[0].pts.map((v) => v / 10);
  assert(Math.hypot(line[0] - r.startX, line[1] - r.startZ) < 0.11);
  assert(Math.hypot(line.at(-2) - r.endX, line.at(-1) - r.endZ) < 0.11);
  stages[3].rows.push({
    id: 'r-' + r.osmId,
    name: r.name || '無名匝道',
    x: line[0],
    z: line[1],
    line,
    ref: 'OSM ' + r.osmId,
    group: rampLabels[r.category],
    score: +r.lengthM,
    value: Math.round(+r.lengthM) + ' m',
    facts: [
      ['路段長度', m(r.lengthM)],
      ['圖面寬度', m(r.width)],
      ['最大坡度', (+r.peakGradePct).toFixed(2) + '%'],
      ['高架資料', r.raised === 'true' ? '有' : '無'],
    ],
    action: rejected[r.osmId] ?? r.advice,
  });
}
const ids = new Set(stages.flatMap((t) => t.rows.map((r) => r.id)));
for (const t of stages) {
  t.rows.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id, 'en'));
  for (const r of t.rows) {
    assert(
      r.group &&
        r.action &&
        Number.isFinite(r.score + r.x + r.z) &&
        r.facts.every((p) => p[1] && !p[1].includes('NaN')),
      r.id,
    );
    assert(r.related?.every((id) => ids.has(id)) ?? true, r.id);
  }
}
assert.equal(
  ids.size,
  stages.reduce((s, t) => s + t.rows.length, 0),
);
assert.deepEqual(
  stages.map((t) => t.rows.length),
  latest ? [528, 194, 225, 126] : [531, 196, 226, 127],
);
assert.equal(paired.length, latest ? 26 : 29);
const counts = (rows, key) =>
  Object.fromEntries(
    [...Map.groupBy(rows, (r) => r[key])]
      .map(([k, r]) => [k, r.length])
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en')),
  );
// 圖中的道路取自鎖定的骨架，忽略停用段，再把目標匝道單獨疊上。保留原分米精度。
const inactive = new Set(ramps.map((r) => +r.osmId));
const colorClass = (r) =>
  ['trunk', 'motorway'].includes(r.highway) ? 2 : ['primary', 'secondary'].includes(r.highway) ? 1 : 0;
const lines = roads.filter((r) => !inactive.has(r.osmId)).map((r) => [colorClass(r), r.pts]);
const shopIds = new Set(stages[2].rows.flatMap((r) => [r.owner, ...r.obstacles]));
const wallIds = new Set(stages[1].rows.map((r) => r.owner));
// 地圖畫的是中站法線。直接使用實測的左右街緣，不能平分三站中位數，也不能把未命中誤當零。
const transects = {};
for (const row of csv('sections/spacing.csv')) {
  if (!byWidth.has(row.id) && !byWall.has(row.id)) continue;
  const r = measurements.get(+row.id);
  const t = transects[row.id] ??= { x:+row.x, z:+row.z, heading:r.heading };
  assert(Math.hypot(t.x-r.x,t.z-r.z)<0.01 && t.x===+row.x && t.z===+row.z);
  assert(['left','right'].includes(row.direction) && !t[row.direction]);
  assert(row.refEdge && row.gameEdge && Number.isFinite(+row.refEdge + +row.gameEdge));
  t[row.direction]={ref:+row.refEdge,game:+row.gameEdge,building:row.gameId||undefined};
  if (row.gameId) wallIds.add(row.gameId);
}
for(const t of Object.values(transects)){
  assert(t.left && t.right);
  for(const key of ['ref','game']) assert(t.left[key]+t.right[key]>0);
}
assert.equal(Object.keys(transects).length, latest ? 695 : 697);
const footprints = {};
const append = (id, rings) => (footprints[id] ??= []).push(rings);
const tilesHash = createHash('sha256');
for (const tile of tiles) {
  const raw = readFileSync('public/map/range-a/tiles/' + tile + '.json');
  tilesHash.update(tile + '|').update(raw);
  for (const b of JSON.parse(raw).buildings) {
    // 店面檢查採實體 ID。斷面沿用 building-retention 的市府分片、OSM、填補建物三種來源。
    const owner = String(b.id);
    const source = b.g ? String(b.id < 0 ? Math.floor(-b.id / 1024) : b.id) : (b.f ? 'fill-' : 'osm-') + b.id;
    if (shopIds.has(owner)) append(owner, b.rings);
    if (wallIds.has(source) && (source !== owner || !shopIds.has(owner))) append(source, b.rings);
  }
}
for (const id of new Set([...shopIds, ...wallIds])) assert(footprints[id]?.length, '找不到對應建物 ' + id);
const context = { bounds: meta.bounds, lines, footprints, transects };
const summary = {
  transects: Object.keys(transects).length,
  outlines: Object.keys(footprints).length,
  tilesSha256: tilesHash.digest('hex'),
  builtAt: meta.builtAt,
  hashes,
  counts: stages.map((t) => ({ id: t.id, unit: t.unit, n: t.rows.length, groups: counts(t.rows, 'group') })),
  widthDistricts: counts(widths, 'district'),
  commonSections: paired.length,
  matchedSections: matchedIds.size,
  matchedRoads: new Set(matched.map((r) => r.osmId)).size,
  matchedAndMasked: paired
    .filter((id) => matchedIds.has(id))
    .map(Number)
    .sort((a, b) => a - b),
  commonSides: stages[1].rows.filter((r) => r.related).length,
  independentSections: new Set([...byWall.keys(), ...byWidth.keys()]).size,
  entryHosts: new Set(bays.map((r) => r.building)).size,
  entryRoads: new Set(bays.map((r) => r.roadId)).size,
  firstObstacles: obstacles.size,
  uniqueObstacleIds: new Set(stages[2].rows.flatMap((r) => r.obstacles)).size,
  multipleObstacles: stages[2].rows.filter((r) => r.obstacles.length > 1).length,
  interchanges: counts(ramps, 'name'),
};
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'remaining.js'),
  '// Generated by tools/research/remaining-10.mjs. © OpenStreetMap contributors, ODbL.\nconst remaining = ' +
    JSON.stringify({ stages, context }).replaceAll('<', '\\u003c') +
    ';\n',
);
writeFileSync(join(out, 'remaining-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log({
  units: summary.counts.map((r) => r.n),
  common: summary.commonSections,
  distinct: summary.independentSections,
  hosts: summary.entryHosts,
});
