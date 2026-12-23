// 沿用同一個 Lambert 材質與局部公尺座標。大色塊先依距離淡出，小格紋另看螢幕像素。
// 這些細節只出現在原有牆面，inner 同時遮住夜間窗光，店門、柱子與招牌圖集不變。
import { DISTRICT } from '../world/gen/district';

// 位於玻璃與框線混色之後、夜間室內光之前。首層門面及女兒牆由 windows 排除。
export const DISTRICT_WINDOWS = /* glsl */ `
  if (curtainWall > 0.0 && windows > 0.0) {
    // 反射方向旋回世界座標，再以寬色帶模擬相鄰樓影和地平線，不需反射貼圖或額外渲染。
    vec3 eye = normalize(vViewPosition);
    #ifndef FLAT_SHADED
      vec3 facing = normalize(vNormal);
    #else
      vec3 facing = eye;
    #endif
    vec3 reflected = reflect(-eye, facing) * mat3(viewMatrix);
    float grazing = 1.0 - clamp(dot(eye, facing), 0.0, 1.0);
    float sky = smoothstep(-0.04, 0.57, reflected.y);
    float stripe = abs(fract(dot(reflected.xz, vec2(1.14, 1.53)) + styleHash) - 0.5);
    float skyline = (1.0 - smoothstep(0.13, 0.22, stripe))
      * (1.0 - smoothstep(0.20, 0.33, reflected.y - 0.22 * styleHash));
    vec3 tint = styleHash < 0.32 ? vec3(0.63, 0.99, 0.92)
      : styleHash < 0.68 ? vec3(0.67, 0.85, 1.0) : vec3(1.0, 0.89, 0.75);
    vec3 mirror = mix(vec3(0.42, 0.59, 0.72), vec3(0.070, 0.25, 0.45), sky);
    mirror = mix(mirror, vec3(0.065, 0.125, 0.19), 0.90 * skyline);
    mirror *= tint * (0.70 + 0.24 * tone + 0.85 * grazing * grazing);
    // 每三或五格形成一組金屬主立挺。細接縫先淡出，樓層背襯和大面積反射保留。
    float span = st.x * (styleHash < 0.48 ? 3.0 : 5.0);
    float axis = abs(fract(u / span + 0.5) - 0.5) * span;
    float upright = (1.0 - smoothstep(0.25 - wu, 0.25 + wu, axis)) * (1.0 - smoothstep(0.14, 0.65, wu));
    float bevel = 1.0 - smoothstep(0.115 - wu, 0.115 + wu, axis);
    float join = (1.0 - smoothstep(0.052 - wu, 0.052 + wu, min(fu, st.x - fu)))
      * (1.0 - smoothstep(0.039, 0.20, wu));
    float spandrel = 1.0 - smoothstep(0.31 - wy, 0.31 + wy, min(fy, uFloor - fy));
    spandrel = mix(spandrel, 0.19, blurY);
    vec3 panel = mirror * (1.0 - 0.43 * spandrel) * (1.0 - 0.56 * join);
    vec3 metal = mix(vec3(0.060, 0.085, 0.115), tint * 0.79, bevel);
    vec3 wall = mix(panel * (1.0 - 0.66 * uNight), metal, upright);
    diffuseColor.rgb = mix(diffuseColor.rgb, wall, curtainWall * windows * (0.88 - 0.32 * uNight));
    inner *= 1.0 - upright * curtainWall;
  } else if (facadeWeight > 0.0 && windows > 0.0) {
    float localFace = facadeWeight * windows;
    if (district == ${DISTRICT.central}) {
      // 一層 16 皮錯縫磚。灰縫和顆粒各自淡出，牆角延續原材質色票。
      if (glass < 1.0) {
        float stone = 1.0 - smoothstep(0.22 - wy, 0.22 + wy, min(fy, uFloor - fy));
        float courseY = fy * 16.0 / uFloor;
        vec2 grid = vec2(u * 2.0 + 0.5 * mod(floor(courseY), 2.0), courseY);
        vec2 seam = (0.5 - abs(fract(grid) - 0.5)) * vec2(0.5, uFloor / 16.0);
        vec2 grout = 1.0 - smoothstep(vec2(0.012) - vec2(wu, wy), vec2(0.012) + vec2(wu, wy), seam);
        float joint = max(grout.x, grout.y) * (1.0 - smoothstep(0.018, 0.070, max(wu, wy)));
        float patina = (fract(dot(floor(grid), vec2(0.237, 0.613)) + styleHash) - 0.5)
          * (1.0 - smoothstep(0.04, 0.095, max(wu, wy)));
        float fleck = textureLod(uGrain, vec2(u,y) * 0.25, clamp(log2(max(wu,wy) * 32.0), 0.0, 7.0)).r - 0.5;
        vec3 brick = diffuseColor.rgb * vec3(1.05, 0.89, 0.78) * (1.0 + patina * 0.24 + fleck * 0.18);
        brick = mix(brick, vec3(0.67, 0.59, 0.46), 0.53 * joint);
        vec3 grit = mix(diffuseColor.rgb, vec3(0.56, 0.50, 0.40), 0.45) * (1.0 + 0.47 * fleck);
        vec3 skin = mix(brick, grit, stone);
        if (heritage > 0.5) {
          // 洗石子灰泥：細顆粒、壁柱、樓層線腳與窗楣，灰縫只留很淡的水平分割。
          float gapU = mod(u + 0.21, uPillarGap);
          float pilaster = 1.0 - smoothstep(0.42 - wu, 0.42 + wu, gapU);
          float edge = pilaster * smoothstep(0.34 - wu, 0.34 + wu, gapU);
          float cornice = 1.0 - smoothstep(0.26 - wy, 0.26 + wy, fy);
          float under = smoothstep(uFloor - 0.16 - wy, uFloor - 0.16 + wy, fy);
          float hood = (1.0 - smoothstep(0.075 - wy, 0.075 + wy, abs(fy - st.w - 0.12)))
            * (1.0 - smoothstep(winW * 0.5 + 0.14 - wu, winW * 0.5 + 0.14 + wu, abs(fu - 0.5 * st.x))) * step(0.6, styleHash);
          float streak = fract(sin(floor(u * 1.7) * 12.7 + seed) * 43.7) * smoothstep(0.4, 1.0, fy / uFloor);
          skin = diffuseColor.rgb * (1.0 + 0.22 * fleck - 0.07 * streak);
          skin *= 1.0 + 0.11 * max(pilaster * (1.0 - edge), max(cornice, hood)) - 0.20 * edge - 0.20 * under;
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, skin, localFace * (1.0 - glass));
      }
    } else if (district == ${DISTRICT.neutral} && plainHome && !caged && residential && fl >= 1.0) {
      // 每戶陽台欄板有暗底、粉體烤漆上緣與兩側支柱。其餘窗戶為有遮陽板的鋁窗。
      float across = abs(fu - st.x * 0.5);
      float width = min(st.x * 0.5 - 0.10, winW * 0.5 + 0.22);
      float panel = (1.0 - smoothstep(width - wu, width + wu, across)) * localFace;
      float balcony = step(0.35, fract(col * 0.413 + seed * 0.279));
      vec3 trim = mix(vec3(0.80,0.75,0.65), vec3(0.59,0.71,0.72), step(0.5,styleHash));
      if (balcony > 0.0 && fy < 1.35) {
        float cover = smoothstep(0.10 - wy, 0.10 + wy, fy) * (1.0 - smoothstep(1.06 - wy, 1.06 + wy, fy));
        float rail = smoothstep(0.94 - wy, 0.94 + wy, fy);
        float side = smoothstep(width - 0.115 - wu, width - 0.115 + wu, across);
        float foot = 1.0 - smoothstep(0.25 - wy, 0.25 + wy, fy);
        vec3 screen = mix(vec3(0.13, 0.24, 0.26), vec3(0.34, 0.43, 0.41), styleHash);
        vec3 face = mix(screen, trim, max(side, max(foot, rail)));
        diffuseColor.rgb = mix(diffuseColor.rgb, face, panel * cover);
        inner *= 1.0 - panel * cover;
      } else if (balcony < 0.5 && fy > 1.8) {
        float canopy = 1.0 - smoothstep(0.10 - wy, 0.10 + wy, abs(fy - st.w - 0.08));
        float shade = smoothstep(st.w - 0.56, st.w, fy) * (1.0 - smoothstep(st.w, st.w + 0.15, fy));
        diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.42 * shade * panel), trim, canopy * panel);
        inner *= 1.0 - canopy * panel;
      }
    }
  }
`;

