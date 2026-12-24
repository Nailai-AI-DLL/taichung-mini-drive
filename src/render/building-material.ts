// 建築材質:頂點色 + 著色器畫的窗格、一樓店面、牆腳壓暗(decisions/0015 第三批)。招牌共用一張圖集。
// 每個頂點帶 aWall = [沿牆距離 u(公尺), 建築代碼](src/world/gen/mesh.ts 的 packBuildingCode):
//   窗格 = 依細分類的橫向週期 × 層高 3.2 m 的格子,每扇窗的玻璃明暗由 (欄, 樓層, 建築種子) 雜湊決定;
//   窗台線、玻璃反光(0023,參考台中七期 FPS 專案的立面):住宅類窗下一條淺色線、每扇窗上方一段較亮;
//   店面 = 一樓 0–SHOP_HEIGHT 公尺的深色帶,每 SHOP_PILLAR_GAP 公尺一根牆色柱子(騎樓的樣子)。
// 遠處窗格小於幾個像素時,改畫「平均覆蓋率」的均勻色,避免摩爾紋。
import * as THREE from 'three';
import { PALETTE } from '../config/palette';
import { DECK_CLASS, PAVING_DETAIL, PAVING_UNIFORMS, pavementGrain } from './paving-detail';
import { ATLAS_SIZE } from '../world/gen/shop-signs';
import { signArray } from './sign-array';
import { FACADE_STRIDE, STREET_FACE } from '../world/gen/facade';
import { DISTRICT } from '../world/gen/district';
import { CODE_DISTRICT, CODE_SEED, CODE_SHOP, GLOW_CODE } from '../world/gen/mesh';
import { SHOP_BRIGHTNESS_GLSL } from '../world/gen/night-shops';
import { NIGHT_WINDOWS, NIGHT_STORES } from './night-facade';
import { HOME_DETAIL, SHOP_DETAIL } from './local-facade';
import { STYLE_DETAIL, STYLE_DISTRICT, STYLE_NIGHT, STYLE_WINDOWS, TILE_ROOF } from './city-styles';
import { DISTRICT_WINDOWS, MARKET_VALANCE } from './district-facade';
import { NIGHT } from '../config/look';
import {
  FACADE_DETAIL, SILL_DROP, SILL_H, SILL_LIGHTEN, SILL_OVERHANG, WINDOW_GLINT_FRAC, WINDOW_STYLE_OLD, type BuildingLook,
  FLOOR_HEIGHT, KIND, KIND_COUNT, SHOP_HEIGHT, SHOP_OPENING, SHOP_PILLAR_GAP, SHOP_PILLAR_W, WINDOW_FRAME_W, WINDOW_STYLE, WINDOW_TONE_MAX, WINDOW_TONE_MIN,
} from '../config/buildings';

export { FLOOR_HEIGHT };
/** 牆腳壓暗的高度範圍(公尺)與貼地處最多暗幾成(decisions/0015 第二批) */
export const AO_HEIGHT = 4;
export const AO_STRENGTH = 0.22;

