// 僅用於土地用途底色。所有尺度以公尺表示，起伏為美術推論，沒有畫停車格、車道或實體作物。
// 先在所有片元取導數。遠景與掠射角淡出細線，只保留低頻色差，避免細部隨車速閃爍。
export const LAND_DETAIL = /* glsl */ `
  vec2 dU = dFdx(vLand.xy), dV = dFdy(vLand.xy);
  vec2 px = max(abs(dU) + abs(dV), vec2(0.0001));
  float field = vLand.z;
  float fine = textureGrad(uGrain, vLand.xy/3.1, dU/3.1, dV/3.1).r - 0.5;
  float speckle = textureGrad(uGrain, vLand.xy/85.0, dU/85.0, dV/85.0).r - 0.5;
  float shade = textureGrad(uGrain, vLand.xy/930.0, dU/930.0, dV/930.0).r - 0.5;
  float tone = fine*0.38 + speckle*0.08 + shade*0.20;
  if(field < 1.5) {
    // 地面停車場的瀝青色斑。寬而不規則的色帶與亮白的道路標線分開。
    vec2 grain = vec2(1400.0, 196.0);
    tone += (textureGrad(uGrain, vLand.xy/grain, dU/grain, dV/grain).r-0.5)*0.135;
  } else if(field < 3.5) {
    // 校園及廠區低對比鋪裝。取整塊板面中心的色差，細縫早於板塊明暗淡出。
    float slab = field < 2.5 ? 2.1 : 3.6;
    vec2 grid = vLand.xy/slab;
    vec2 edges = abs(fract(grid+0.5)-0.5)*slab;
    vec2 seam = (1.0-smoothstep(vec2(0.012)-px*0.5,vec2(0.012)+px*0.5,edges))
      * (1.0-smoothstep(vec2(0.02),vec2(0.25),px));
    float blocks = textureLod(uGrain, (floor(grid)+0.5)/128.0,0.0).r-0.5;
    tone += blocks*0.087*(1.0-smoothstep(0.08,0.58,max(px.x,px.y))) - 0.29*max(seam.x,seam.y);
  } else if(field < 4.5) {
    tone += speckle*0.115 + shade*0.16;
  } else {
    // 畦紋及果園的點狀植被，隨每塊田的長邊轉向，靠近地平線時保留塊面。
    float spacing = field > 6.5 ? 4.3 : (field > 5.5 ? 0.38 : 0.88);
    float variation = 1.0-smoothstep(0.11,0.47,px.y/spacing);
    float row = cos(vLand.y * (6.2831853/spacing))*variation;
    if (field>6.5) row *= (0.5+0.5*cos(vLand.x*(6.2831853/spacing))) * (1.0-smoothstep(0.12,0.47,px.x/spacing));
    vec2 grain = vec2(1800.0,235.0);
    tone += (textureGrad(uGrain, vLand.xy/grain, dU/grain, dV/grain).r-0.5)*0.25;
    tone += row*0.16 + shade*0.13 + speckle*0.14;
  }
  diffuseColor.rgb *= 1.0 + tone;
`;
