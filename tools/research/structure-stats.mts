// 臺中市建物圖「房屋結構」(B1C)統計：結構 × 型態、樓層、遊戲細分類、風格區。
// 用法：npx tsx tools/research/structure-stats.mts [點位輸出.json]（約 5 秒；只讀，不改地圖）
import { writeFileSync } from 'node:fs';
import { GOV_MIN_AREA, govKind, readGovBuildings } from '../map-build/lib/gov-buildings';
import { districtAt, DISTRICT } from '../../src/world/gen/district';

const E0 = 215452, N0 = 2673449; // 遊戲原點（TM2）
const STRUCT: Record<string, string> = { 1: '木造', 2: '磚造', 3: '鐵架', 4: 'RC', 5: '其他' };
const zoneName = new Map(Object.entries(DISTRICT).map(([k, v]) => [v as number, k]));
const area = (r: [number, number][]) => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const rows = readGovBuildings('data/gov/buildings/shp/01-SHP/b114', [E0 - 4100, N0 - 4000, E0 + 8650, N0 + 4000])
  .filter((b) => area(b.parts[0]) >= GOV_MIN_AREA)
  .map((b) => {
    const r = b.parts[0], x = r.reduce((s, p) => s + p[0], 0) / r.length - E0, z = N0 - r.reduce((s, p) => s + p[1], 0) / r.length;
    const d = districtAt([x, z]);
    return { x, z, floors: b.floors, type: b.type, struct: b.struct, kind: govKind(b).kind, zone: d ? zoneName.get(d.zone.id)! : 'general' };
  });
const table = (title: string, key: (b: (typeof rows)[number]) => string) => {
  const t: Record<string, Record<string, number>> = {};
  for (const b of rows) {
    const e = (t[key(b)] ??= { 合計: 0 }), s = STRUCT[b.struct] ?? '未定義';
    e.合計++;
    e[s] = (e[s] ?? 0) + 1;
  }
  console.log(title);
  console.table(t);
};
table('全部', () => '全部');
table('房屋型態（1 獨戶 2 雙併 3 連棟透天 4 連棟公寓 5 獨棟公寓 6 大廈）', (b) => b.type || '未標');
table('樓層', (b) => (b.floors >= 6 ? '6+' : String(b.floors)));
table('遊戲細分類（1 透天 2 公寓大樓 6 低矮）', (b) => String(b.kind));
table('風格區', (b) => b.zone);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(rows.map((b) => [Math.round(b.x), Math.round(b.z), Number(b.struct) || 0, b.floors, b.kind])));
