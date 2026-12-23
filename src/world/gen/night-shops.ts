// 夜間營業是穩定的街景推估，沒有商家的真實營業時間。
// 門面著色器、橫招和地面光暈共用建物代碼與店格，不以相機或時間亂數決定開關。
import { DISTRICT } from './district';
import { CODE_DISTRICT, unpackBuildingCode } from './mesh';

const MOD = 251;
// 逢甲商圈幾乎全亮（約 96%，Cooper 2026-12-22 指定），一中街約 88%，其他街廓約六成。
const MARKET = 241, CAMPUS = 221, CITY = 149;
const FIRST = 73, STEP = 107, CROSS = 17, CURVE = 19;

export function shopBrightness(code: number, bay: number) {
  const { seed } = unpackBuildingCode(code);
  const ticket = (seed * FIRST + bay * (STEP + seed * CROSS + bay * CURVE)) % MOD;
  const style = Math.floor(code / CODE_DISTRICT);
  const limit = style === DISTRICT.fengjia ? MARKET : style === DISTRICT.campus ? CAMPUS : CITY;
  return ticket < limit ? 0.58 + (ticket % 8) * 0.06 : 0;
}

// 小整數取餘數在 CPU 和高精度片段著色器有相同結果，避免 sin 雜湊的跨裝置落差。
export const SHOP_BRIGHTNESS_GLSL = /* glsl */ `
  float shopBrightness(float seed, float bay, int district) {
    float ticket = mod(seed * ${FIRST}.0 + bay * (${STEP}.0 + seed * ${CROSS}.0 + bay * ${CURVE}.0), ${MOD}.0);
    float limit = district == ${DISTRICT.fengjia} ? ${MARKET}.0 : district == ${DISTRICT.campus} ? ${CAMPUS}.0 : ${CITY}.0;
    return ticket < limit ? 0.58 + mod(ticket, 8.0) * 0.06 : 0.0;
  }
`;