// 每格仍只有原本的一扇玻璃門，展示窗用細框分片。布簷遮住上沿，不在騎樓內新增實體。
export const MARKET_VALANCE = /* glsl */ `
  if (district == ${DISTRICT.fengjia} && facadeWeight > 0.0 && shopFloor > 0.0 && isTemple < 0.5) {
    float clothU = clamp((pu - uPillarW) / (uPillarGap - uPillarW), 0.0, 1.0);
    float fold = abs(fract(clothU * 7.0) - 0.5);
    float stripe = 1.0 - smoothstep(0.195 - 2.0 * wu, 0.195 + 2.0 * wu, fold);
    float lip = 2.11 + 0.08 * smoothstep(0.28, 0.50, fold);
    float valance = facadeWeight * smoothstep(lip - wy, lip + wy, y);
    vec3 canvas = bayHash < 0.36 ? vec3(0.72, 0.063, 0.035)
      : bayHash < 0.68 ? vec3(0.025, 0.35, 0.32) : vec3(0.91, 0.42, 0.055);
    vec3 cloth = mix(canvas, vec3(0.99, 0.86, 0.59), stripe * 0.89);
    cloth *= 0.72 + 0.28 * smoothstep(lip, lip + 0.21, y);
    bayCol = mix(bayCol, cloth, valance);
    fasciaCol = mix(fasciaCol, cloth, facadeWeight * (1.0 - pillar));
    shopLight *= 1.0 - valance;
  }
`;
