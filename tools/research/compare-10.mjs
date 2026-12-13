// node tools/research/compare-10.mjs [輸出 catalog.js]
// 用各階段封存的實際機位與量測製作離線目錄。顯示時只讀同資料夾，無外部圖資。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { sections } from './section-candidates.mjs';
import { sectionBaselines } from './section-baselines.mjs';

const dir = 'docs/qa/taichung-10-2026-12-13';
const read = (file) => readFileSync(file, 'utf8');
const json = (file) => JSON.parse(read(dir + '/' + file + '.json'));
const index = readFileSync('public/map/range-a/index.json');
assert.equal(createHash('sha256').update(index).digest('hex'), json('land/land-inventory').sha256.index);
const { meta, roads } = JSON.parse(index);
const previous = sections(read(sectionBaselines['9A'].path + '/current.csv'));
const current = sections(read(dir + '/sections/current.csv'));
const candidates = json('access/passage-review').filter((r) => r.status === 'candidate');
const groups = [
  {
    code: '10A',
    from: '9E',
    dir: 'sections',
    title: '道路尺度',
    hint: '街寬含人行道、路緣與分隔設施。街寬及中軸偏移按三站量測，偏移以絕對值顯示。',
  },
  {
    code: '10B',
    from: '10A',
    dir: 'access',
    title: '騎樓入口',
    hint: '通道按遊戲內的牆體與店面位置推估。數字統計該棟附屬建物，照片可能只含其中幾個開間。',
  },
  {
    code: '10C',
    from: '10B',
    dir: 'ramps',
    title: '高架匝道',
    hint: '在原道路位置與地形上重建可通行的連接。匝道線形及高度含遊戲推估。',
  },
  {
    code: '10D',
    from: '10C',
    dir: 'land',
    title: '建物腹地',
    hint: '建物只合併核對過的重合外殼。底色依 OSM 用途範圍裁切，材質及田畦方向取自美術推估。',
  },
  {
    code: '10E',
    from: '10D',
    dir: 'final/median',
    title: '橋下標線',
    hint: '此處匝道高程由遊戲推估。島頭外擴 0.5 m、向上保留 3.5 m，檢查橋板、支撐和飾板是否進入這個範圍。',
  },
];
const median = {
  'median-day': ['福貴路', '橋下日景', '看向正前方分隔島的起點，黑黃導引線已恢復。上方匝道與兩側車道的位置不變。'],
  'median-night': ['福貴路', '夜間辨識', '夜間從同一位置查看分隔島的黑黃標示。標示在橋下陰影中仍較暗。'],
  'median-close': ['福貴路', '島頭近景', '比較寬 2.42 m 的分隔島端點。三道黃色折線及反光片落在白色外框內。'],
  'median-over': ['福貴路', '高架俯視', '上方是潭子交流道的引道。俯視時匝道緊鄰地面島頭，橋下仍有足夠空間繪製標示。'],
};
const ramps = {
  chongde: ['崇德交流道', '高架全景', '沿外側觀察匝道、橋面和橋下街道的相對高度。'],
  'chongde-split': ['崇德交流道', '主線分流', '沿分流口往前看，對照原護欄位置、可駛入的橋面和端頭。'],
  'chongde-east': ['崇德交流道', '東側銜接', '查看支線接回主線時，外側邊線與護欄如何收尾。'],
  songzhu: ['松竹交流道', '立體交會', '比較上下層道路交會處。軍福十五路上方淨空不足的試調路線仍關閉。'],
  'songzhu-ramp': ['松竹交流道', '引道', '沿引道對照斜坡、鄰近車道與護欄位置。'],
  'songzhu-night': ['松竹交流道', '夜間標線', '光線變弱時，查看邊線能否一路辨識到銜接處。'],
  tanzi: ['潭子交流道', '匝道銜接', '查看主線和上下匝道相接的位置，特別留意護欄開口。'],
  taiping: ['太平交流道', '高架全景', '同一地形角度下比較主線與引道銜接，仍會干涉地面車道的支線保留關閉。'],
  'taiping-entry': ['太平交流道', '入口近景', '從接近車行的高度比較進入引道時的鋪面與邊線。'],
  beitun: ['北屯二交流道', '匯入段', '查看側向匝道進入高架的坡度與橋面寬度變化。'],
  xitun1: ['西屯一交流道', '橋面轉接', '沿曲線比較主線外緣與分支承接。'],
  xitun2: ['西屯二交流道', '分合流', '查看支線和主線之間的接合鋪面。合流位置因配合可駛入的開口而有局部調整。'],
  xitun3: ['西屯三交流道', '既有路線', '這裡在前版已可通行。確認原有路線的銜接與邊線仍然連續。'],
  'xitun-divider': ['西屯三交流道', '護欄端頭', '比較端頭的黑黃導引、護欄收尾和開口內側多餘的白線。'],
  'chongde-divider': ['崇德交流道', '護欄端頭', '留意橋面漸寬處的黑黃端頭，以及護欄開口和車道之間的距離。'],
};
const land = {
  minquan: ['民權路', '騎樓正面', '兩戶重合建物沿用已存在的門廊。白天捲門位在廊下後牆，入口前方保留完整柱位。'],
  'minquan-angle': ['民權路', '柱位側視', '沿人行道看入廊下，確認 1.75 m 深的凹入空間與側牆。'],
  'minquan-night': ['民權路', '夜間店面', '原本實牆與店面互相遮擋。兩處開口修正後，後牆和櫥窗仍有照明。'],
  'minquan-roofs': ['民權路', '屋頂俯視', '從上方對照門廊所在街屋，確認原建物外框及街道仍在。'],
  mingde: ['大德巷 93 弄附近', '異高街屋', '同一基座上的 9.6 m 與 12.8 m 外殼重合。保留高樓外觀，兩份原碰撞皆在。'],
  'side-by-side': ['重慶路附近', '相鄰店面', '相連兩戶的高低兩份外框重合。比較立面、窗格和屋頂，兩戶仍各有開間。'],
  'low-houses': ['太平路 141 巷附近', '低矮屋頂', '兩組高度只差 0.3 m 的重合屋頂各保留較高一份。'],
  upper: ['福星北三街附近', '街廓轉角', '比較轉角較高的 16 m 建物與原本重合的 12.8 m 立面。'],
  'taiyuan-lot': ['太原停車場', '地面停車場', '比較停車範圍、既有車道與鄰近重劃區。鋪面沿用地長邊排列，未推算車格。'],
  'taiyuan-entry': ['太原停車場', '鋪面近景', '從和順路附近看入停車場，對照灰底與新鋪面之間的界線。'],
  yuxian: ['育賢停車場', '停車場俯視', '新鋪面以地面停車場的註記範圍為界，保留周圍建物與街道。'],
  campus: ['逢甲大學', '校園腹地', '暖灰色地面襯出校舍前的留白。既有球場、綠地與道路保留原有顏色。'],
  shuinan: ['中國醫藥大學', '水湳校區', '比較校園範圍與周邊空地。圖中沒有資料的建物仍保留空白。'],
  university: ['勤益科技大學', '校園俯瞰', '查看球場、水體、建物和校園空間的層次，底色不會覆蓋原有設施。'],
  orchard: ['大坑一帶', '果園紋理', '依果園地塊的方向排列植被紋理，坡地仍貼合遊戲地形。'],
  field: ['新民巷附近', '農地與水道', '從高架旁對照農地邊界。既有水道與道路優先呈現。'],
  rice: ['西屯農地', '稻田俯瞰', '同一塊田跨過遊戲分格時維持相同方向，相鄰田區可各自轉向。'],
  'rice-drive': ['西屯農地', '近地視角', '對照地面起伏和近景稻田紋理。遠方細線會淡出，減少移動時的閃爍。'],
  industry: ['漢翔東路附近', '廠區', '廠房、內部空間及原有車道的相對位置不變，工業用地用冷灰色區分。'],
  xinxing: ['新興重劃區', '道路與工地', '工地底色取自地圖快照中的用途，地面車道、水道與既有建物仍在上層。'],
  'north-lot': ['經貿路一段附近', '停車場與街緣', '對照停車用地和公共道路的明度差。沒有依照片推測車格或入口。'],
  dakeng: ['大坑經補庫', '平面停車場', '比較停車範圍的轉角、臨路側和後方球場。'],
};
function describe(group, id, night) {
  if (group === 'sections') {
    const k = Number(id.split('-')[0]),
      a = previous.get(k),
      b = current.get(k);
    assert(a && b && a.gov_span === b.gov_span);
    const c = Math.abs(a.centre_delta),
      d = Math.abs(b.centre_delta);
    const street =
      a.street_span === b.street_span
        ? '街寬維持 ' + a.street_span + ' m'
        : '街寬從 ' + a.street_span + ' m 調整至 ' + b.street_span + ' m';
    const centre =
      c === d ? '中軸偏移維持 ' + c + ' m' : '中軸偏移由 ' + c + ' m ' + (c > d ? '縮至 ' : '增至 ') + d + ' m';
    return [
      b.road,
      id.endsWith('over') ? '俯瞰' : '車行視角',
      street +
        '，市府圖面為 ' +
        b.gov_span +
        ' m。' +
        centre +
        '。' +
        (k === 5238 ? '此段按空間位置配對，只改街寬。' : ''),
      b.district,
      k,
    ];
  }
  if (group === 'access') {
    const rows = candidates.filter((r) => r.id === parseInt(id));
    assert(rows.length);
    const shops = new Set(rows.map((r) => r.host)).size;
    return [
      rows[0].name,
      night ? '夜間招牌' : '店面入口',
      '同一棟附屬物前的 ' +
        shops +
        ' 戶店家共恢復 ' +
        rows.length +
        ' 處正面通道。' +
        (night ? '比較夜間橫招位置與廊下燈光。' : '留意實牆改為 1.36 m 寬的開口，兩側支撐仍保留。'),
    ];
  }
  return { ramps, land, 'final/median': median }[group][id];
}
const ids = new Set();
for (const g of groups) {
  const before = json(g.dir + '/before/capture'),
    after = json(g.dir + '/after/capture');
  assert.deepEqual([...before.errors, ...after.errors], []);
  assert.equal(before.results.length, after.results.length);
  g.shots = after.results.map((r, i) => {
    const { name: id, view, night } = r,
      a = before.results[i];
    assert(!ids.has(id));
    ids.add(id);
    assert.deepEqual([id, view, night], [a.name, a.view, a.night]);
    const [name, mode, note, area, section] = describe(g.dir, id, night);
    const [x, z] = [view.x, view.z].map(Math.round);
    return { id, name, mode, note, area, section, x, z, night };
  });
}
assert.equal(ids.size, 79);
const streets = roads
  .filter((r) => ['primary', 'secondary', 'trunk', 'motorway'].includes(r.highway))
  .map((r) => [['trunk', 'motorway'].includes(r.highway) ? 1 : 0, r.pts.map((v) => Math.round(v / 10))]);
const data = JSON.stringify({ groups, streets, bounds: meta.bounds }).replaceAll('<', '\\u003c');
writeFileSync(
  process.argv[2] ?? dir + '/catalog.js',
  '// © OpenStreetMap contributors, ODbL. Generated by tools/research/compare-10.mjs\nconst inspection = ' +
    data +
    ';\n',
);
