// node tools/research/verify-scale-9.mjs [9A 輸出目錄]
import { verifySectionRelease } from './verify-section-release.mjs';
const dir = process.argv[2] ?? 'docs/qa/taichung-9-2026-12-13/scale';
console.log(verifySectionRelease(dir, '8A', 50).report);