/** 片段著色器(匯出給測試檢查拆代碼的寫法和 packBuildingCode 一致) */
export const FRAGMENT = /* glsl */ `
  #include <color_fragment>
  ${PAVING_DETAIL}
  float formAA = max(fwidth(vCivilY), 0.003);
  if (vPaving > 6.5 && nearWeight > 0.0) {
    // Formwork joints on piers and a narrow top highlight on steel caps.
    float joint = abs(fract(vCivilY / 1.5 + 0.5) - 0.5) * 1.5;
    float line = (1.0 - smoothstep(0.016 - formAA, 0.016 + formAA, joint))
      * (1.0 - smoothstep(0.04, 0.18, formAA));
    float factor = vPaving > 7.5 ? 0.27 * max(vUp, 0.0)
      : -0.19 * line * (1.0 - abs(vUp)) - 0.14 * max(-vUp, 0.0);
    diffuseColor.rgb *= 1.0 + nearWeight * factor;
  }
  // 第 k 層招牌的 u 在 -(1 + 2k) 到 -(2 + 2k)。第 0 層為原店招，其餘見 market-catalog.ts 的 SIGN_SETS。
  float signLayer = max(0.0, floor((-vWall.x - 0.5) * 0.5));
  bool marketSign = signLayer > 0.5;
  vec2 signUV = vec2(-(1.0 + 2.0 * signLayer) - vWall.x, vBandY) * ${ATLAS_SIZE}.0;
  vec2 signDx = dFdx(signUV), signDy = dFdy(signUV);
  if (vWall.x < -0.5 && abs(vWall.y - ${GLOW_CODE}.0) < 0.5) {
    // 圖集上下半部有不同方向的 128 × 512 招牌。LOD 7 是短邊剩一個像素的最後一層。
    // 各層都把取樣中心限制在自己的格子內，再插值，避免遠景閃出隔壁店的字色。
    vec2 size = vBandY > 0.5 ? vec2(128.0,512.0) : marketSign && vBandY < 0.25 ? vec2(512.0,256.0) : vec2(512.0,128.0);
    vec2 texel = signUV;
    vec2 origin = floor(texel / size) * size;
    float lod = clamp(0.5 * log2(max(1.0, max(dot(signDx,signDx), dot(signDy,signDy)))), 0.0, 7.0);
    float lo = floor(lod), hi = min(7.0, lo + 1.0);
    vec2 edge0 = vec2(0.5 * exp2(lo)), edge1 = vec2(0.5 * exp2(hi));
    vec2 uv0 = clamp(texel, origin + edge0, origin + size - edge0) / ${ATLAS_SIZE}.0;
    vec2 uv1 = clamp(texel, origin + edge1, origin + size - edge1) / ${ATLAS_SIZE}.0;
    // 陣列貼圖的列序由上往下，取樣時翻轉 v。
    uv0.y = 1.0 - uv0.y;
    uv1.y = 1.0 - uv1.y;
    vec3 ink = mix(textureLod(uSigns, vec3(uv0, signLayer), lo).rgb, textureLod(uSigns, vec3(uv1, signLayer), hi).rgb, fract(lod));
    // 圖集招牌專用頂點色，解回商店亮度。不影響其他 GLOW_CODE 物件的發光。
    float boardLight = 0.04 + 0.81 * sqrt(diffuseColor.r);
    // 白底與白字夜裡壓低，避免泛光蓋過筆畫。黃、紅等彩色燈箱幾乎不變。
    float glare = marketSign ? smoothstep(0.5, 1.0, dot(ink, vec3(0.2126, 0.7152, 0.0722))) : 0.0;
    diffuseColor.rgb = ink;
    totalEmissiveRadiance += ink * (0.12 + uNight * boardLight * (1.0 - 0.42 * glare));
  } else {
    float y = vBandY;
    float u = vWall.x;
    float code = floor(vWall.y + 0.5);
    int district = int(floor(code / ${CODE_DISTRICT}.0));
    // 中區老街屋沿用中區的窗型與夜景，另換灰泥立面。
    float heritage = district == ${DISTRICT.heritage} ? 1.0 : 0.0;
    ${STYLE_DISTRICT}
    code = mod(code, ${CODE_DISTRICT}.0);
    int kind = int(mod(code, ${CODE_SHOP}.0));
    float shop = mod(floor(code / ${CODE_SHOP}.0), 2.0);
    float seed = floor(code / ${CODE_SEED}.0);
    // seed = 0 的低矮代碼保留給 PLAIN_CODE(屋頂附加物、街道傢俱、高架護欄、女兒牆)與 GLOW_CODE(發光招牌/號誌),一律不畫窗
    float isPlain = (kind == ${KIND.Low} && seed < 0.5) ? 1.0 : 0.0;
    // 低矮建築 + 店面 = 會發光的傢俱(招牌板、號誌燈;mesh.ts 的 GLOW_CODE),不畫店面
    float glow = (kind == ${KIND.Low} && shop > 0.5) ? 1.0 : 0.0;
    shop *= 1.0 - glow;
    vec4 st = uWinStyle[kind]; // 週期、窗寬、窗下緣、窗上緣
    vec2 det = uDetail[kind]; // 窗台線(0/1)、玻璃反光強度
    float vertical = 1.0 - smoothstep(0.2, 0.5, abs(vUp));
    float wy = max(fwidth(y), 1e-4);
    float wu = max(fwidth(u), 1e-4);
    // 地下裙腳(y < 0)一律不畫窗格與店面,確保一樓與窗格精準對齊地表 y = 0
    float aboveGround = smoothstep(-wy, wy, y);
    ${TILE_ROOF}

    // ---- 窗格(依 seed 區分多種立面變化 + 窗洞上緣內凹陰影) ----
    // 一般設備、橋面與屋頂不需要住宅窗格，負座標保留特殊門板和柱面。
    if (u < 0.0 || (isPlain < 0.5 && vertical > 0.0)) {
      float styleHash = fract(seed * 0.3719);
      float fl = floor(max(y, 0.0) / uFloor);
      float fy = y - fl * uFloor;
      // 大樓/一般住宅依種子微調橫向開窗比例(帶狀陽台感 / 雙開窗韻律),維持反鋸齒穩定不閃爍
      float winW = st.y;
      float winZ = st.z;
      if ((kind == ${KIND.Apartment} || kind == ${KIND.Generic}) && styleHash > 0.66) {
        winW = min(st.x - 0.35, st.y * 1.15);
        winZ = max(0.55, st.z - 0.15);
      }
      // 開窗樣式與建物共用種子，整棟不會在分塊交界切換。
      if (district == ${DISTRICT.seventh}) {
        st.x = 1.92;
        winW = 1.78;
        winZ = 0.28;
        st.w = 2.98;
      } else if (district == ${DISTRICT.central}) {
        winW = min(winW, st.x * 0.58);
        winZ = max(winZ, 0.82);
      } else if (district == ${DISTRICT.shuinan}) {
        winW = st.x - 0.32;
        winZ = 0.63;
      }
      // Keep authored district styles. For other blocks, vary bay pitch and sill by use.
      if (uFrameW > 0.0 && district == ${DISTRICT.industrial}) {
        st.x = 4.8;
        winW = 3.45;
        winZ = 1.85;
        st.w = 2.75;
      } else if (uFrameW > 0.0 && district == ${DISTRICT.neutral}) {
        if (kind == ${KIND.House}) {
          st.x = 4.4;
          winW = mix(2.55, 3.25, styleHash);
          winZ = 0.92;
        } else if (kind == ${KIND.Apartment}) {
          st.x = 3.2;
          winW = mix(1.85, 2.45, styleHash);
          winZ = 0.85;
        } else if (kind == ${KIND.Commercial}) {
          st.x = mix(1.65, 2.05, styleHash);
          winW = st.x - 0.22;
        }
        if (shop > 0.5 && kind != ${KIND.Temple} && kind != ${KIND.Low}) {
          st.x = uPillarGap * 0.5;
          winW = st.x * 0.76;
        }
      }
      ${STYLE_WINDOWS}
      // 一個實體開間對應整數組窗。窗牆比仍採地區和原有用途設定。
      if (vFacade.y > 0.5) {
        float pitch = uPillarGap / max(1.0, floor(uPillarGap / st.x + 0.5));
        winW *= pitch / st.x;
        st.x = pitch;
      }
      float col = floor(u / st.x);
      float fu = u - col * st.x;
      float m = (st.x - winW) * 0.5;
      float inU = smoothstep(m - wu, m + wu, fu) - smoothstep(m + winW - wu, m + winW + wu, fu);
      float inY = smoothstep(winZ - wy, winZ + wy, fy) - smoothstep(st.w - wy, st.w + wy, fy);
      // 一個週期小於約 4 像素就改用平均覆蓋率
      float blurU = smoothstep(0.12, 0.3, wu / st.x);
      float blurY = smoothstep(0.12, 0.3, wy / uFloor);
      float glass = mix(inU, winW / st.x, blurU) * mix(inY, (st.w - winZ) / uFloor, blurY) * step(0.001, winW);
      // 窗框(方案丁,0016 §9):窗洞內縮 uFrameW 的內側是玻璃,外圈一圈是淺色窗框;uFrameW = 0 時沒有窗框
      float facadeWeight = (det.y > 0.0 && uFrameW > 0.0)
        ? vertical * nearWeight * (1.0 - smoothstep(0.046, 0.16, max(wu, wy))) : 0.0;
      // 整棟的玻璃反射不隨近距細節消失，超過 240 m 才逐漸回到遠景平均色。
      float curtainWall = (district == ${DISTRICT.seventh} && det.y > 0.0 && uFrameW > 0.0)
        ? vertical * (1.0 - smoothstep(57600.0, 270400.0, dot(viewDelta, viewDelta))) : 0.0;
      float fw = uFrameW;
      fw *= 1.0 - 0.61 * curtainWall * (1.0 - uNight);
      float iU = smoothstep(m + fw - wu, m + fw + wu, fu) - smoothstep(m + winW - fw - wu, m + winW - fw + wu, fu);
      float iY = smoothstep(winZ + fw - wy, winZ + fw + wy, fy) - smoothstep(st.w - fw - wy, st.w - fw + wy, fy);
      float inner = mix(iU, max(winW - 2.0 * fw, 0.0) / st.x, blurU) * mix(iY, max(st.w - winZ - 2.0 * fw, 0.0) / uFloor, blurY) * step(0.001, winW);
      inner = fw > 0.0 ? inner : glass;
      // 老街屋約六成是弧拱窗，拱線以上還原成牆面。
      float arched = heritage * step(styleHash, 0.6) * (1.0 - max(blurU, blurY));
      if (arched > 0.0) {
        float bow = (fu - 0.5 * st.x) / max(0.5 * winW, 0.1);
        float crown = st.w - 0.46 * bow * bow;
        glass *= 1.0 - arched * smoothstep(crown - wy, crown + wy, fy);
        inner *= 1.0 - arched * smoothstep(crown - fw - wy, crown - fw + wy, fy);
      }
      // 住宅寬窗加直框，遠處縮至一像素前淡出。框線一併遮住夜間透光。
      float nearFacade = nearWeight * (1.0 - smoothstep(0.030, 0.115, max(wu, wy)));
      bool residential = kind == ${KIND.Generic} || kind == ${KIND.House} || kind == ${KIND.Apartment};
      float sash = 0.0;
      if (vFacade.y > 0.5 && kind == ${KIND.House} && fw > 0.0 && st.x > 3.0) {
        float jamb = abs(fu - 0.5 * st.x);
        float divider = 1.0 - smoothstep(0.032 - wu, 0.032 + wu, jamb);
        inner *= 1.0 - divider * (1.0 - smoothstep(0.045, 0.14, wu));
      }
      // 住宅鋁窗採雙扇或帶上氣窗的樣式。七期帷幕牆、舊版窗格及招牌不套用。
      if (nearFacade > 0.0 && det.x > 0.5 && fw > 0.0 && residential && district != ${DISTRICT.seventh}
          && winW > 1.5 && inner > 0.0) {
        float mullion = 1.0 - smoothstep(0.025 - wu, 0.025 + wu, abs(fu - 0.5 * st.x));
        float transom = 1.0 - smoothstep(0.023 - wy, 0.023 + wy, abs(fy - st.w + 0.44));
        sash = nearFacade * max(mullion * step(0.22, styleHash), transom * step(0.68, styleHash));
        inner *= 1.0 - sash;
      }
      if (district == ${DISTRICT.central} && facadeWeight > 0.0 && inner > 0.0) {
        float barX = 1.0 - smoothstep(0.045 - wu, 0.045 + wu, abs(fu - 0.5 * st.x));
        float barY = 1.0 - smoothstep(0.046 - wy, 0.046 + wy, abs(fy - st.w + 0.51));
        inner *= 1.0 - max(barX, barY) * facadeWeight;
      }
      float frame = max(glass - inner, 0.0);
      float tone = fract(sin(dot(vec3(col, fl, seed), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      tone = mix(mix(uToneMin, uToneMax, tone), 0.5 * (uToneMin + uToneMax), max(blurU, blurY));
      vec3 glassColor = mix(uGlassDark, uGlassLight, tone);
      if (district == ${DISTRICT.seventh}) {
        glassColor = mix(glassColor, vec3(0.11,0.24,0.32), 0.32 + 0.24 * tone);
      } else if (district == ${DISTRICT.shuinan}) {
        glassColor = mix(glassColor, vec3(0.14,0.34,0.35), 0.32);
      } else if (district == ${DISTRICT.central}) {
        float course = 1.0 - smoothstep(0.04, 0.09 + wy, abs(fy - 0.25));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8,0.68,0.5), course * vertical * (1.0 - blurY) * aboveGround);
      }
      // 玻璃反光(0023):窗洞上方 uGlintFrac 的部分往白色混;遠處用平均
      float gTop = st.w - fw - (st.w - winZ - 2.0 * fw) * uGlintFrac;
      float glint = mix(smoothstep(gTop - wy, gTop + wy, fy), uGlintFrac, max(blurU, blurY));
      glassColor = mix(glassColor, vec3(1.0), det.y * glint);
      // 窗洞上緣內凹陰影(假立體深度,免增加三角形)
      float lintelY = st.w - fw - (st.w - winZ - 2.0 * fw) * 0.20;
      float recess = mix(smoothstep(lintelY - wy, lintelY + wy, fy), 0.15, max(blurU, blurY));
      glassColor *= 1.0 - 0.24 * recess;
      // 日間住宅部分窗戶有半掩的米色或灰藍布簾，方向與開度固定於該戶。夜間交由原本的室內光控制。
      if (uNight < 0.5 && nearFacade > 0.0 && inner > 0.0 && det.x > 0.5 && residential && district != ${DISTRICT.seventh}) {
        float curtainKey = fract(seed * 0.293 + fl * 0.417 + col * 0.731);
        float side = mix(fu - m, m + winW - fu, step(0.5, curtainKey));
        float drawn = fract(curtainKey * 7.31);
        float cover = 1.0 - smoothstep(-wu, wu, side - winW * (0.17 + 0.41 * drawn));
        vec3 fabric = mix(vec3(0.30, 0.37, 0.42), vec3(0.52, 0.43, 0.32), step(0.63, drawn));
        float shade = 0.65 + 0.35 * smoothstep(winZ, st.w, fy);
        glassColor = mix(glassColor, fabric * shade, nearFacade * cover * step(0.55, curtainKey) * 0.52);
      }

      // ---- 窗台線(0023):窗下緣往下一條淺色水平線,比窗洞左右各寬一點 ----
      float sU = smoothstep(m - uSill.z - wu, m - uSill.z + wu, fu) - smoothstep(m + winW + uSill.z - wu, m + winW + uSill.z + wu, fu);
      float s1 = winZ - uSill.x;
      float sY = smoothstep(s1 - uSill.y - wy, s1 - uSill.y + wy, fy) - smoothstep(s1 - wy, s1 + wy, fy);
      float sill = mix(sU, min((winW + 2.0 * uSill.z) / st.x, 1.0), blurU) * mix(sY, uSill.y / uFloor, blurY);
      float sillOn = det.x * step(0.001, winW);
      // 帶狀陽台風格:每層樓板處加一條微暗水平線強化樓層節奏
      float slabLine = ((kind == ${KIND.Apartment} || kind == ${KIND.Commercial}) && styleHash < 0.35)
        ? (1.0 - smoothstep(0.14 - wy, 0.14 + wy, fy)) * (1.0 - blurY) * (1.0 - isPlain)
        : 0.0;

      float windows = aboveGround * (1.0 - isPlain) * (1.0 - max(shop, vFacade.y) * step(y, uFloor));
      if (vFacade.x > 0.5 && fl >= vFacade.x) windows = 0.0;
      glass *= windows;
      frame *= windows;
      inner *= windows;
      sill *= sillOn * windows;
      if (isPlain > 0.5 && glow < 0.5 && u < -0.75 && u > -2.75 && y >= 0.0) {
        float panel = abs(fract((-1.0 - u) * 2.0 + 0.5) - 0.5);
        float rail = 1.0 - smoothstep(0.016 - 2.0 * wu, 0.016 + 2.0 * wu, panel);
        float rib = 1.0 - smoothstep(0.006 - wy, 0.006 + wy, abs(mod(y, 0.095) - 0.0475));
        diffuseColor.rgb *= 1.0 - 0.33 * rail * (1.0 - smoothstep(0.01, 0.04, wu))
          - 0.16 * rib * (1.0 - smoothstep(0.012, 0.04, wy));
      }

      // 遠處整體再淡一點,避免平均色讓遠景發灰
      float fade = 1.0 - 0.5 * smoothstep(0.3, 1.0, wy);
      diffuseColor.rgb *= 1.0 - 0.10 * slabLine * vertical * aboveGround * fade;
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(diffuseColor.rgb, vec3(1.0), uSillLighten), sill * vertical * fade);
      // 中框採比外框暗的鋁色，避免整排開窗在日光下連成白格。
      vec3 frameColor = uFrameColor * (1.0 - 0.52 * sash);
      if (district == ${DISTRICT.seventh}) frameColor = mix(frameColor, vec3(0.13, 0.19, 0.24), curtainWall);
      if (district == ${DISTRICT.central}) frameColor = mix(frameColor,
        mix(vec3(0.115, 0.065, 0.043), vec3(0.18, 0.22, 0.20), styleHash), facadeWeight);
      diffuseColor.rgb = mix(diffuseColor.rgb, frameColor, frame * vertical * fade);
      diffuseColor.rgb = mix(diffuseColor.rgb, glassColor, uStrength * inner * vertical * fade);
      ${DISTRICT_WINDOWS}
      ${HOME_DETAIL}
      ${STYLE_DETAIL}
      // 斜坡低側裸露的裙腳：水泥色基座及水平伸縮縫。僅使用外牆本地高度，不移動屋頂或樓層。
      if (y < 0.0 && isPlain < 0.5 && vertical > 0.0) {
        float course = ${SHOP_OPENING.retainingCourse};
        float lineY = abs(mod(-y + 0.5 * course, course) - 0.5 * course);
        float joint = (1.0 - smoothstep(0.022 - wy, 0.022 + wy, lineY)) * (1.0 - smoothstep(0.08, 0.22, wy));
        vec3 base = mix(diffuseColor.rgb, vec3(0.43, 0.45, 0.44), 0.42) * (0.84 - 0.16 * joint);
        diffuseColor.rgb = mix(diffuseColor.rgb, base, vertical * smoothstep(0.0, 0.16, -y));
      }
      // ---- 夜景(0042):部分窗戶亮燈(暖黃 / 冷白混合)、沒亮的玻璃變暗、一樓營業店面與橫招牌發光 ----
      if (uNight > 0.0) {
        ${NIGHT_WINDOWS}
        ${STYLE_NIGHT}
      }
      // 只有實際店層及特殊騎樓柱面需要店面參數。保持導數計算在分支外。
      if ((shop > 0.0 && vertical > 0.0 && y > -wy && y < uShopH + wy)
          || (uNight > 0.0 && u < -3.0 && isPlain > 0.5)) {
        // ---- 台灣特色一樓騎樓店面(層次一:彩色橫式招牌帶 + 騎樓柱列 + 走廊內縮陰影 + 玻璃櫥窗/鐵捲門變化) ----
        float isTemple = (kind == ${KIND.Temple}) ? 1.0 : 0.0;
        float shopFloor = shop * aboveGround * (1.0 - smoothstep(uShopH - wy, uShopH + wy, y));
        float fasciaBot = 2.32;
        float fasciaBand = shop * (1.0 - isTemple) * aboveGround
          * smoothstep(fasciaBot - wy, fasciaBot + wy, y)
          * (1.0 - smoothstep(uShopH - wy, uShopH + wy, y));
        float arcadeBand = shopFloor * (1.0 - smoothstep(fasciaBot - wy, fasciaBot + wy, y));
        float bay = floor(u / uPillarGap);
        float pu = mod(u, uPillarGap);
        float pillar = 1.0 - smoothstep(uPillarW - wu, uPillarW + wu, pu);
        pillar = mix(pillar, uPillarW / uPillarGap, smoothstep(0.12, 0.3, wu / uPillarGap));
        // 騎樓柱旁微暗凹影,營造柱列立體感
        float pillarEdge = smoothstep(uPillarW - wu, uPillarW + wu, pu) * (1.0 - smoothstep(uPillarW + 0.18 - wu, uPillarW + 0.18 + wu, pu))
          + smoothstep(uPillarGap - 0.18 - wu, uPillarGap - 0.18 + wu, pu);
        // 依 seed 決定每棟店面的台灣橫招牌色(珊瑚紅、寶藍、翠綠、暖黃、米白、暖橘)
        float sc = mod(floor(seed * 0.73 + bay * 0.25), 6.0);
        vec3 fasciaCol = (sc < 0.5) ? vec3(0.84, 0.28, 0.22)
          : (sc < 1.5) ? vec3(0.18, 0.42, 0.78)
          : (sc < 2.5) ? vec3(0.18, 0.54, 0.36)
          : (sc < 3.5) ? vec3(0.88, 0.68, 0.22)
          : (sc < 4.5) ? vec3(0.92, 0.90, 0.85)
          : vec3(0.85, 0.46, 0.20);
        // 橫招牌中央細白字帶意象(純色塊,遠距自動淡出不閃爍)
        float signStripe = smoothstep(2.54 - wy, 2.54 + wy, y) * (1.0 - smoothstep(2.82 - wy, 2.82 + wy, y))
          * smoothstep(0.25, 0.35, pu / uPillarGap) * (1.0 - smoothstep(0.75, 0.85, pu / uPillarGap)) * (1.0 - blurU);
        vec3 stripeCol = (sc > 3.5 && sc < 4.5) ? vec3(0.75, 0.22, 0.18) : vec3(0.98, 0.97, 0.94);
        fasciaCol = mix(fasciaCol, stripeCol, signStripe * 0.75);
        if (district == ${DISTRICT.fengjia}) {
          float stripe = smoothstep(0.0, 0.1 + wu, sin(u * 10.0));
          fasciaCol = mix(fasciaCol, vec3(0.96,0.76,0.45), stripe * 0.8 * (1.0 - smoothstep(0.04, 0.18, wu)));
        } else if (style == ${DISTRICT.boutique}) {
          fasciaCol = mix(vec3(0.055, 0.06, 0.068), vec3(0.17, 0.125, 0.08), step(0.62, styleHash));
        } else if (style == ${DISTRICT.grove} || style == ${DISTRICT.dorm} || style == ${DISTRICT.louver} || aged) {
          // 草悟道與磚造老屋的店面沒有彩色橫招帶，只留木板或素牆。
          fasciaCol = mix(diffuseColor.rgb * 0.94, vec3(0.27, 0.16, 0.09), step(0.45, styleHash));
        } else if (heritage > 0.5) {
          fasciaCol = diffuseColor.rgb * (0.90 + 0.12 * step(2.96, y));
        } else if (district == ${DISTRICT.central}) {
          fasciaCol = mix(fasciaCol, vec3(0.16,0.065,0.035), 0.76);
        }
        // 騎樓柱內:隨機分為「明亮玻璃店面」與「台灣灰白鐵捲門」(約 3 成拉下鐵捲門)
        float bayHash = fract(sin(dot(vec2(bay, seed), vec2(41.3, 19.7))) * 43758.5453);
        float trade = 0.0;
        float isShutter = (1.0 - isTemple) * step(0.68, bayHash);
        if (uNight > 0.0 && shopFloor > 0.0 && isTemple < 0.5) {
          trade = shopBrightness(seed, bay, style);
          isShutter = 1.0 - step(0.01, trade);
        }
        float shutterSlat = 0.92 + 0.08 * sin(y * 34.0) * (1.0 - smoothstep(0.08, 0.22, wy));
        vec3 bayCol = mix(uShopColor, vec3(0.56, 0.58, 0.60) * shutterSlat, isShutter);
        // 捲門兩側導軌、底部壓條和提把。只在既有閉店開間顯示，沿用店面開關與柱列。
        if (isShutter > 0.5 && arcadeBand > 0.0 && vertical > 0.0 && nearFacade > 0.0 && det.y > 0.0) {
          float across = pu - 0.5 * (uPillarW + uPillarGap);
          float edge = min(pu - uPillarW, uPillarGap - pu);
          float guide = 1.0 - smoothstep(0.090 - wu, 0.090 + wu, edge);
          float baseRail = 1.0 - smoothstep(0.17 - wy, 0.17 + wy, y);
          float handle = (1.0 - smoothstep(0.14 - wu, 0.14 + wu, abs(across)))
            * (1.0 - smoothstep(0.036 - wy, 0.036 + wy, abs(y - 0.47)));
          vec3 enamel = mix(vec3(0.90, 0.94, 0.99), vec3(1.02, 0.95, 0.86), step(0.83, bayHash));
          bayCol *= mix(vec3(1.0), enamel * (1.0 - 0.44 * max(guide, baseRail) - 0.75 * handle), nearFacade);
        }
        // 騎樓在幾何上仍是可碰撞的牆。駕駛視距內用公尺尺度畫玻璃門、反光窗楣與下框。
        // y、u 的導數已於條件式外計算；屋頂、傢俱、遠景、鐵捲門及廟宇不進入這段細節。
        float shopLight = 1.0;
        if (arcadeBand > 0.0 && isTemple < 0.5 && isShutter < 0.5 && vertical > 0.0 && max(wu, wy) < 0.30) {
          float detail = 1.0 - smoothstep(0.065, 0.30, max(wu, wy));
          float openU = pu - uPillarW;
          float bayW = uPillarGap - uPillarW;
          float doorW = ${SHOP_OPENING.width};
          float doorX = mix(openU, bayW - openU, step(0.34, bayHash));
          float door = 1.0 - smoothstep(doorW - wu, doorW + wu, doorX);
          float halfW = ${SHOP_OPENING.frame} * 0.5;
          float jamb = 1.0 - smoothstep(halfW - wu, halfW + wu, abs(doorX - doorW));
          float head = 1.0 - smoothstep(halfW - wy, halfW + wy, abs(y - ${SHOP_OPENING.height}));
          float plinth = (1.0 - door) * (1.0 - smoothstep(${SHOP_OPENING.plinth} - wy, ${SHOP_OPENING.plinth} + wy, y));
          float bar = (1.0 - smoothstep(0.026 - wu, 0.026 + wu, abs(doorX - doorW + 0.14)))
            * (1.0 - smoothstep(0.25 - wy, 0.25 + wy, abs(y - 1.1)));
          float trim = max(plinth, max(jamb, head));
          if (district == ${DISTRICT.fengjia} && facadeWeight > 0.0) {
            float split = doorW + (bayW - doorW) * 0.50;
            float narrowFrame = 1.0 - smoothstep(0.055 - wu, 0.055 + wu, abs(doorX - split));
            trim = max(trim, narrowFrame * facadeWeight);
          }
          vec3 pane = mix(bayCol, uGlassLight, 0.14 + 0.24 * smoothstep(1.24, 1.98, y));
          pane *= 1.0 - door * 0.23;
          ${SHOP_DETAIL}
          pane = mix(pane, diffuseColor.rgb * 0.72, trim);
          bayCol = mix(bayCol, mix(pane, vec3(0.78), bar), detail);
          shopLight *= 1.0 - detail * max(trim, 0.8 * bar);
        }
        // 騎樓頂部走廊暗影(2.05–2.32 m) + 柱邊凹影
        float arcadeCeiling = smoothstep(2.02 - wy, 2.30 + wy, y);
        bayCol *= (1.0 - 0.32 * arcadeCeiling) * (1.0 - 0.22 * clamp(pillarEdge, 0.0, 1.0) * (1.0 - blurU));
        ${MARKET_VALANCE}
        // 老街屋的圓拱店門：拱線以上的兩側肩部是牆，不是櫥窗。
        if (heritage > 0.5) {
          float half0 = 0.5 * (uPillarGap - uPillarW);
          float off = (pu - uPillarW - half0) / half0;
          float spring = 2.30 - 0.92 * (1.0 - sqrt(max(0.0, 1.0 - off * off * 0.97)));
          float shoulder = smoothstep(spring - wy, spring + wy, y) * (1.0 - smoothstep(0.12, 0.3, wu));
          float rim = shoulder * (1.0 - smoothstep(spring + 0.15 - wy, spring + 0.15 + wy, y));
          bayCol = mix(bayCol, diffuseColor.rgb * (1.0 + 0.10 * rim - 0.05 * (1.0 - rim)), shoulder);
          shopLight *= 1.0 - shoulder;
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, bayCol, arcadeBand * (1.0 - pillar) * vertical * fade);
        diffuseColor.rgb = mix(diffuseColor.rgb, fasciaCol, fasciaBand * vertical * fade);
        if (uNight > 0.0) {
          ${NIGHT_STORES}
        }
      }
    }
    totalEmissiveRadiance += diffuseColor.rgb * uSignGlow * glow * uNight;
    // 牆腳壓暗(假的環境光遮蔽):貼地處最暗,往上 AO_HEIGHT 公尺內漸亮,建築才像「站」在地上
    diffuseColor.rgb *= mix(1.0 - uAoStrength, 1.0, smoothstep(0.0, uAoHeight, max(y, 0.0)) * vertical + (1.0 - vertical));
  }`;

