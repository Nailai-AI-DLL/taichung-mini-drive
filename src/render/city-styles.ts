// 一般街區四種建築與新特色區的立面（docs/decisions/0064）。沿用同一個材質，依樣式代碼加細節。
// style 為原始樣式，district 為對回的所屬區域。大面積的框線取距離平均，小格紋依像素大小淡出。
import { DISTRICT } from '../world/gen/district';

const is = (...ids: number[]) => ids.map((id) => `style == ${id}`).join(' || ');
/** 樣式 → 所屬區域。沒有列出的樣式一律視為一般街區。 */
export const STYLE_DISTRICT = /* glsl */ `
    int style = district;
    if (style == ${DISTRICT.heritage}) district = ${DISTRICT.central};
    else if (style == ${DISTRICT.gilded}) district = ${DISTRICT.seventh};
    else if (style > ${DISTRICT.heritage}) district = ${DISTRICT.neutral};
    // 新樣式自己畫立面，不套用一般住宅的磁磚、鐵窗與陽台。
    bool plainHome = !(${is(DISTRICT.dorm, DISTRICT.louver, DISTRICT.modern, DISTRICT.metal, DISTRICT.tower, DISTRICT.classic)});
    bool caged = style == ${DISTRICT.grille};
`;

/** 窗型：週期、窗寬、窗下緣、窗上緣。 */
export const STYLE_WINDOWS = /* glsl */ `
      if (uFrameW > 0.0) {
        if (style == ${DISTRICT.modern}) { st.x = 4.4; winW = 3.0; winZ = 0.42; st.w = 2.72; }
        else if (style == ${DISTRICT.metal}) { st.x = 4.2; winW = 1.7; winZ = 1.25; st.w = 2.25; }
        else if (style == ${DISTRICT.tower}) { st.x = 3.3; winW = 2.5; winZ = 0.5; st.w = 2.74; }
        else if (style == ${DISTRICT.classic}) { st.x = 3.0; winW = 1.5; winZ = 0.7; st.w = 2.6; }
        else if (style == ${DISTRICT.louver}) { st.x = 3.4; winW = 2.7; winZ = 0.5; st.w = 2.75; }
        else if (style == ${DISTRICT.dorm}) { st.x = 3.6; winW = 2.1; winZ = 0.86; st.w = 2.3; }
        else if (style == ${DISTRICT.pebble}) { winW = min(winW, 2.5); }
      }
`;

