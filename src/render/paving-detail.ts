// 同一組世界公尺座標跨越 250 m 分塊、橋面與引道。只改近景反射率，保留幾何、深度和標線。
import * as THREE from 'three';
import { PALETTE, hexToRgb } from '../config/palette';
import { ALT_PAVERS, HOME_PAVERS, SHOP_PAVERS } from '../world/gen/forecourt';
import { SPACE_COLORS } from '../world/gen/open-space';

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
const stone = [
  hexToRgb(PALETTE.sidewalk),
  SPACE_COLORS.plaza,
  SPACE_COLORS.corner,
  SPACE_COLORS.path,
  SHOP_PAVERS,
  ALT_PAVERS,
  HOME_PAVERS,
]
  .map(matches)
  .join(' || ');

export const GROUND_CLASS = `vPaving = (${asphalt} || ${matches(SPACE_COLORS.parking)}) ? 1.0 : ((${stone}) ? 2.0 : 0.0);`;
export const DECK_CLASS = `vPaving = (normal.y > 0.9 && aWall.y == 6.0 && ${asphalt}) ? 1.0 : 0.0;`;

export const PAVING_UNIFORMS = /* glsl */ `
  varying float vPaving;
  varying vec2 vStreetXZ;
  uniform sampler2D uGrain;
`;
export const PAVING_DETAIL = /* glsl */ `
  vec2 dpX = dFdx(vStreetXZ), dpY = dFdy(vStreetXZ);
  vec2 footprint = max(abs(dpX) + abs(dpY), vec2(0.0002));
  vec2 viewDelta = vStreetXZ - cameraPosition.xz;
  float nearWeight = 1.0 - smoothstep(324.0, 3136.0, dot(viewDelta, viewDelta));
  if (vPaving > 0.5 && nearWeight > 0.0) {
    // 開啟 mipmap，使用分支外的導數。傾斜視角、遠處及移動中不呈現高頻白點。
    float fine = textureGrad(uGrain, vStreetXZ / 2.56, dpX / 2.56, dpY / 2.56).r - 0.5;
    mat2 turn = mat2(0.8, 0.6, -0.6, 0.8) / 17.0;
    float coarse = textureGrad(uGrain, turn * vStreetXZ, turn * dpX, turn * dpY).r - 0.5;
    float relief = 0.40 * fine + 0.095 * coarse;
    if (vPaving > 1.5) {
      vec2 seam = abs(mod(vStreetXZ + 0.45, 0.9) - 0.45);
      vec2 halfPixel = footprint * 0.5;
      vec2 line = 1.0 - smoothstep(vec2(0.008) - halfPixel, vec2(0.008) + halfPixel, seam);
      line *= 1.0 - smoothstep(vec2(0.014), vec2(0.08), footprint);
      relief = 0.11 * fine + 0.035 * coarse - 0.215 * max(line.x, line.y);
    }
    diffuseColor.rgb *= 1.0 + nearWeight * relief;
  }
`;