/** 夜景參數(0042):所有建築材質共用同一組物件,setBuildingNight 改值就全部生效 */
export const NIGHT_UNIFORMS = {
  uNight: { value: 0 },
  uLit: { value: [...NIGHT.lit] },
  uWinWarm: { value: new THREE.Color(NIGHT.warm) },
  uWinCool: { value: new THREE.Color(NIGHT.cool) },
  uWarmShare: { value: NIGHT.warmShare },
  uWinGlow: { value: NIGHT.windowGlow },
  uNightGlass: { value: new THREE.Color(NIGHT.glass) },
  uShopGlowColor: { value: new THREE.Color(NIGHT.shop).multiplyScalar(NIGHT.shopGlow) },
  uSignGlow: { value: NIGHT.sign },
};

export function setBuildingNight(on: boolean) {
  NIGHT_UNIFORMS.uNight.value = on ? 1 : 0;
}

/** look = 'old' 時用 0023 之前的窗格、不畫窗台線與反光(網址 ?bld=old) */
export function createBuildingMaterial(look: BuildingLook = 'fps'): THREE.MeshLambertMaterial {
  const old = look === 'old';
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const color = (hex: string) => new THREE.Color(hex);
  // 同材質在陰影、實例化等變體間共享設定，保留夜間 uniform 的即時引用。
  const uniforms = {
    uGrain: { value: pavementGrain() },
    uSigns: { value: signArray() },
    uFloor: { value: FLOOR_HEIGHT },
    uAoHeight: { value: AO_HEIGHT },
    uAoStrength: { value: AO_STRENGTH },
    uWinStyle: { value: (old ? WINDOW_STYLE_OLD : WINDOW_STYLE).map((s) => new THREE.Vector4(...s)) },
    uDetail: { value: FACADE_DETAIL.map(([a, b]) => (old ? new THREE.Vector2(0, 0) : new THREE.Vector2(a, b))) },
    uGlintFrac: { value: WINDOW_GLINT_FRAC },
    uSill: { value: new THREE.Vector3(SILL_DROP, SILL_H, SILL_OVERHANG) },
    uSillLighten: { value: SILL_LIGHTEN },
    uToneMin: { value: WINDOW_TONE_MIN },
    uToneMax: { value: WINDOW_TONE_MAX },
    uStrength: { value: PALETTE.windowStrength },
    uFrameW: { value: PALETTE.windowFrame ? WINDOW_FRAME_W : 0 },
    uFrameColor: { value: color(PALETTE.windowFrame ?? '#ffffff') },
    uGlassDark: { value: color(PALETTE.glassDark) },
    uGlassLight: { value: color(PALETTE.glassLight) },
    uShopColor: { value: color(PALETTE.shopfront) },
    uShopH: { value: SHOP_HEIGHT },
    uPillarW: { value: SHOP_PILLAR_W },
    uPillarGap: { value: SHOP_PILLAR_GAP },
    ...NIGHT_UNIFORMS,
  };
  mat.customProgramCacheKey = () => 'city-facade-v35';
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aWall;\nvarying vec2 vStreetXZ;\nvarying float vPaving;\nvarying vec2 vWall;\nvarying vec2 vFacade;\nvarying float vBandY;\nvarying float vCivilY; varying float vUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vStreetXZ = (modelMatrix * vec4(transformed, 1.0)).xz;
        ${DECK_CLASS}
        float meta = floor(aWall.y / ${FACADE_STRIDE}.0);
        vWall = vec2(aWall.x, mod(aWall.y, ${FACADE_STRIDE}.0));
        vFacade = vec2(mod(meta, ${STREET_FACE}.0), step(${STREET_FACE}.0, meta));
        vBandY = aWall.z;
        vCivilY = (modelMatrix * vec4(transformed, 1.0)).y;
        vUp = normal.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${PAVING_UNIFORMS}
        varying vec2 vWall;
        varying vec2 vFacade;
        varying float vBandY;
        varying float vCivilY; varying float vUp;
        uniform highp sampler2DArray uSigns;
        ${SHOP_BRIGHTNESS_GLSL}
        uniform float uFloor, uAoHeight, uAoStrength, uToneMin, uToneMax, uStrength, uShopH, uPillarW, uPillarGap, uFrameW;
        uniform vec3 uFrameColor;
        uniform vec4 uWinStyle[${KIND_COUNT}];
        uniform vec2 uDetail[${KIND_COUNT}];
        uniform float uGlintFrac, uSillLighten;
        uniform vec3 uSill;
        uniform vec3 uGlassDark, uGlassLight, uShopColor;
        uniform float uNight, uWarmShare, uWinGlow, uSignGlow;
        uniform float uLit[${KIND_COUNT}];
        uniform vec3 uWinWarm, uWinCool, uNightGlass, uShopGlowColor;`,
      )
      .replace('#include <color_fragment>', FRAGMENT);
  };
  return mat;
}
