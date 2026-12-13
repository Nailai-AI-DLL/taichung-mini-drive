import assert from 'node:assert/strict';

// 每版沿用既有斷面及開間的原始配對鍵。不得從新量測反推舊母體大小。
export const sectionBaselines = {
  '5A': { masked: 529 },
  '5B-4': { masked: 526 },
  '6C-2': { profiles: 47, history: 526, masked: 472, entries: [16673, 26552, 307] },
  '7C': {
    profiles: 230,
    history: 472,
    masked: 287,
    entries: [16637, 26471, 279],
    path: 'docs/qa/city-scale-2026-12-12',
  },
  '8A': {
    profiles: 270,
    history: 287,
    masked: 279,
    entries: [16638, 26476, 273],
    path: 'docs/qa/drive-8-2026-12-12/map',
  },
  '9A': {
    profiles: 349,
    history: 279,
    masked: 254,
    entries: [16629, 26440, 271],
    path: 'docs/qa/taichung-9-2026-12-13/scale',
  },
  '10A': {
    profiles: 538,
    history: 254,
    masked: 196,
    entries: [16655, 26452, 271],
    path: 'docs/qa/taichung-10-2026-12-13/sections',
  },
};

// 分開處理舊指令的兩種預設版。只接受可完整核對門面與開間的歷史資料。
export function entryArguments(args, fallback, installable = false) {
  const values = args.filter((v) => !v.startsWith('--'));
  const flags = args.filter((v) => v.startsWith('--') && !(installable && v === '--install'));
  assert(flags.length <= 1, '只能選一個開間基準版本');
  const version = flags[0]?.slice(2).toUpperCase() ?? fallback;
  const record = sectionBaselines[version];
  assert(record?.entries && (!installable || record.path), '不支援的開間基準 ' + version);
  return { values, version, record, install: installable && args.includes('--install') };
}
