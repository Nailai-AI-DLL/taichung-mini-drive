import type { DirectionalLight } from 'three';
import type { FxName } from '../config/look';

export type GraphicsQuality = 'low' | 'balanced' | 'high';
export const DEFAULT_QUALITY: GraphicsQuality = 'balanced';

// 只調 3D 畫布。平衡保留路面標線解析度、抗鋸齒與夜景泛光，高畫質另開環境光遮蔽。
export const QUALITY_PRESETS = {
  low:      { maxDpr: 1, shadowSize: 1024, fx: { gtao: false, bloom: false } },
  balanced: { maxDpr: 2, shadowSize: 2048, fx: { gtao: false, bloom: true } },
  high:     { maxDpr: 2, shadowSize: 2048, fx: { gtao: true,  bloom: true } },
} as const satisfies Record<GraphicsQuality, { maxDpr: number; shadowSize: number; fx: Partial<Record<FxName, boolean>> }>;

export function renderDpr(quality: GraphicsQuality, deviceDpr: number, width = 0, height = 0) {
  // Bound the 3D buffer separately from CSS and HUD resolution.
  const pixels = {low: 1920*1080, balanced: 2560*1440, high: 3840*2160}[quality];
  const limit = Math.sqrt(pixels / Math.max(1, width * height));
  return Math.min(deviceDpr, QUALITY_PRESETS[quality].maxDpr, limit);
}

export function setShadowQuality(sun: DirectionalLight, quality: GraphicsQuality) {
  const size = QUALITY_PRESETS[quality].shadowSize;
  const shadow = sun.shadow;
  if (shadow.mapSize.x === size && shadow.mapSize.y === size) return;
  // three.js 只在尚無貼圖時依 mapSize 配置。切換時釋放前一張，夜間也只初始化一次。
  shadow.dispose();
  shadow.map = shadow.mapPass = null;
  shadow.mapSize.set(size, size);
  shadow.needsUpdate = true;
}

export function setNightShadow(sun: DirectionalLight, night: boolean) {
  // 保持 castShadow 與材質的燈數不變，夜裡停止逐幀畫陰影。若從夜景開局仍需初始化貼圖。
  const shadow = sun.shadow;
  shadow.intensity = night ? 0 : 1;
  shadow.autoUpdate = !night;
  shadow.needsUpdate = !night || !shadow.map;
}

// Keep the WebGL drawing buffer and postprocessing targets in sync.
export function sizeViewport(
  quality: GraphicsQuality,
  renderer: Pick<import('three').WebGLRenderer,'getPixelRatio'|'setPixelRatio'|'setSize'>,
  post: { setSize(width: number, height: number): void },
  viewport: Pick<Window,'innerWidth'|'innerHeight'|'devicePixelRatio'>,
  resize: boolean,
) {
  const {innerWidth: w, innerHeight: h, devicePixelRatio} = viewport;
  const dpr = renderDpr(quality, devicePixelRatio, w, h);
  const changed = renderer.getPixelRatio() !== dpr;
  if (changed) renderer.setPixelRatio(dpr);
  if (resize) renderer.setSize(w,h);
  if (resize || changed) post.setSize(w,h);
}
