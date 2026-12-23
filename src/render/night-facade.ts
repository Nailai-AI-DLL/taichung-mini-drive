// 嵌入建築 Lambert 材質的夜間分支。所有亂數只依建築種子、樓層、房間與店格。
// wu / wy 取自外層的螢幕導數，細部和遠景之間依像素大小漸變。
import { KIND } from '../config/buildings';
import { DISTRICT } from '../world/gen/district';

export const NIGHT_WINDOWS = /* glsl */ `
  if (inner > 0.0 && vertical > 0.0 && uLit[kind] > 0.0) {
    // 住宅相鄰兩窗共享一室。七期和商辦以樓層為單位明暗調整，燈色略偏冷。
    bool office = district == ${DISTRICT.seventh} || kind == ${KIND.Commercial};
    float blurW = max(blurU, blurY);
    float room = floor((col + mod(seed, 2.0)) / (office ? 3.0 : 2.0));
    float roomHash = fract(sin(dot(vec3(room, fl, seed), vec3(39.3468, 11.135, 83.155))) * 43758.5453);
    float levelHash = fract(0.347 * seed + fl * (0.376 + 0.21 * styleHash));
    float share = uLit[kind] * (0.76 + 0.40 * styleHash);
    float activeShare = share * mix(1.0, 0.36 + 1.15 * levelHash, office ? 1.0 : 0.32);
    // 斜視時窗格先沿水平方向變小，樓層仍可辨識；兩軸都很遠才合併成棟平均。
    float levelMean = mix(activeShare, share, blurY);
    float litW = mix(step(roomHash, activeShare), levelMean, blurW);
    float warmth = office ? 0.36 : min(0.86, uWarmShare + 0.09);
    float roomWarm = step(fract(roomHash * 9.13), warmth);
    vec3 wc = mix(uWinCool, uWinWarm, mix(roomWarm, warmth, blurW));
    float strength = 0.54 + 0.46 * fract(roomHash * 13.77 + levelHash);
    // 窗簾與半掩捲簾只在近處繪製，柔化窗邊、窗下和透光亮度。
    float textureWeight = 1.0 - smoothstep(0.05, 0.24, max(wu, wy));
    if (litW > 0.0 && textureWeight > 0.0) {
      float decor = fract(roomHash * 17.17 + col * 0.741);
      float side = mix(fu - m, winW - (fu - m), step(0.5, decor));
      float drop = (st.w - winZ) * mix(0.10, 0.52, decor);
      float curtain = 1.0 - smoothstep(0.24 * winW - wu, 0.24 * winW + wu, side);
      float blind = smoothstep(st.w - drop - wy, st.w - drop + wy, fy);
      float cover = office ? blind : mix(curtain, blind, step(0.71, decor));
      float topLight = 0.68 + 0.42 * smoothstep(winZ, st.w, fy);
      strength *= mix(1.0, topLight * (1.0 - cover * 0.58 * step(0.21, decor)), textureWeight);
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, uNightGlass, uStrength * inner * vertical * (1.0 - litW));
    totalEmissiveRadiance += wc * uWinGlow * litW * inner * vertical * mix(strength, 0.58, blurW);
  }
`;

