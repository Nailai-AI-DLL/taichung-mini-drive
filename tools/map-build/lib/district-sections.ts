// 臺中市 R0002、R0003 與 9A 三站斷面比對。逐段證據見 10A 的 district.csv。
// 起訖和 via 沿 OSM 方向，單位為分米。before / after 是柏油全寬與單側步道寬（公尺）。
// 路名不一致時只套用通過獨立形狀與淨空檢查的路幅，不改原路名、路軸或單行方向。
import type { Profile } from './section-profiles';

export const districtSections: Profile[] = [
  {
    osmId: 271086443, name: '綠川西街', refs: [1206], start: [23038, 31412], end: [23324, 31099],
    before: [8, 1.5], after: [6.0, 1.5], oneway: true,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 105618140, name: '柳川東路三段', refs: [1376], start: [17274, 26552], end: [17664, 25964],
    before: [12, 4], after: [12, 4], shift: -3.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [17493, 26273] },
  },
  {
    osmId: 105618140, name: '柳川東路三段', refs: [1404], start: [16341, 27314], end: [16598, 27164],
    before: [12, 4], after: [12, 4], shift: -1.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [16549, 27193] },
  },
  {
    osmId: 105618140, name: '柳川東路三段', refs: [1411], start: [16755, 27058], end: [17077, 26758],
    before: [12, 4], after: [12, 4], shift: -2.4,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1103046553, name: '陜西東四街', refs: [1701], start: [10784, -2205], end: [10792, -2827],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 260743652, name: '華中街', refs: [1718], start: [12260, 8368], end: [12262, 7613],
    before: [7, 1.5], after: [7, 1.5], shift: -0.9,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 232654945, name: '陝西路', refs: [1868], start: [8458, -1548], end: [8458, -2218],
    before: [10, 2.5], after: [10, 2.5], shift: -2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 241891277, name: '武昌路', refs: [1875], start: [7368, -3029], end: [7896, -3024],
    before: [7, 2.5], after: [6.0, 1.0], shift: -1.2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 232654945, name: '陝西路', refs: [1880], start: [8460, -3607], end: [8456, -4151],
    before: [10, 2.5], after: [10, 2.5], shift: -3.2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 241891277, name: '武昌路', refs: [2289], start: [6530, -3029], end: [7368, -3029],
    before: [7, 2.5], after: [6.0, 1.0], shift: -1.1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 590315753, name: '學士路', refs: [2964], start: [21291, 7685], end: [21291, 8601],
    before: [12, 4], after: [12, 4], shift: 1,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1073276739, name: '漢口路三段', refs: [2973], start: [12371, -966], end: [13332, -987],
    before: [12, 4], after: [12, 4], shift: 1.1,
    source: { highway: 'tertiary', lanes: 2, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 261805670, name: '華信街', refs: [3129], start: [14435, 3939], end: [14319, 4628],
    before: [8, 1.5], after: [8, 1.5], shift: 1.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1049272033, name: '興進路', refs: [3188], start: [38934, 11563], end: [37932, 11568],
    before: [10, 2.5], after: [8.0, 2.5], oneway: true,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1090042094, name: '益華街16巷', refs: [3342], start: [29421, 8263], end: [29904, 8263],
    before: [6, 0], after: [6, 0], shift: -1.5,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 591413673, name: '華美街', refs: [3446], start: [3451, 5537], end: [3146, 5103],
    before: [7, 2.5], after: [6.0, 1.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 1222570138, name: '永興街298巷1弄', refs: [3530], start: [23590, -753], end: [23400, -138],
    before: [6, 0], after: [6, 0], shift: 1,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 442040928, name: '中清路一段437巷', refs: [3646], start: [12965, 1704], end: [13527, 1719],
    before: [6, 0], after: [6, 0], shift: -1.5,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 643564007, name: '崇德五路', refs: [4490], start: [25713, -14496], end: [26258, -14454],
    before: [7, 2.5], after: [8.5, 3.25],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 398722428, name: '熱河路三段93巷', refs: [4494], start: [27405, -11852], end: [27462, -12365],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 397130436, name: '中清東二街', refs: [4667], start: [14371, -11760], end: [13963, -12490],
    before: [8, 0], after: [5.0, 0],
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 484887762, name: '陳平一街36巷', refs: [4703], start: [8211, -19806], end: [8789, -20179],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 398722425, name: '旅順路一段', refs: [4877], start: [18779, -10303], end: [17916, -10410],
    before: [8, 2.5], after: [8, 2.5], shift: -1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 584342651, name: '平德路62巷33弄', refs: [4901], start: [12566, -19706], end: [12795, -19329],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 242721561, name: '青島路四段', refs: [5124], start: [27556, -2352], end: [28410, -2239],
    before: [7, 2.5], after: [7, 2.5], shift: 1.1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 260744374, name: '文昌東四街', refs: [5135], start: [22644, -4093], end: [22678, -4695],
    before: [7, 2.5], after: [7, 2.5], shift: -1.1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 408291172, name: '陳平路10巷', refs: [5238], start: [6407, -19623], end: [5982, -20337],
    before: [7, 2.5], after: [7, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 584900228, name: '新興路8巷', refs: [5309], start: [970, -30665], end: [1310, -29974],
    before: [7, 2.5], after: [5.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 311892802, name: '三甲東街', refs: [5602], start: [55932, -5341], end: [56805, -5333],
    before: [7, 2.5], after: [7, 2.5], shift: 0.7,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1155680132, name: '北屯路471巷', refs: [5708], start: [42169, -19973], end: [41608, -19537],
    before: [7, 2.5], after: [8.5, 2.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 341121307, name: '衛道路', refs: [5843], start: [31478, 4495], end: [30889, 4375],
    before: [6, 0], after: [6, 2.5],
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 444762621, name: '和福路', refs: [5891], start: [63557, -10390], end: [62775, -10374],
    before: [8, 2.5], after: [8, 3.25], shift: 0.9,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 310789191, name: '東山路一段367-18巷', refs: [5905], start: [65794, -11143], end: [65757, -12018],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 444764776, name: '', refs: [6150], start: [60129, -20287], end: [60443, -20290],
    before: [8, 0], after: [6.0, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 305422731, name: '軍福九路', refs: [6178], start: [67646, -3495], end: [66549, -3618],
    before: [7, 1.5], after: [10, 5.0], shift: 0.9,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 202795198, name: '建和路二段', refs: [6244], start: [65598, -3004], end: [65600, -3740],
    before: [7, 1.5], after: [10, 5.0], shift: -1.4,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 180074786, name: '景賢八路', refs: [6289], start: [50566, -1268], end: [50536, 81],
    before: [7, 2.5], after: [10, 5], shift: 0.4,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 180074786, name: '景賢八路', refs: [6309], start: [50611, -2078], end: [50566, -1268],
    before: [7, 2.5], after: [10, 5.0], shift: 1.0,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 337287729, name: '旱溪西路三段', refs: [6559], start: [45331, -4425], end: [45437, -3974],
    before: [10, 2.5], after: [10, 2.5], shift: -2.9,
    source: { highway: 'unclassified', lanes: 2, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 305422731, name: '軍福九路', refs: [6812], start: [68443, -3389], end: [67646, -3495],
    before: [7, 1.5], after: [10, 5.0], shift: 2.7,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 444823965, name: '敦化路406巷23弄', refs: [6820], start: [8460, -25136], end: [8793, -25325],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 375388131, name: '修齊街36巷', refs: [6994], start: [35293, -14364], end: [34708, -14386],
    before: [7, 2.5], after: [6.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 443606632, name: '大德巷', refs: [7109], start: [1729, -19262], end: [2136, -19212],
    before: [7, 2.5], after: [5.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 598984999, name: '雷中街47巷', refs: [7251], start: [8947, -18484], end: [9474, -18293],
    before: [7, 2.5], after: [7, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 235989407, name: '北平路三段', refs: [7325], start: [21814, -5632], end: [21309, -5656],
    before: [7, 2.5], after: [7, 2.5], shift: -1.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 313816486, name: '中清路二段362巷21弄', refs: [7566], start: [8701, -15216], end: [8262, -15848],
    before: [7, 2.5], after: [7, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 444921288, name: '同榮路9巷', refs: [7600], start: [2000, -32493], end: [2398, -31911],
    before: [7, 2.5], after: [6.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 407967866, name: '中清路二段ˋ479巷57弄', refs: [7741], start: [7205, -15708], end: [6663, -15101],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [7008, -15513] },
  },
  {
    osmId: 359872237, name: '九龍街19巷', refs: [7871], start: [36066, 920], end: [35417, 601],
    before: [7, 2.5], after: [6.0, 1.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 359871822, name: '遼寧路一段606巷', refs: [7920], start: [36961, -17514], end: [37969, -17564],
    before: [7, 2.5], after: [5.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 444763771, name: '松竹路二段74巷12弄', refs: [7928], start: [40933, -19159], end: [40636, -19535],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 258454422, name: '北華街', refs: [8240], start: [34166, 3939], end: [33788, 4084],
    before: [8, 1.5], after: [8, 1.5], shift: 1.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 315181924, name: '東山路一段218巷6之7弄', refs: [8283], start: [55441, -7558], end: [55930, -7539],
    before: [7, 2.5], after: [6.0, 1.0], shift: -0.7,
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 1155680132, name: '北屯路471巷', refs: [8481], start: [42757, -20430], end: [42169, -19973],
    before: [7, 2.5], after: [8.5, 3],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 785601087, name: '遼寧路二段10巷', refs: [8538], start: [37537, -19488], end: [36879, -19536],
    before: [6, 0], after: [6, 0], shift: 0.9,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 495675113, name: '松竹路二段306巷', refs: [8540], start: [32798, -20140], end: [32806, -19589],
    before: [7, 0], after: [5.0, 0], shift: 1.0,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [32806, -19808] },
  },
  {
    osmId: 315181924, name: '東山路一段218巷6之7弄', refs: [8627], start: [55930, -7539], end: [56842, -7532],
    before: [7, 2.5], after: [6.0, 1.0], shift: -0.9,
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 444764480, name: '軍和街389巷', refs: [8835], start: [64247, -12332], end: [64775, -12387],
    before: [5, 1.5], after: [5, 1.5], shift: -0.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [64570, -12355] },
  },
  {
    osmId: 341721304, name: '廍子巷25弄', refs: [8904], start: [75895, -1902], end: [76217, -2310],
    before: [4.5, 0], after: [6.5, 1.75], shift: -1.5,
    source: { highway: 'service', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 315181924, name: '東山路一段218巷6之7弄', refs: [11218], start: [56842, -7532], end: [58090, -7518],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 305422731, name: '軍福九路', refs: [11249], start: [66320, -3651], end: [65600, -3740],
    before: [7, 1.5], after: [10, 5.0], shift: -1.1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 331796782, name: '旅順路二段', refs: [11358], start: [38292, -7634], end: [37768, -7791],
    before: [10, 2.5], after: [6.0, 2.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [37953, -7730] },
  },
  {
    osmId: 180074786, name: '景賢八路', refs: [11396], start: [50536, 81], end: [50515, 740],
    before: [7, 2.5], after: [10, 5.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 202795198, name: '建和路二段', refs: [11430], start: [65550, -1507], end: [65588, -2291],
    before: [7, 1.5], after: [10, 4.75], shift: 1.9,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [65563, -1936] },
  },
  {
    osmId: 202795198, name: '建和路二段', refs: [11442], start: [65588, -2291], end: [65598, -3004],
    before: [7, 1.5], after: [10, 4.75],
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 472062097, name: '東山路一段', refs: [11567], start: [61166, -10849], end: [61820, -10887],
    before: [12, 4], after: [12, 4], shift: 1,
    source: { highway: 'secondary', lanes: 2, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 443157152, name: '中清路二段742巷2弄', refs: [12030], start: [4911, -21159], end: [5168, -20659],
    before: [7, 2.5], after: [5.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 444827111, name: '大德巷65弄', refs: [12064], start: [2471, -18785], end: [1252, -18955],
    before: [7, 2.5], after: [5.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 634773683, name: '文昌街', refs: [14287], start: [-24188, 30496], end: [-24719, 30334],
    before: [10, 2.5], after: [6.0, 2.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [-24408, 30429] },
  },
  {
    osmId: 1155144320, name: '文昌街225巷', refs: [14295], start: [-24937, 31011], end: [-25070, 31423],
    before: [5, 1.5], after: [5, 1.5], shift: 1.3,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 477742073, name: '永春東六路', refs: [14669], start: [-25590, 31228], end: [-25260, 30169],
    before: [10, 2.5], after: [7.0, 2.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 282879264, name: '', refs: [14974], start: [-23389, 28820], end: [-23908, 28449],
    before: [8, 0], after: [8, 1.5],
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 372958584, name: '大聖街427巷', refs: [14985], start: [-9560, 11037], end: [-9801, 11406],
    before: [6, 0], after: [6, 0], shift: 1.3,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 598930949, name: '大墩三街61巷', refs: [15078], start: [-11288, 29366], end: [-11290, 30037],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 614063817, name: '海德街', refs: [15091], start: [-14615, 33236], end: [-14638, 33913],
    before: [6, 0], after: [6, 1.5], shift: 1.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 650668562, name: '市政南二路', refs: [15341], start: [-24018, 11258], end: [-24997, 11294],
    before: [10, 2.5], after: [10, 2.5], shift: 0.7,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 599865087, name: '田心北二巷', refs: [15847], start: [-11240, 31637], end: [-11374, 32210],
    before: [7, 2.5], after: [5.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 258606008, name: '龍富十八路', refs: [17086], start: [-36578, 20940], end: [-35521, 20986],
    before: [7, 1.5], after: [10, 5.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 258606008, name: '龍富十八路', refs: [17090], start: [-35339, 20996], end: [-34572, 21024],
    before: [7, 1.5], after: [10, 5.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 258606018, name: '新生南巷', refs: [17096], start: [-37228, 23859], end: [-36474, 23882],
    before: [7, 2.5], after: [6.0, 2.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 628006508, name: '大墩路', refs: [17190], start: [-10383, 17755], end: [-10372, 18976],
    before: [12, 4], after: [12, 5.0],
    source: { highway: 'tertiary', lanes: 2, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 628006508, name: '大墩路', refs: [17215], start: [-10357, 20194], end: [-10352, 21284],
    before: [12, 4], after: [12, 5],
    source: { highway: 'tertiary', lanes: 2, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 628006508, name: '大墩路', refs: [17221], start: [-10372, 18976], end: [-10357, 20194],
    before: [12, 4], after: [12, 5],
    source: { highway: 'tertiary', lanes: 2, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 444907261, name: '龍富九路', refs: [17464], start: [-36505, 35040], end: [-35230, 34646],
    before: [10, 2.5], after: [7.0, 2.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1047234820, name: '大源路', refs: [45719], start: [66938, 21201], end: [66694, 21760],
    before: [8, 1.5], after: [8, 4.5], shift: 1.1,
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 463664657, name: '育德路', refs: [45976], start: [63272, 10345], end: [63419, 9598],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 485633502, name: '中山路三段2巷21弄', refs: [47283], start: [63175, 17302], end: [62922, 17322],
    before: [7, 2.5], after: [6.0, 1.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 204822414, name: '永平路一段', refs: [48075], start: [60775, 38617], end: [60422, 38454],
    before: [9, 2.5], after: [9, 3.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [60638, 38547] },
  },
  {
    osmId: 342678285, name: '宜昌東路90巷', refs: [48243], start: [59859, 30807], end: [60342, 30261],
    before: [11, 0], after: [5.0, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 617955292, name: '溪洲西路143巷', refs: [48305], start: [51752, 27888], end: [51638, 28382],
    before: [4, 0], after: [7.0, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [51713, 28121] },
  },
  {
    osmId: 1369175970, name: '', refs: [48620], start: [61347, 26506], end: [61393, 26023],
    before: [4.5, 0], after: [7.0, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 1047234820, name: '大源路', refs: [48763], start: [66694, 21760], end: [66561, 22223],
    before: [8, 1.5], after: [8, 4.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 342678268, name: '中山路三段一巷', refs: [48894], start: [63616, 20399], end: [62786, 20095],
    before: [7, 2.5], after: [6.0, 1.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [63308, 20297] },
  },
  {
    osmId: 306809454, name: '中山路二段388巷', refs: [48912], start: [68108, 17184], end: [68061, 16337],
    before: [5, 0], after: [5, 0], shift: 1.7,
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 364755828, name: '新吉路', refs: [48969], start: [61631, 15732], end: [62018, 15621],
    before: [7, 0], after: [7, 2.75],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 563078636, name: '長安十一街', refs: [49174], start: [69785, 14416], end: [69415, 14741],
    before: [5, 1.5], after: [5, 1.5], shift: 2.9,
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [69589, 14588] },
  },
  {
    osmId: 364752633, name: '樹德八街', refs: [49412], start: [52978, 11424], end: [53694, 11474],
    before: [5, 1.5], after: [5, 3.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 244529462, name: '大興二十二街', refs: [49416], start: [83552, 11327], end: [83642, 10840],
    before: [7, 2.5], after: [6.0, 0],
    source: { highway: 'unclassified', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 209000690, name: '長安路', refs: [49462], start: [74687, 10196], end: [73967, 10393],
    before: [5, 1.5], after: [5, 1.5], shift: -2.2,
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [74451, 10236] },
  },
  {
    osmId: 244529463, name: '大興十六街', refs: [49464], start: [78311, 10687], end: [78261, 10239],
    before: [4, 0], after: [6.0, 0],
    source: { highway: 'unclassified', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 216648140, name: '新福路', refs: [49842], start: [43968, 16891], end: [43989, 16115],
    before: [10, 2.5], after: [10, 4.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 106885786, name: '旱溪東路二段', refs: [50330], start: [41187, 19679], end: [41219, 19186],
    before: [12, 4], after: [10.0, 4], shift: -1.6,
    source: { highway: 'unclassified', lanes: 1, widthFrom: 'gov', via: [41203, 19399] },
  },
  {
    osmId: 316904611, name: '民族街13巷', refs: [50371], start: [53951, 13206], end: [53951, 13638],
    before: [9, 0], after: [7.0, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 441797499, name: '中山路一段151巷', refs: [50651], start: [72488, 29311], end: [72131, 29530],
    before: [4, 0], after: [7.0, 0], shift: -1.5,
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [72423, 29337, 72359, 29387, 72277, 29442] },
  },
  {
    osmId: 257127733, name: '長福路', refs: [64585], start: [43939, 27170], end: [44101, 27726],
    before: [7, 2.5], after: [8.5, 3.25], shift: 0.5,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 82257490, name: '自由路三段311巷', refs: [65004], start: [36061, 22286], end: [36058, 22791],
    before: [5, 0], after: [5, 2.25],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 292836035, name: '振興路', refs: [65195], start: [37719, 36477], end: [37238, 36511],
    before: [12, 4], after: [13.0, 5.5], shift: 2.2,
    source: { highway: 'secondary', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 659270288, name: '和平街228巷', refs: [65276], start: [29686, 34551], end: [29970, 35201],
    before: [8, 0], after: [5.0, 0],
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 300595469, name: '十甲東二街', refs: [65320], start: [48641, 20714], end: [49203, 20728],
    before: [6, 1.5], after: [6, 0], shift: -2.0,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [48950, 20713] },
  },
  {
    osmId: 323779847, name: '富貴街', refs: [65411], start: [36847, 18052], end: [35994, 18055],
    before: [7, 1.5], after: [7, 1.5], shift: -2.4,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 300595476, name: '東英九街', refs: [65482], start: [45117, 26494], end: [46720, 26507],
    before: [7, 1.5], after: [7, 2], shift: -0.7,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 257127733, name: '長福路', refs: [65531], start: [43547, 25891], end: [43744, 26533],
    before: [7, 2.5], after: [8.5, 2.75],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 257127733, name: '長福路', refs: [65724], start: [43744, 26533], end: [43939, 27170],
    before: [7, 2.5], after: [8.5, 2.75],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 82257490, name: '自由路三段311巷', refs: [65757], start: [36058, 22791], end: [36062, 23675],
    before: [5, 0], after: [5, 1.75],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 257127733, name: '長福路', refs: [65830], start: [43316, 25260], end: [43547, 25891],
    before: [7, 2.5], after: [8.5, 2.75], shift: 0.9,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [43454, 25555] },
  },
  {
    osmId: 224831376, name: '十甲東路', refs: [66053], start: [45870, 38444], end: [46130, 37750],
    before: [10, 2.5], after: [10, 2.5], shift: -1,
    source: { highway: 'unclassified', lanes: 1, widthFrom: 'gov', via: [46064, 37972] },
  },
  {
    osmId: 444770818, name: '興豐山莊', refs: [81546], start: [66802, -37772], end: [66691, -37032],
    before: [7, 2.5], after: [6.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 1146417779, name: '興豐山莊', refs: [82982], start: [67680, -39334], end: [68026, -39247],
    before: [7, 2.5], after: [6.0, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 680349418, name: '中興路', refs: [84499], start: [43303, -27404], end: [44790, -27373],
    before: [7, 0], after: [7, 1.25],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [43978, -27390, 44007, -27390, 44025, -27389] },
  },
  {
    osmId: 280239936, name: '和平路', refs: [84554], start: [38730, -32753], end: [38689, -33292],
    before: [5, 1.5], after: [5, 3.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 280239936, name: '和平路', refs: [84597], start: [38644, -31628], end: [38698, -32313],
    before: [5, 1.5], after: [5, 2.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [38675, -32032] },
  },
  {
    osmId: 280239936, name: '和平路', refs: [84607], start: [38689, -33292], end: [38647, -33675],
    before: [5, 1.5], after: [5, 1.5], shift: -1.1,
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 593010414, name: '五權八街', refs: [95467], start: [-800, 35120], end: [-812, 35838],
    before: [7, 2.5], after: [7, 0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [-806, 35458] },
  },
  {
    osmId: 575312696, name: '日興街', refs: [95694], start: [14897, 17524], end: [15520, 16878],
    before: [7, 1.5], after: [7, 1.5], shift: -1.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 592955209, name: '五權一街', refs: [96004], start: [2674, 29600], end: [3011, 29602],
    before: [7, 1.5], after: [10, 5.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 306342713, name: '五權三街', refs: [96357], start: [3015, 31058], end: [2678, 31058],
    before: [7, 1.5], after: [10, 5.0], shift: 0.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 592365237, name: '大忠南街', refs: [96456], start: [-5015, 32599], end: [-5014, 31421],
    before: [10, 2.5], after: [7.0, 2.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [-5014, 31974] },
  },
  {
    osmId: 60025760, name: '忠義街', refs: [96652], start: [951, 5977], end: [1292, 6183],
    before: [7, 2.5], after: [6, 2], shift: -1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 306342713, name: '五權三街', refs: [96744], start: [2533, 31055], end: [2149, 31056],
    before: [7, 1.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 162941191, name: '公舘路63巷', refs: [96764], start: [11192, 36428], end: [10529, 37110],
    before: [7, 2.5], after: [6.0, 1.0], shift: 2.5,
    source: { highway: 'unclassified', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 575161105, name: '柳川東路二段', refs: [96977], start: [4722, 35975], end: [5076, 35595],
    before: [15, 4], after: [15, 4], shift: -3.2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1424649407, name: '柳川西路二段', refs: [97280], start: [8498, 31186], end: [7632, 32092],
    before: [7, 2.5], after: [10, 4.5], shift: -0.9,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 339759627, name: '柳川西路二段', refs: [97310], start: [9854, 29727], end: [9471, 30151],
    before: [12, 4], after: [12, 4], shift: -3.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [9687, 29899, 9573, 30018] },
  },
  {
    osmId: 1050330273, name: '公舘路46巷', refs: [97533], start: [12684, 36291], end: [11908, 37099],
    before: [7, 2.5], after: [8.5, 3],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 30486136, name: '大隆路', refs: [97564], start: [-4475, 12353], end: [-5070, 12010],
    before: [12, 4], after: [12, 4], shift: -1.5,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 614519108, name: '大鵬路', refs: [97858], start: [8639, -13487], end: [8062, -13478],
    before: [12, 4], after: [12, 4], shift: 2.3,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [8245, -13481] },
  },
  {
    osmId: 104989823, name: '湳仔巷', refs: [98192], start: [-17366, -8580], end: [-16484, -8777],
    before: [7, 2.5], after: [6.0, 1.5],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 337516287, name: '大弘三街', refs: [98278], start: [-1392, 6128], end: [-1069, 5565],
    before: [5, 1.5], after: [5, 1.5], shift: -0.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 902150209, name: '逢甲路', refs: [98308], start: [-16188, -14099], end: [-15822, -14174],
    before: [7, 1.5], after: [9, 4.25],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [-16070, -14132, -15943, -14157] },
  },
  {
    osmId: 232362820, name: '大恩街', refs: [98335], start: [-11432, 8177], end: [-11916, 9008],
    before: [5, 1.5], after: [5, 2.5], shift: -2.1,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1576216495, name: '環河路', refs: [98343], start: [-23981, -113], end: [-25190, -935],
    before: [7, 2.5], after: [8.5, 2.75],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 615663505, name: '福上巷龍欣三弄', refs: [98537], start: [-7492, -10471], end: [-7483, -11209],
    before: [6, 0], after: [6, 0], shift: -1.3,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 258786157, name: '四川三街', refs: [98573], start: [-6949, 1598], end: [-6563, 955],
    before: [5, 1.5], after: [5, 1.5], shift: -1.5,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 104989823, name: '湳仔巷', refs: [98781], start: [-17297, -7950], end: [-17366, -8580],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 341123174, name: '甘州一街', refs: [98882], start: [-3589, 698], end: [-3925, 1302],
    before: [5, 1.5], after: [5, 1.5], shift: 0.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 1576216495, name: '環河路', refs: [99051], start: [-23358, 311], end: [-23981, -113],
    before: [7, 2.5], after: [8.5, 3.25], shift: 2.8,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 232626914, name: '成都路', refs: [99170], start: [-420, 377], end: [234, -15],
    before: [11, 2.5], after: [11, 2.5], shift: -0.7,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 104989823, name: '湳仔巷', refs: [99258], start: [-17233, -7415], end: [-17297, -7950],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 34942178, name: '西屯路二段297之8巷45弄', refs: [99305], start: [-18975, -12238], end: [-19405, -12548],
    before: [7, 2.5], after: [7, 0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 343695109, name: '龍洋巷', refs: [99387], start: [-36877, 5876], end: [-36551, 5300],
    before: [4.5, 0], after: [6.5, 1],
    source: { highway: 'service', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 631863278, name: '西屯路三段150之1巷', refs: [99556], start: [-37112, -22679], end: [-37433, -22096],
    before: [7, 2.5], after: [6.0, 2.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 101158242, name: '青海南街', refs: [99677], start: [-24879, -12168], end: [-25008, -11288],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 274933513, name: '福科二路101巷', refs: [99685], start: [-25705, -12301], end: [-24879, -12168],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 274933513, name: '福科二路101巷', refs: [99686], start: [-24879, -12168], end: [-24260, -12063],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 666846509, name: '龍門路', refs: [99886], start: [-25781, 2925], end: [-25241, 3230],
    before: [12, 2.5], after: [14, 5.25],
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 666846508, name: '龍門路', refs: [99889], start: [-26915, 2363], end: [-26250, 2660],
    before: [12, 2.5], after: [14, 5.25], shift: -1,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 230183328, name: '福安路', refs: [99894], start: [-38036, -17291], end: [-38383, -16662],
    before: [7, 2.5], after: [10, 5.0], shift: 1.2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 250567538, name: '福星路', refs: [100176], start: [-15124, -15407], end: [-15087, -14683],
    before: [12, 4], after: [12, 4], shift: 1.6,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [-15088, -14748] },
  },
  {
    osmId: 419455607, name: '凱旋七路', refs: [100303], start: [-9314, -17754], end: [-8825, -17759],
    before: [7, 1.5], after: [10, 5.0], shift: -1.0,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 313818714, name: '長安路二段', refs: [100503], start: [6196, -10374], end: [6041, -9877],
    before: [7, 0], after: [7, 0], shift: -2.4,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 104989828, name: '崇義街', refs: [100612], start: [-14279, -9436], end: [-13781, -8668],
    before: [8, 0], after: [8, 0], shift: 1.1,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 285774603, name: '上石南六巷', refs: [100615], start: [-16484, -8777], end: [-15742, -8951],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 258245654, name: '福雅路552巷', refs: [100742], start: [-27353, -37863], end: [-27878, -38027],
    before: [3, 0], after: [5.0, 0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 56138266, name: '何厝街', refs: [100906], start: [-5894, 4717], end: [-5461, 4507],
    before: [5, 1.5], after: [5, 1.5], shift: -2.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [-5787, 4647, -5613, 4552] },
  },
  {
    osmId: 232000652, name: '永昌二街', refs: [100921], start: [-2393, -4144], end: [-3502, -3353],
    before: [8, 0], after: [8, 0], shift: 2,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 584722807, name: '中康街', refs: [101037], start: [1662, -38015], end: [1333, -36931],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 260107786, name: '政和路', refs: [101363], start: [-17660, 11507], end: [-18333, 11127],
    before: [7, 1.5], after: [7, 3.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 336263360, name: '西墩北巷', refs: [101391], start: [-22859, -18237], end: [-22378, -18220],
    before: [8, 0], after: [5.0, 0],
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [-22634, -18236] },
  },
  {
    osmId: 258245655, name: '安林路', refs: [101483], start: [-36853, -35642], end: [-36795, -35960],
    before: [7, 0], after: [7, 1.5],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [-36816, -35840, -36800, -35893] },
  },
  {
    osmId: 340934816, name: '福雅路256巷', refs: [101503], start: [-37053, -27312], end: [-36774, -27107],
    before: [7, 2.5], after: [3.5, 0], sharedLane: true,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 34942180, name: '西屯路二段297之8巷12弄', refs: [101899], start: [-20337, -13327], end: [-19925, -13869],
    before: [7, 2.5], after: [6.0, 1.0], shift: -1.3,
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [-20252, -13433] },
  },
  {
    osmId: 258245654, name: '福雅路552巷', refs: [101932], start: [-29155, -38472], end: [-29427, -38546],
    before: [3, 0], after: [5.0, 0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 444825664, name: '清隆巷', refs: [102350], start: [-20274, -15814], end: [-20132, -16455],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 230218169, name: '西屯路三段151之2巷', refs: [102433], start: [-38343, -21918], end: [-37981, -22363],
    before: [7, 2.5], after: [6.0, 0], shift: 0.7,
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [-38201, -22074] },
  },
  {
    osmId: 667072658, name: '龍門路', refs: [103064], start: [-29390, 2983], end: [-29643, 3633],
    before: [12, 2.5], after: [14, 5.25], shift: -0.6,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [-29628, 3594] },
  },
  {
    osmId: 628596095, name: '大墩路', refs: [103078], start: [-7397, 6488], end: [-7636, 6888],
    before: [15, 4], after: [15, 4], shift: 1.8,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 666846509, name: '龍門路', refs: [103085], start: [-26250, 2660], end: [-25781, 2925],
    before: [12, 2.5], after: [14, 5], shift: -0.9,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 667072658, name: '龍門路', refs: [103116], start: [-28140, 2063], end: [-28510, 2106],
    before: [12, 2.5], after: [14, 4.75],
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [-28184, 2059] },
  },
  {
    osmId: 1073276740, name: '漢口路二段', refs: [103146], start: [3116, 225], end: [2360, 647],
    before: [17, 4], after: [17, 4], shift: 1.7,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'gov', via: [2661, 471] },
  },
  {
    osmId: 230183328, name: '福安路', refs: [103152], start: [-37293, -18636], end: [-38036, -17291],
    before: [7, 2.5], after: [10, 5.0], shift: 1.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 666846508, name: '龍門路', refs: [103166], start: [-27370, 2160], end: [-26915, 2363],
    before: [12, 2.5], after: [14, 5.25],
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 556962021, name: '西林巷', refs: [103296], start: [-26626, -36402], end: [-27002, -36339],
    before: [7, 2.5], after: [4.0, 0], sharedLane: true,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [-26876, -36364] },
  },
  {
    osmId: 242686103, name: '長安路二段131巷35弄', refs: [103614], start: [4711, -9595], end: [4056, -9709],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 484887738, name: '富強向1弄', refs: [103646], start: [827, -9403], end: [743, -8695],
    before: [7, 2.5], after: [4.0, 0], sharedLane: true,
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 397130450, name: '中清路二段146巷', refs: [121117], start: [11082, -11909], end: [11439, -12240],
    before: [5, 0], after: [5, 0], shift: -1.3,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 343695109, name: '龍洋巷', refs: [128403], start: [-34029, -1621], end: [-33939, -2794],
    before: [4.5, 0], after: [7.0, 0], shift: 0.8,
    source: { highway: 'service', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 374105199, name: '中和街', refs: [128801], start: [61825, 35464], end: [62133, 35715],
    before: [11, 0], after: [7.0, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 625964597, name: '五權七街4巷', refs: [129707], start: [5192, 33748], end: [5189, 34184],
    before: [4.5, 0], after: [6.75, 0],
    source: { highway: 'service', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 932005671, name: '新興路191巷', refs: [129910], start: [4302, -36446], end: [4753, -36052],
    before: [7, 2.5], after: [6.0, 1.0],
    source: { highway: 'residential', lanes: null, widthFrom: 'default', via: [] },
  },
];

// 11A / 12A 聯合校正：保留既有車道淨寬，於固定交會端點間平滑側移中軸以還原兩側退縮與牆線。
// #12068（經貿一路20巷）既有雙向各兩車道（lanes=2）和 4.75 m 參考寬度矛盾，依 12A 規範保留原狀待來源核對。
export const jointSections: Profile[] = [
  {
    osmId: 665534280, name: '興進路', refs: [3061], start: [30806, 10471], end: [29563, 10013],
    before: [7, 2.5], after: [7, 1.25], shift: -1.7, oneway: true,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 241758977, name: '北屯路240巷', refs: [8128], start: [38542, -4419], end: [38713, -4300],
    before: [8, 0], after: [5, 0], shift: 1.9, oneway: true,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 232626917, name: '漢成七街', refs: [130045], start: [5686, -6919], end: [4996, -6739],
    before: [7, 2.5], after: [7, 0.75], shift: -3.2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
];