/** 玻璃、窗框與住宅細節之後，夜間燈光之前。 */
export const STYLE_DETAIL = /* glsl */ `
  if (style > ${DISTRICT.heritage} && uFrameW > 0.0 && isPlain < 0.5 && glow < 0.5 && vertical > 0.0 && aboveGround > 0.0) {
    float px = max(wu, wy);
    float wallOnly = vertical * aboveGround * (1.0 - glass);
    float upper = max(windows, 0.0);
    float fine = 1.0 - smoothstep(0.018, 0.075, px);
    float broad = 1.0 - smoothstep(0.10, 0.42, px);
    float midU = abs(fu - 0.5 * st.x);
    vec3 skin = diffuseColor.rgb;
    if (caged && upper > 0.0 && fl >= 1.0) {
      // 白色花格鐵窗：外框、直桿、上下兩排菱形花，下緣外凸的花台。
      float halfW = 0.5 * winW + 0.10, low = winZ - 0.14, high = st.w + 0.05;
      float zone = (1.0 - smoothstep(halfW - wu, halfW + wu, midU)) * smoothstep(low - wy, low + wy, fy) * (1.0 - smoothstep(high - wy, high + wy, fy));
      float edge = max(smoothstep(halfW - 0.07 - wu, halfW - 0.07 + wu, midU),
        max(1.0 - smoothstep(low + 0.06 - wy, low + 0.06 + wy, fy), smoothstep(high - 0.06 - wy, high - 0.06 + wy, fy)));
      vec2 cell = vec2(abs(fract((fu - 0.5 * st.x) / 0.21) - 0.5) * 0.21, abs(fract((fy - low) / 0.34) - 0.5) * 0.34);
      float rod = 1.0 - smoothstep(0.013 - wu, 0.013 + wu, 0.105 - cell.x);
      float diamond = 1.0 - smoothstep(0.014 - px, 0.014 + px, abs(cell.x / 0.105 + cell.y / 0.17 - 0.72) * 0.09);
      float flower = diamond * max(step(fy, low + 0.72), step(high - 0.42, fy));
      float bars = zone * max(edge * broad, max(rod, flower) * fine * 0.92);
      // 遠看退成窗面上一層淡白。
      bars = max(bars, zone * 0.20 * (1.0 - fine));
      vec3 iron = styleHash < 0.62 ? vec3(0.83, 0.83, 0.78) : styleHash < 0.82 ? vec3(0.42, 0.58, 0.50) : vec3(0.45, 0.55, 0.64);
      skin = mix(skin, iron, bars * upper);
      inner *= 1.0 - bars * upper;
      float tray = zone * (1.0 - smoothstep(0.15 - wy, 0.15 + wy, fy - low)) * broad;
      skin *= 1.0 - 0.28 * tray * upper;
    } else if (style == ${DISTRICT.pebble}) {
      // 洗石子：細石顆粒、每層一條分割縫與窗邊抹灰。
      float fleck = textureLod(uGrain, vec2(u, y) * 0.42, clamp(log2(px * 54.0), 0.0, 7.0)).r - 0.5;
      float cut = 1.0 - smoothstep(0.035 - wy, 0.035 + wy, abs(fy - 0.16));
      float band = 1.0 - smoothstep(0.30 - wy, 0.30 + wy, fy);
      skin *= 1.0 + wallOnly * (0.62 * fleck * (1.0 - smoothstep(0.03, 0.12, px)) - 0.24 * cut * broad + 0.10 * band * broad);
    } else if (style == ${DISTRICT.eave} && upper > 0.0) {
      // 窗上一道紅瓦小簷，瓦楞圓弧與簷下陰影。
      float halfW = 0.5 * winW + 0.28, base = st.w + 0.05;
      float span = (1.0 - smoothstep(halfW - wu, halfW + wu, midU)) * upper;
      float h = clamp((fy - base) / 0.40, 0.0, 1.0);
      float tile = span * smoothstep(base - wy, base + wy, fy) * (1.0 - smoothstep(base + 0.40 - wy, base + 0.40 + wy, fy));
      float roll = 0.5 + 0.5 * cos(u * 31.4);
      vec3 clay = mix(vec3(0.47, 0.13, 0.07), vec3(0.60, 0.22, 0.11), roll * fine + 0.5 * (1.0 - fine)) * (1.06 - 0.34 * h);
      skin = mix(skin, clay, tile * broad);
      float shade = span * smoothstep(base - 0.24, base, fy) * (1.0 - smoothstep(base - wy, base + wy, fy));
      skin *= 1.0 - 0.34 * shade * broad;
      inner *= 1.0 - tile;
    } else if (style == ${DISTRICT.modern}) {
      // 新式透天：淺色牆、深灰直板、木格柵與玻璃欄板。
      float strip = 1.0 - smoothstep(0.42 - wu, 0.42 + wu, min(fu, st.x - fu));
      float wood = step(0.45, styleHash);
      float slat = 0.82 + 0.18 * smoothstep(0.35, 0.65, abs(fract(u / 0.13) - 0.5) * 2.0) * fine;
      vec3 panel = mix(vec3(0.115, 0.125, 0.135), vec3(0.36, 0.21, 0.115) * slat, wood);
      skin = mix(skin, panel, strip * wallOnly * mix(1.0, step(1.0, fl), 0.6));
      float slab = 1.0 - smoothstep(0.11 - wy, 0.11 + wy, min(fy, uFloor - fy));
      skin = mix(skin, vec3(0.80, 0.81, 0.80), slab * wallOnly * broad * 0.8);
      float rail = upper * step(1.0, fl) * (1.0 - smoothstep(0.5 * winW - wu, 0.5 * winW + wu, midU)) * (1.0 - smoothstep(1.12 - wy, 1.12 + wy, fy)) * smoothstep(0.16 - wy, 0.16 + wy, fy);
      skin = mix(skin, vec3(0.42, 0.53, 0.56), rail * 0.42 * broad);
      skin = mix(skin, vec3(0.16), rail * smoothstep(1.06 - wy, 1.06 + wy, fy) * broad);
    } else if (style == ${DISTRICT.metal}) {
      // 直紋浪板、每片搭接縫、下緣鏽水。寬立面隔幾間一座鐵捲門。
      float ribs = smoothstep(0.22, 0.62, abs(fract(u / 0.26) - 0.5) * 2.0);
      skin *= 1.0 + (0.20 * ribs - 0.13) * wallOnly * (1.0 - smoothstep(0.045, 0.14, wu));
      float lap = 1.0 - smoothstep(0.022 - wy, 0.022 + wy, abs(mod(y, 2.9) - 2.88));
      float sheet = fract(sin(floor(u / 1.04) * 17.3 + floor(y / 2.9) * 5.1 + seed) * 91.7);
      skin *= 1.0 + wallOnly * broad * (0.07 * (sheet - 0.5) - 0.20 * lap);
      float rust = fract(sin(floor(u / 0.52) * 9.1 + seed) * 57.3);
      skin = mix(skin, vec3(0.34, 0.17, 0.08), wallOnly * broad * 0.30 * step(0.80, rust) * (1.0 - smoothstep(0.0, 0.3 + 0.9 * rust, y)));
      float gateId = floor(u / 6.3);
      float gate = step(0.52, fract(gateId * 0.377 + seed * 0.219)) * (1.0 - smoothstep(1.62 - wu, 1.62 + wu, abs(mod(u, 6.3) - 3.15)))
        * (1.0 - smoothstep(2.72 - wy, 2.72 + wy, y));
      float slat = 0.90 + 0.10 * sin(y * 39.0) * fine;
      vec3 door = mix(vec3(0.42, 0.45, 0.47), vec3(0.22, 0.33, 0.40), step(0.7, styleHash)) * slat;
      door *= 1.0 - 0.45 * smoothstep(1.50 - wu, 1.50 + wu, abs(mod(u, 6.3) - 3.15));
      skin = mix(skin, door, gate * vertical * aboveGround);
      inner *= 1.0 - gate;
      // 小氣窗加三支橫鐵條。
      float bar = 1.0 - smoothstep(0.018 - wy, 0.018 + wy, abs(fract((fy - winZ) / 0.28) - 0.5) * 0.28);
      skin = mix(skin, vec3(0.62), glass * (1.0 - gate) * bar * fine);
    } else if (style == ${DISTRICT.tower}) {
      // 深灰牆配白框：每層樓板、每兩開間一支白柱，中間整齊的玻璃欄板陽台。
      float slab = mix(1.0 - smoothstep(0.17 - wy, 0.17 + wy, min(fy, uFloor - fy)), 0.106, blurY);
      float pair = 2.0 * st.x;
      float axis = abs(fract(u / pair + 0.5) - 0.5) * pair;
      float post = mix(1.0 - smoothstep(0.30 - wu, 0.30 + wu, axis), 0.09, smoothstep(0.12, 0.3, wu / pair));
      float white = max(slab, post) * upper;
      vec3 trim = mix(vec3(0.80, 0.81, 0.80), vec3(0.72, 0.66, 0.56), step(0.74, styleHash));
      skin = mix(skin, trim, white);
      inner *= 1.0 - white;
      float porch = upper * step(1.0, mod(floor(u / st.x), 2.0)) * (1.0 - smoothstep(1.16 - wy, 1.16 + wy, fy)) * (1.0 - white);
      skin = mix(skin, vec3(0.34, 0.43, 0.46), porch * 0.62 * broad);
      skin = mix(skin, vec3(0.72), porch * smoothstep(1.08 - wy, 1.08 + wy, fy) * broad);
      inner *= 1.0 - 0.62 * porch * broad;
    } else if (style == ${DISTRICT.classic}) {
      // 仿古典高樓：壁柱、窗楣、每四層一道線腳，底部三層厚重分割石。
      float pair = 2.0 * st.x;
      float axis = abs(fract(u / pair + 0.5) - 0.5) * pair;
      float pilaster = mix(1.0 - smoothstep(0.42 - wu, 0.42 + wu, axis), 0.14, smoothstep(0.12, 0.3, wu / pair));
      float flank = smoothstep(0.32 - wu, 0.32 + wu, axis) * pilaster;
      float cornice = step(3.0, mod(fl, 4.0)) * smoothstep(uFloor - 0.42 - wy, uFloor - 0.42 + wy, fy);
      float hood = (1.0 - smoothstep(0.11 - wy, 0.11 + wy, abs(fy - st.w - 0.16))) * (1.0 - smoothstep(0.5 * winW + 0.2 - wu, 0.5 * winW + 0.2 + wu, midU));
      vec3 cream = vec3(0.86, 0.78, 0.62);
      skin = mix(skin, cream, wallOnly * (0.62 * max(pilaster, max(cornice, hood * broad))));
      skin *= 1.0 - wallOnly * broad * (0.18 * flank + 0.26 * step(3.0, mod(fl, 4.0)) * (1.0 - smoothstep(0.05, 0.16 + wy, abs(fy - uFloor + 0.52))));
      if (fl < 3.0) {
        vec2 stone = vec2(u + 0.45 * mod(floor(y / 0.52), 2.0), y);
        vec2 gap = abs(fract(stone / vec2(0.9, 0.52) + 0.5) - 0.5) * vec2(0.9, 0.52);
        skin *= 1.0 - 0.24 * wallOnly * fine * (1.0 - smoothstep(0.012, 0.022 + px, min(gap.x, gap.y)));
      }
      inner *= 1.0 - max(pilaster, cornice) * upper;
    } else if (style == ${DISTRICT.louver}) {
      // 直條格柵：隔間成組遮在窗前，樓板線露出。
      float group = step(0.42, fract(floor(u / (2.0 * st.x)) * 0.37 + styleHash));
      float fin = mix(smoothstep(0.30, 0.52, abs(fract(u / 0.34) - 0.5) * 2.0), 0.55, smoothstep(0.06, 0.16, wu));
      float slab = 1.0 - smoothstep(0.13 - wy, 0.13 + wy, min(fy, uFloor - fy));
      vec3 blade = styleHash < 0.55 ? vec3(0.50, 0.33, 0.19) : vec3(0.76, 0.74, 0.68);
      float cover = group * fin * upper * (1.0 - slab);
      skin = mix(skin, blade * (0.78 + 0.22 * smoothstep(0.2, 0.9, fract(u / 0.34))), cover);
      skin = mix(skin, vec3(0.80, 0.78, 0.72), slab * wallOnly * broad * 0.7);
      inner *= 1.0 - cover;
    } else if (style == ${DISTRICT.dorm}) {
      // 老宿舍：米黃牆、深色方格木窗、牆腳雨淋板與簷下木樑。
      float outer = 1.0 - smoothstep(0.5 * winW + 0.10 - wu, 0.5 * winW + 0.10 + wu, midU);
      float tallIn = smoothstep(winZ - 0.10 - wy, winZ - 0.10 + wy, fy) * (1.0 - smoothstep(st.w + 0.10 - wy, st.w + 0.10 + wy, fy));
      vec3 timber = vec3(0.105, 0.065, 0.042);
      float casing = outer * tallIn * (1.0 - glass) * upper;
      skin = mix(skin, timber, casing * broad);
      vec2 pane = vec2(abs(fract((fu - 0.5 * st.x) / 0.52 + 0.5) - 0.5) * 0.52, abs(fract((fy - winZ) / 0.36 + 0.5) - 0.5) * 0.36);
      float grid = glass * max(1.0 - smoothstep(0.022 - wu, 0.022 + wu, pane.x), 1.0 - smoothstep(0.022 - wy, 0.022 + wy, pane.y)) * (1.0 - smoothstep(0.03, 0.11, px));
      skin = mix(skin, timber, max(grid, frame * 0.9 * broad));
      inner *= 1.0 - grid;
      float board = (1.0 - smoothstep(0.80 - wy, 0.80 + wy, y)) * wallOnly * (1.0 - shop);
      float lap = smoothstep(0.0, 0.05, mod(y, 0.17));
      skin = mix(skin, vec3(0.20, 0.12, 0.075) * mix(1.0, 0.72 + 0.28 * lap, fine), board);
      float beam = 1.0 - smoothstep(0.12 - wy, 0.12 + wy, uFloor - fy);
      skin = mix(skin, timber * 1.5, beam * wallOnly * broad * step(0.0, y - uFloor * 0.5));
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, skin, vertical);
  }
`;

