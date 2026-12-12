// 6C-2 超差的外幅。只使用已校準的道路與節點，成對內幅、捷運軸與對向側道各自獨立。
// 太原路 11897 由 boulevard-verges 補單側步行空間，避免同時改動內側分隔。
import type { Profile } from './section-profiles';

export const dividedProfiles: Profile[] = [
  // 三線及慢車帶，保留與 2989 接壤的寬段。
  { osmId: 41444888, name: '文心路四段', refs: [4089], start: [11813, -8559], end: [13983, -8691],
    before: [16, 4], after: [13.6, 1.5], oneway: true },
  // 同一街廓也經過 12267，兩個斷面取共同容許的步道寬。
  { osmId: 444913348, name: '洲際路', refs: [6645, 12267], start: [11014, -37033], end: [8877, -37057],
    before: [7.2, 5.9], after: [7.2, 4.4], oneway: true },
  // 只移動兩個路口之間的中心，保留 11586 的原有分流過渡。
  { osmId: 747528546, name: '環中東路二段', refs: [11621], start: [62052, -10969], end: [62132, -11719],
    before: [12.6, 1], after: [12.6, 1], oneway: true, shift: -1.8 },
  // 快慢車分隔以外的雙線側道，與對向外幅採相同斷面。
  { osmId: 610897307, name: '臺灣大道二段', refs: [96983], start: [11129, 17688], end: [10348, 16931],
    before: [10.67, 4], after: [8.14, 1.5], oneway: true },
  { osmId: 340040463, name: '文心路三段', refs: [100160], start: [1287, -6115], end: [2856, -6666],
    before: [14.28, 1.5], after: [14.28, 1.5], oneway: true, shift: -2 },
  { osmId: 1050828247, name: '文心路三段', refs: [100213], start: [-5949, -2069], end: [-5398, -2525],
    before: [16, 4], after: [16, 6], oneway: true },
];