export const NIGHT_STORES = /* glsl */ `
  // 只有騎樓的實柱、門框和簷底使用 -4 到 -3 的局部座標。保持其原來的材質與深度。
  if (isPlain > 0.5 && glow < 0.5 && u < -3.0 && y >= 0.0) {
    float spill = clamp(-3.0 - u, 0.0, 1.0) * (0.32 + 0.68 * smoothstep(0.0, 2.15, y));
    totalEmissiveRadiance += uShopGlowColor * spill * (0.18 + 0.23 * diffuseColor.rgb);
  }
  // 廟宇借用一樓柱廊，不應出現店內光。閉店保留招牌的微弱餘光。
  float storefront = kind == ${KIND.Temple} ? 0.0 : 1.0;
  if (shopFloor * vertical * storefront > 0.0) {
    float bayBlur = smoothstep(0.08, 0.30, max(wu / uPillarGap, wy / uFloor));
    float strength = mix(trade, district == ${DISTRICT.fengjia} ? 0.64 : style == ${DISTRICT.campus} ? 0.60 : 0.46, bayBlur);
    float interior = shopLight * arcadeBand * (1.0 - pillar) * vertical;
    vec3 bulb = mix(uShopGlowColor, vec3(0.38, 0.39, 0.36), 0.36 * step(0.45, bayHash) * (1.0 - bayBlur));
    // 一中街以日光燈白為主，和逢甲的暖色區分。
    if (style == ${DISTRICT.campus}) bulb = mix(bulb, vec3(0.55, 0.62, 0.64), 0.72);
    if (interior > 0.0 && trade > 0.0 && max(wu, wy) < 0.24) {
      // 櫃檯陰影、背牆上緣的暖色間接光與兩盞小吊燈，不在門框、柱子或鐵捲門上發光。
      float local = 1.0 - smoothstep(0.055, 0.24, max(wu, wy));
      float across = (pu - uPillarW) / (uPillarGap - uPillarW);
      float counter = 1.0 - smoothstep(0.70 - wy, 0.90 + wy, y);
      float topBand = smoothstep(1.52, 2.08, y);
      float spot = abs(abs(across - 0.5) - 0.23) * (uPillarGap - uPillarW);
      float hanging = y - (1.70 + 0.23 * bayHash);
      float dy = abs(hanging);
      float pendant = (1.0 - smoothstep(0.085 - wu, 0.15 + wu, spot))
        * (1.0 - smoothstep(0.04 - wy, 0.09 + wy, dy));
      float pool = max(0.0, 1.0 - spot * spot - dy * dy);
      float cord = (1.0 - smoothstep(0.012 - wu, 0.012 + wu, spot)) * smoothstep(0.06, 0.1, hanging);
      float wash = (0.57 + 0.34 * topBand + 0.46 * pool * pool) * (1.0 - 0.74 * counter);
      bulb *= mix(1.0, wash * (1.0 - 0.67 * cord) + 2.1 * pendant, local);
      // 只在展示窗內畫層板與高低不同的陳列品。門側保留透光，遠離時先移除小輪廓。
      float detail = 1.0 - smoothstep(0.034, 0.13, max(wu, wy));
      if (detail > 0.0) {
        float fromDoor = mix(across, 1.0 - across, step(0.34, bayHash)) * (uPillarGap - uPillarW);
        float display = smoothstep(1.30 - wu, 1.30 + wu, fromDoor)
          * (1.0 - smoothstep(3.28 - wu, 3.28 + wu, fromDoor));
        float rackY = bayHash > 0.45 ? 1.18 : 0.88;
        float shelf = 1.0 - smoothstep(0.03 - wy, 0.03 + wy, abs(y - rackY));
        float pitch = bayHash > 0.45 ? 0.27 : 0.35;
        float item = (fromDoor - 1.30) / pitch;
        float variation = fract(floor(item) * 0.718 + bayHash * 4.83);
        float itemH = mix(0.085, 0.37, variation);
        float side = abs(fract(item) - 0.5) * pitch;
        float box = (1.0 - smoothstep(pitch * 0.36 - wu, pitch * 0.36 + wu, side))
          * smoothstep(rackY - wy, rackY + wy, y)
          * (1.0 - smoothstep(rackY + itemH - wy, rackY + itemH + wy, y));
        vec3 tint = mix(vec3(0.77, 0.26, 0.18), vec3(0.21, 0.48, 0.61), step(0.48, variation));
        bulb *= mix(vec3(1.0), mix(mix(vec3(1.0), tint, box), vec3(0.22), shelf), detail * display);
      }
    }
    totalEmissiveRadiance += bulb * interior * strength;
    totalEmissiveRadiance += fasciaCol * (0.042 + 0.44 * strength) * fasciaBand * vertical;
  }
`;
