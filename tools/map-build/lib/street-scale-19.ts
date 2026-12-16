import type { Profile } from './section-profiles';

// Station IDs refer to the 18E raster baseline. Keep the existing junction nodes.
// For 8 m alleys reserve the remaining edge space outside a 6 m carriageway.
export const streetScale19: Profile[] = [
  {
    osmId: 475336499, name: '振福路300巷', refs: [47222], start: [47484, 17882], end: [47598, 18329],
    before: [4.5, 0], after: [6, 0.7], shift: 0.4,
    source: { highway: 'service', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 610564109, name: '樹德路99巷', refs: [49210], start: [51837, 14068], end: [52332, 14145],
    before: [4.5, 0], after: [6, 0.6], shift: 0.3,
    source: { highway: 'service', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 170932124, name: '西苑三街51巷', refs: [102882], start: [-20544, -22708], end: [-20913, -21489],
    before: [4.5, 0], after: [6, 0.75], shift: 0.2,
    source: { highway: 'service', lanes: 1, widthFrom: 'default', via: [] },
  },
  {
    osmId: 230089915, name: '上墩東街20巷', refs: [130059], start: [-22668, -19107], end: [-21934, -18716],
    before: [4.5, 0], after: [6, 0.65], shift: 1,
    source: { highway: 'service', lanes: null, widthFrom: 'default', via: [] },
  },
  {
    osmId: 647137343, name: '松竹路二段74巷', refs: [5501], start: [41608, -19537], end: [41004, -19068],
    before: [7, 2.5], after: [7, 3.75], shift: 1.4,
    source: { highway: 'residential', lanes: 1, widthFrom: 'default', via: [] },
  },
];
