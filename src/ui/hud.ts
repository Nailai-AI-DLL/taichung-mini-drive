import { DEFAULT_PARAMS } from '../vehicle/params';
import type { DriveInput } from '../vehicle/vehicle';
import type { RoadHit } from '../map/road-index';

/** 路名有 0.5 秒防抖。換路時不把下一條路的速限標在上一條路名下，也不補猜缺值。 */
export function postedSpeed(hit: RoadHit | null | undefined, shown: string) {
  if (!hit || hit.way.name !== shown || hit.distance > hit.way.width / 2) return;
  const limit = hit.way.spd;
  if (limit && Number.isFinite(limit) && limit > 0) return limit;
}

export function motionLabel(kmh: number, input: DriveInput) {
  if (input.handbrake) return '手煞車';
  if ((input.brake && input.throttle) || (input.brake && kmh > 1.8) || (input.throttle && kmh < -1.8)) return '煞車';
  if (kmh < -0.5) return '倒車';
  return kmh > 0.5 ? '前進' : '停止';
}
// HUD:路名牌、速度表(數字 + 速度條)、操作說明(按鍵小方塊)、資料來源標示、FPS(除錯)。小地圖在 minimap.ts。
// 版面與外觀由主題決定(decisions/0016 §10):#hud 上的 class hud-a / hud-b / hud-c,樣式在 src/style.css;網址 ?hud=b 切換。
export class Hud {
  private sign = el('div', 'road-sign');
  private signText = el('span', 'road-sign-text');
  private speed = el('div', 'speed');
  private speedNum = el('span', 'speed-num');
  private speedFill = el('div', 'speed-fill');
  private motion = el('span', 'speed-motion');
  private limit = el('span', 'speed-limit');
  private lastSpeed = -1;
  private lastLimit?: number;
  private lastFps?: string;
  private fps = el('div', 'fps');
  private toast = el('div', 'toast');
  private trafficBtn = el('button', 'traffic-toggle') as HTMLButtonElement;
  private trafficLabel = el('span', 'traffic-label');
  private toastTimer = 0;
  onTrafficToggle?: () => void;

  constructor(root: HTMLElement) {
    this.sign.append(this.signText);
    this.speedNum.textContent = '0';
    const bar = el('div', 'speed-bar');
    bar.append(this.speedFill);
    const row = el('div', 'speed-row');
    this.limit.hidden = true;
    const unit = el('span', 'speed-unit');
    unit.textContent = 'km/h';
    const info = el('div', 'speed-info');
    info.append(this.motion, unit);
    row.append(this.limit, this.speedNum, info);
    this.speed.append(row, bar);
    const help = el('div', 'help');
    const keys = [
      ['WASD', '開車'],
      ['空白', '手煞車'],
      ['R', '回到路面'],
      ['C', '視角'],
      ['M', '地圖'],
      ['N', '夜景'],
      ['H', '喇叭'],
      ['Esc', '暫停'],
    ];
    const list = el('div', 'key-list');
    list.id = 'drive-keys';
    list.hidden = true;
    list.innerHTML = keys.map(([k, t]) => `<span class="key"><kbd>${k}</kbd>${t}</span>`).join('');
    const toggle = document.createElement('button');
    toggle.className = 'help-toggle';
    toggle.type = 'button';
    toggle.textContent = '按鍵';
    toggle.setAttribute('aria-controls', list.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.addEventListener('click', () => {
      list.hidden = !list.hidden;
      toggle.setAttribute('aria-expanded', String(!list.hidden));
      if (!toggle.matches(':focus-visible')) toggle.blur();
    });
    help.append(toggle, list);
    this.trafficBtn.type = 'button';
    this.toast.setAttribute('role', 'status');
    this.trafficBtn.title = '顯示或清空街道上的其他車輛 (快捷鍵 T)';
    const kbd = document.createElement('kbd');
    kbd.textContent = 'T';
    this.trafficLabel.textContent = '車流開';
    this.trafficBtn.append(kbd, this.trafficLabel);
    this.trafficBtn.addEventListener('click', () => {
      this.trafficBtn.blur();
      this.onTrafficToggle?.();
    });
    help.append(this.trafficBtn);
    root.classList.add(`hud-${hudTheme(location.search)}`);
    const credit = el('div', 'credit');
    credit.innerHTML =
      '地圖資料 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>' +
      '、<a href="https://data.gov.tw/dataset/158889" target="_blank" rel="noopener">臺中市建物</a>、<a href="https://data.gov.tw/dataset/83822" target="_blank" rel="noopener">路寬</a>、<a href="https://data.gov.tw/dataset/162899" target="_blank" rel="noopener">道路圖</a>、<a href="https://data.gov.tw/dataset/178341" target="_blank" rel="noopener">人行道</a>、<a href="https://data.gov.tw/dataset/109853" target="_blank" rel="noopener">行道樹</a>、內政部 20 m DTM（政府資料開放授權條款第 1 版）';
    root.append(this.sign, this.speed, help, credit, this.fps, this.toast);
  }

  setRoadName(name: string) {
    if (!name) {
      this.sign.classList.remove('show');
      return;
    }
    this.signText.textContent = name;
    // 重新觸發滑入動畫
    this.sign.classList.remove('show');
    void this.sign.offsetWidth;
    this.sign.classList.add('show');
  }

  setSpeed(kmh: number, input: DriveInput, limit?: number) {
    const v = Math.round(Math.abs(kmh));
    const label = motionLabel(kmh, input);
    if (label !== this.motion.textContent) this.motion.textContent = label;
    if (v === this.lastSpeed && limit === this.lastLimit) return;
    this.lastSpeed = v;
    if (this.lastLimit !== limit) {
      this.lastLimit = limit;
      this.limit.hidden = limit === undefined;
      this.limit.textContent = limit === undefined ? '' : String(limit);
      this.limit.setAttribute('aria-label', limit === undefined ? '' : `地圖速限每小時 ${limit} 公里`);
    }
    this.speed.classList.toggle('over-limit', limit !== undefined && v > limit);
    this.speedNum.textContent = String(v);
    this.speedFill.style.width = `${Math.min(100, (v / SPEED_BAR_MAX) * 100)}%`;
  }

  setFps(fps: number, visible: boolean) {
    const label = visible ? `${fps.toFixed(0)} fps` : '';
    if (label === this.lastFps) return;
    this.lastFps = label;
    this.fps.style.display = visible ? 'block' : 'none';
    this.fps.textContent = label;
  }

  setTrafficEnabled(on: boolean) {
    this.trafficBtn.setAttribute('aria-pressed', String(on));
    this.trafficBtn.dataset.off = on ? '0' : '1';
    this.trafficLabel.textContent = on ? '車流開' : '車流關';
  }

  showToast(text: string) {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), 1400);
  }
}

/** 速度條滿格的時速 */
const SPEED_BAR_MAX = DEFAULT_PARAMS.maxSpeedKmh;

/** 介面主題(0016 §10):a 深色面板(照參考圖《Six Stars》)、b 明亮毛玻璃、c Q 版賽車;預設 c(Cooper 2026-11-11 選定) */
export function hudTheme(search: string): 'a' | 'b' | 'c' {
  const v = new URLSearchParams(search).get('hud');
  return v === 'a' || v === 'b' ? v : 'c';
}

function el(tag: string, cls: string) {
  const e = document.createElement(tag);
  e.className = cls;
  return e;
}