/** 夜間：七期少數高樓的金色垂直燈帶與頂樓光帶。 */
export const STYLE_NIGHT = /* glsl */ `
  if (style == ${DISTRICT.gilded} && isPlain < 0.5 && vertical > 0.0 && y > uFloor * 2.0) {
    float pitch = st.x * 5.0;
    float axis = abs(fract(u / pitch + 0.5) - 0.5) * pitch;
    float band = mix(1.0 - smoothstep(0.13 - wu, 0.13 + wu, axis), 0.05, smoothstep(0.12, 0.45, wu / pitch));
    float crown = vFacade.x > 0.5 ? smoothstep(vFacade.x * uFloor - 0.75 - wy, vFacade.x * uFloor - 0.75 + wy, y) : 0.0;
    totalEmissiveRadiance += vec3(1.0, 0.66, 0.24) * vertical * max(band * 0.95, crown * 0.7);
  } else if (style == ${DISTRICT.classic} && isPlain < 0.5 && vertical > 0.0 && vFacade.x > 0.5) {
    // 仿古典高樓只打亮頂部四層。
    float rise = smoothstep((vFacade.x - 4.0) * uFloor, vFacade.x * uFloor, y);
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.80, 0.48) * 0.42 * rise * vertical * (1.0 - inner);
  }
`;
