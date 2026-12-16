// R0002 station IDs and R0003 three-station widths are recorded in the 18A baseline.
// Use existing nodes as limits. Positive offsets move right along the OSM line.
// Keep the asphalt span on pedestrian-edge corrections and the shop-side lane approaches.
import type { Profile } from './section-profiles';

export const streetScale18: Profile[] = [
  {
    osmId: 547446681, name: '興民街', refs: [1135], start: [18965, 22136], end: [18790, 22315],
    before: [7, 2.5], after: [7, 0.75], shift: 1.2,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 341121313, name: '衛道路', refs: [1940], start: [16997, 3677], end: [17514, 3673],
    before: [5, 0], after: [5, 1.25], shift: 1,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 330339245, name: '永興街315巷', refs: [2185], start: [22932, -355], end: [22251, -513],
    before: [6, 0], after: [6, 0.9], shift: -0.6,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 272610167, name: '美德街', refs: [2591], start: [13850, 8390], end: [14793, 8469],
    before: [6, 0], after: [6, 2], shift: -0.25,
    source: { highway: 'residential', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 397130422, name: '大連北街66巷', refs: [4659], start: [14106, -14120], end: [14372, -14780],
    before: [5, 0], after: [5, 1.25], shift: -1.3,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 179640489, name: '軍福十九路', refs: [7153], start: [50969, -15507], end: [51891, -15523],
    before: [12, 2.5], after: [12, 3.5], shift: -0.7,
    source: { highway: 'tertiary', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 443393750, name: '大源十三街', refs: [45607], start: [66627, 25805], end: [67206, 25928],
    before: [7, 0], after: [7, 1.25], shift: 2.7,
    source: { highway: 'service', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 306809404, name: '大興十三街93巷', refs: [49297], start: [71347, 12837], end: [71357, 13257],
    before: [6, 0], after: [6, 1.25], shift: 0.5,
    source: { highway: 'residential', lanes: null, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 316904581, name: '自由路四段235巷', refs: [64983], start: [43772, 25132], end: [43715, 24682],
    before: [6, 0], after: [6, 1.5], shift: -0.25,
    source: { highway: 'service', lanes: 1, widthFrom: 'gov', via: [] },
  },
  {
    osmId: 376488675, name: '貴和街', refs: [95697, 95824, 96483], start: [13544, 35582], end: [14732, 36692],
    before: [7, 2.5], after: [7, 3.75], shift: -1.15,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
];
