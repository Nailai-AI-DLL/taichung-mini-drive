// 同一組世界公尺座標跨越 250 m 分塊、橋面與引道。只改近景反射率，保留幾何、深度和標線。
import * as THREE from 'three';
import { PALETTE, hexToRgb } from '../config/palette';
import { ALT_PAVERS, EDGE_PAVERS, HOME_PAVERS, SHOP_PAVERS } from '../world/gen/forecourt';
import { ELEVATED_ROAD_CFG } from '../world/gen/elevated-road';
import { BANK_RGB } from '../world/gen/open-space';
import { SPACE_COLORS } from '../world/gen/open-space';
import { GREENWAY_AXES, GREENWAY_COLORS } from '../world/gen/greenway';

let grain: THREE.DataTexture | undefined;

/** 固定種子，單通道 16 KiB（不含 mip）。與店招圖集一樣由材質共用。 */
export function pavementGrain() {
  if (grain) return grain;
  const data = new Uint8Array(128 * 128);
  let seed = 0xb1d0f35;
  for (let i = 0; i < data.length; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    data[i] = seed >>> 24;
  }
  grain = new THREE.DataTexture(data, 128, 128, THREE.RedFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.generateMipmaps = true;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.magFilter = THREE.LinearFilter;
  grain.needsUpdate = true;
  return grain;
}

// 與 toGeometry 的頂點色轉換相同。頂點只分類一次，水、草地、標線保留原色。
function matches(rgb: [number, number, number]) {
  const [r, g, b] = rgb;
  const linear = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  return `distance(color.rgb, vec3(${linear
    .toArray()
    .map((v) => v.toFixed(7))
    .join(',')})) < 0.0001`;
}
const asphalt = matches(hexToRgb(PALETTE.road));
const sidewalk = [hexToRgb(PALETTE.sidewalk), HOME_PAVERS, EDGE_PAVERS].map(matches).join(' || ');
const forecourt = [SHOP_PAVERS, ALT_PAVERS, SPACE_COLORS.path].map(matches).join(' || ');
const ax = (v: readonly number[]) => v.map(n => n.toFixed(5)).join(', ');
const plaza = [SPACE_COLORS.plaza, SPACE_COLORS.corner].map(matches).join(' || ');

const bridge = ELEVATED_ROAD_CFG.colors;
const concrete = [bridge.slabSide, bridge.slabWeb, bridge.slabBottom, bridge.pier,
  bridge.barrierInner, bridge.barrierOuter, bridge.barrierKick, '#D8DCE0']
  .map(c => matches(hexToRgb(c))).join(' || ');
const rails = [bridge.rail, bridge.railTop, bridge.motorwayRail, '#5A6772']
  .map(c => matches(hexToRgb(c))).join(' || ');

// Negative classes keep water and banks out of the street-light mask.
export const GROUND_CLASS = `vPaving = (${asphalt}) ? 1.0
  : (${sidewalk}) ? 2.0 : (${forecourt}) ? 3.0 : (${plaza}) ? 4.0 : (${matches(SPACE_COLORS.parking)}) ? 5.0
  : (${matches(hexToRgb(PALETTE.water))}) ? -1.0 : (${matches(BANK_RGB)}) ? -2.0
  : (${matches(hexToRgb(PALETTE.curb))}) ? 6.0
  : (${matches(GREENWAY_COLORS.stone)}) ? 9.0 : (${matches(GREENWAY_COLORS.stoneNW)}) ? 10.0
  : (${matches(GREENWAY_COLORS.bike)}) ? 11.0 : 0.0;`;
export const DECK_CLASS = `vPaving = 0.0;
  if (aWall.y == 6.0) {
    if (normal.y > 0.9 && ${asphalt}) vPaving = 1.0;
    else if (${concrete}) vPaving = 7.0;
    else if (${rails}) vPaving = 8.0;
  }`;

export const PAVING_UNIFORMS = /* glsl */ `
  varying float vPaving;
  varying vec2 vStreetXZ;
  uniform sampler2D uGrain;
  const vec2 PLANK = vec2(2.4, 0.5);
  float plankHash(vec2 c) {
    vec3 k = fract(c.xyx * vec3(0.1031, 0.1137, 0.0973));
    k += dot(k, k.yzx + 19.19);
    return fract((k.x + k.y) * k.z);
  }
`;
export const PAVING_DETAIL = /* glsl */ `
  vec2 dpX = dFdx(vStreetXZ), dpY = dFdy(vStreetXZ);
  vec2 footprint = max(abs(dpX) + abs(dpY), vec2(0.0002));
  vec2 viewDelta = vStreetXZ - cameraPosition.xz;
  vec2 plankAxis = vPaving > 9.5 ? vec2(${ax(GREENWAY_AXES.stoneNW)}) : vec2(${ax(GREENWAY_AXES.stone)});
  mat2 plankTurn = mat2(plankAxis.x, -plankAxis.y, plankAxis.y, plankAxis.x);
  vec2 plankUV = plankTurn * vStreetXZ;
  vec2 plankPx = max(abs(plankTurn * dpX) + abs(plankTurn * dpY), vec2(0.0002));
  float plankRow = floor(plankUV.y / PLANK.y);
  plankUV.x += PLANK.x * plankHash(vec2(plankRow, 3.0));
  vec2 plankCell = vec2(floor(plankUV.x / PLANK.x), plankRow);
  vec2 plankEdge = plankUV - plankCell * PLANK;
  if (vPaving > 8.5 && vPaving < 10.5) {
    float dark = step(0.90, plankHash(vec2(floor(plankUV.x / (PLANK.x * 4.0)), plankRow + 71.0)));
    float fade = 1.0 - smoothstep(0.30, 1.1, plankPx.y / PLANK.y);
    diffuseColor.rgb *= 1.0 - mix(0.044, 0.44 * dark, fade);
  }
  float nearWeight = 1.0 - smoothstep(324.0, 3136.0, dot(viewDelta, viewDelta));
  if (abs(vPaving) > 0.5 && nearWeight > 0.0) {
    // 開啟 mipmap，使用分支外的導數。傾斜視角、遠處及移動中不呈現高頻白點。
    float fine = textureGrad(uGrain, vStreetXZ / 2.56, dpX / 2.56, dpY / 2.56).r - 0.5;
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8) / 17.0;
    float coarse = textureGrad(uGrain, turn * vStreetXZ, turn * dpX, turn * dpY).r - 0.5;
    float relief = 0.40 * fine + 0.095 * coarse;
    if (vPaving > 10.5) {
      relief = 0.24 * fine + 0.12 * coarse;
    } else if (vPaving > 8.5) {
      // 草悟道長條石板的細縫與逐片色差。深色石板在分支外處理，遠處也看得到。
      vec2 seam = min(plankEdge, PLANK - plankEdge);
      vec2 visible = 1.0 - smoothstep(vec2(0.02), vec2(0.13), plankPx);
      vec2 joint = (1.0 - smoothstep(vec2(0.011) - 0.5 * plankPx, vec2(0.011) + 0.5 * plankPx, seam)) * visible;
      float fade = 1.0 - smoothstep(0.12, 0.5, max(plankPx.x / PLANK.x, plankPx.y / PLANK.y));
      relief = 0.12 * fine + 0.05 * coarse + 0.15 * (plankHash(plankCell) - 0.5) * fade - 0.30 * max(joint.x, joint.y);
    } else if (vPaving < -1.5) {
      relief = 0.55 * fine + 0.42 * coarse;
    } else if (vPaving < -0.5) {
      float phase = dot(vStreetXZ, vec2(2.6, 8.4)) + 3.5 * coarse;
      float ripple = sin(phase) * (1.0 - smoothstep(0.05, 0.33, max(footprint.x, footprint.y)));
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.85, 0.80), nearWeight);
      relief = 0.095 * ripple + 0.17 * coarse;
    } else if (vPaving > 7.5) {
      relief = 0.09 * fine + 0.15 * coarse;
    } else if (vPaving > 5.5) {
      relief = 0.22 * fine + 0.25 * coarse;
    } else if (vPaving > 4.5) {
      // Large concrete panels in parking areas. No inferred parking stalls or traffic markings.
      vec2 edge = abs(fract(vStreetXZ / 4.0 + 0.5) - 0.5) * 4.0;
      vec2 joint = (1.0 - smoothstep(vec2(0.014) - footprint, vec2(0.014) + footprint, edge))
        * (1.0 - smoothstep(vec2(0.03), vec2(0.20), footprint));
      relief = 0.18 * fine + 0.15 * coarse - 0.26 * max(joint.x, joint.y);
    } else if (vPaving > 1.5) {
      // 一般步道為方板，店前暖色鋪面錯縫半磚，廣場用寬石板。用世界座標跨越圖磚邊界。
      vec2 slab = vPaving < 2.5 ? vec2(0.9) : (vPaving < 3.5 ? vec2(0.60, 0.30) : vec2(1.20, 0.60));
      vec2 tileUV = vStreetXZ / slab;
      if (vPaving > 2.5 && vPaving < 3.5) tileUV.x += 0.5 * mod(floor(tileUV.y), 2.0);
      vec2 cell = floor(tileUV);
      vec2 edge = fract(tileUV) * slab;
      vec2 seam = min(edge, slab - edge);
      vec2 halfPixel = footprint * 0.5;
      // 先淡出倒角和細縫，再淡出每片石板的色差。斜看時也檢查橫向磚列是否仍可辨別。
      vec2 visible = 1.0 - smoothstep(vec2(0.018), vec2(0.10), footprint);
      if (vPaving > 2.5 && vPaving < 3.5) visible.x *= visible.y;
      vec2 joint = (1.0 - smoothstep(vec2(0.010) - halfPixel, vec2(0.010) + halfPixel, seam)) * visible;
      vec2 bevel = (1.0 - smoothstep(vec2(0.025) - halfPixel, vec2(0.025) + halfPixel, edge)) * visible;
      vec3 key = fract(cell.xyx * vec3(0.1031, 0.1137, 0.0973));
      key += dot(key, key.yzx + 19.19);
      float tone = fract((key.x + key.y) * key.z) - 0.5;
      float blockFade = 1.0 - smoothstep(0.085, 0.38, max(footprint.x / slab.x, footprint.y / slab.y));
      relief = 0.13 * fine + 0.045 * coarse + 0.16 * tone * blockFade
        - 0.34 * max(joint.x, joint.y) + 0.10 * max(bevel.x, bevel.y);
    } else {
      // Restrained, irregular resurfacing patches. Fade the edge before subpixel distances.
      vec2 p = vStreetXZ * vec2(0.14, 0.24);
      vec2 cell = floor(p);
      vec3 h = fract(cell.xyx * vec3(0.1031, 0.1137, 0.0973));
      h += dot(h, h.yzx + 19.19);
      float chance = fract((h.x + h.y) * h.z);
      vec2 q = abs(fract(p) - 0.5) - vec2(0.24, 0.32);
      float edge = max(q.x,q.y) + 0.03 * coarse;
      float aa = max(0.012, max(footprint.x,footprint.y)*0.24);
      relief += 0.11 * coarse - 0.13 * step(0.81,chance) * (1.0 - smoothstep(-aa,aa,edge));
    }
    diffuseColor.rgb *= 1.0 + nearWeight * relief;
  }
`;
