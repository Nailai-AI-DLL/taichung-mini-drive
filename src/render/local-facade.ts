import { DISTRICT } from '../world/gen/district';

// 局部座標以公尺計。只在既有住宅窗層描繪，避免改變樓高與門口淨空。
export const HOME_DETAIL = /* glsl */ `
  if (heritage < 0.5 && plainHome && nearFacade > 0.0 && windows > 0.0 && fl >= 1.0 && residential && det.x > 0.5
      && vertical > 0.0 && district != ${DISTRICT.seventh} && district != ${DISTRICT.shuinan}
      && district != ${DISTRICT.industrial}) {
    float weight = nearFacade * vertical * windows;
    float px = max(wu, wy);
    float fineHome = 1.0 - smoothstep(0.014, 0.052, px);
    float unitKey = fract(seed * 0.217 + col * 0.653 + fl * 0.471);
    float oldHome = max(step(0.53, styleHash), district == ${DISTRICT.central} || caged ? 1.0 : 0.0);
    // 外牆小口磚，沿連續牆面排列。新樓改用大面磚。
    vec2 tile = mix(vec2(0.45, 0.30), vec2(0.22, 0.105), oldHome);
    vec2 joint = abs(fract(vec2(u,y) / tile + 0.5) - 0.5) * tile;
    float seam = 1.0 - smoothstep(0.002, 0.006 + px, min(joint.x, joint.y));
    diffuseColor.rgb *= 1.0 - 0.14 * seam * fineHome * weight * (1.0 - glass);
    float mid = abs(fu - st.x * 0.5);
    float span = 1.0 - smoothstep(winW * 0.5 + 0.06 - wu, winW * 0.5 + 0.06 + wu, mid);
    float pitchHome = mix(0.19, 0.145, oldHome);
    float barX = abs(fract((fu - st.x * 0.5) / pitchHome + 0.5) - 0.5) * pitchHome;
    float rods = (1.0 - smoothstep(0.011 - wu, 0.011 + wu, barX)) * fineHome;
    float railTop = mix(1.14, st.w - 0.10, oldHome);
    float rails = 1.0 - smoothstep(0.032 - wy, 0.032 + wy, abs(fy - railTop));
    float bars = caged ? 0.0 : span * max(rails, rods * step(mix(0.23,winZ,oldHome), fy) * step(fy, railTop));
    float slab = span * (1.0 - smoothstep(0.09 - wy, 0.09 + wy, abs(fy - 0.17))) * (1.0 - oldHome);
    float hood = span * oldHome * (1.0 - smoothstep(0.065 - wy, 0.065 + wy, abs(fy - st.w - 0.11)));
    float cover = weight * max(bars, max(slab, hood));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.085,0.10,0.11),vec3(0.32,0.39,0.38),max(hood,slab)),cover);
    inner *= 1.0 - cover;
    // 窗台下冷氣室外機、風扇格柵與側邊排水管。
    if (winZ > 0.65 && st.x > 1.6 && unitKey > 0.58) {
      vec2 ac = vec2(fu - 0.59, fy - 0.34);
      vec2 box = 1.0 - smoothstep(vec2(0.40,0.25)-px, vec2(0.40,0.25)+px, abs(ac));
      float fan = 1.0 - smoothstep(0.19-px, 0.19+px, length(ac+vec2(0.10,0.0)));
      float grille = 0.14 * cos(ac.y * 145.0) * fineHome;
      float pipe = (1.0 - smoothstep(0.025-wu, 0.025+wu, abs(fu-0.10))) * step(0.34,fy);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45), pipe * weight);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.64,0.63,0.57) * (1.0 - fan * (0.76 + grille)), box.x * box.y * weight);
    }
  }
`;

// 展示窗後的第二層以視線沿牆分量產生有限視差，不移動入口或遮擋門把。
export const SHOP_DETAIL = /* glsl */ `
  if (nearFacade > 0.0 && det.y > 0.0) {
    float visiblePane = (1.0 - door) * (1.0 - trim) * (1.0 - pillar) * nearFacade;
    vec3 sight = normalize(vViewPosition);
    float slide = 0.0;
    #ifndef FLAT_SHADED
      vec3 wallNormal = vNormal * mat3(viewMatrix);
      vec3 eyeRay = sight * mat3(viewMatrix);
      slide = dot(eyeRay.xz, vec2(wallNormal.z, -wallNormal.x)) * 0.42;
    #endif
    float displayX = doorX - doorW + slide * mix(1.0, -1.0, step(0.34,bayHash));
    float back = smoothstep(-wu, 0.12 + wu, displayX)
      * (1.0 - smoothstep(bayW-doorW-0.12-wu, bayW-doorW+wu, displayX));
    float stall = district == ${DISTRICT.fengjia} ? 1.0 : step(0.73, fract(seed * 0.317 + bay));
    float cabinet = 1.0 - smoothstep(0.91-wy, 0.96+wy, y);
    float spacing = mix(0.38, 0.63, stall);
    float rack = abs(fract((y-0.27)/spacing+0.5)-0.5)*spacing;
    float shelf = 1.0 - smoothstep(0.021-wy,0.021+wy,rack);
    float item = floor(displayX / 0.21);
    float hue = fract(item*0.718 + floor((y-0.27)/spacing)*0.315 + bayHash);
    float goods = smoothstep(0.015,0.045+wu,abs(fract(displayX / 0.21)-0.5)*0.21)
      * (1.0-smoothstep(0.12-wy,0.16+wy,mod(y-0.27,spacing))) * (1.0-smoothstep(0.03,0.08,wu));
    vec3 stock = mix(vec3(0.42,0.19,0.07),vec3(0.16,0.36,0.38),hue);
    vec3 behind = mix(pane*0.76, stock, 0.73*goods);
    behind = mix(behind, vec3(0.10,0.075,0.05), max(shelf,stall*cabinet));
    float ceiling = smoothstep(1.92,2.08,y);
    behind = mix(behind,vec3(0.36,0.34,0.29),ceiling);
    float reflection = smoothstep(1.16,1.45,y+slide*0.37);
    pane = mix(pane, behind * (0.42+0.58*back) + vec3(0.06,0.09,0.12)*reflection, visiblePane);
    shopLight *= 1.0 - visiblePane * max(0.65*stall*cabinet,0.45*shelf);
  }
`;
