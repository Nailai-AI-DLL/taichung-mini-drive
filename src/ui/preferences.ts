import { DEFAULT_QUALITY, type GraphicsQuality } from '../render/quality';
import { trafficDensity, type TrafficDensity } from '../config/traffic';

function read(key: string) {
  try { return localStorage.getItem('drive.' + key); } catch { return null; }
}
function save(key: string, value: string) {
  try { localStorage.setItem('drive.' + key, value); } catch { /* 隱私瀏覽仍能在本局調整 */ }
}

export function chooseQuality(value: string | null, memoryGiB?: number, cores?: number): GraphicsQuality {
  if (value === 'low' || value === 'high' || value === 'balanced') return value;
  if ((memoryGiB && memoryGiB <= 2) || (cores && cores <= 2)) return 'low';
  return DEFAULT_QUALITY;
}

export function initialQuality(): GraphicsQuality {
  const device = globalThis.navigator as (Navigator & {deviceMemory?: number}) | undefined;
  return chooseQuality(read('quality'), device?.deviceMemory, device?.hardwareConcurrency);
}

export function setupPreferences(overlay: HTMLElement, setQuality: (v: GraphicsQuality) => void,
  setSound: (v: boolean) => void, setDensity: (v: TrafficDensity) => void) {
  const prefs = document.createElement('div');
  prefs.className = 'drive-settings';
  prefs.innerHTML = '<label>畫質 <select name="quality"><option value="low">流暢</option><option value="balanced">平衡</option><option value="high">精緻</option></select></label>' +
    '<label>車流 <select name="density"><option value="light">稀少</option><option value="normal">一般</option><option value="busy">繁忙</option></select></label>' +
    '<label><input type="checkbox">音效</label>';
  const select = prefs.querySelector<HTMLSelectElement>('[name=quality]')!;
  select.value = initialQuality();
  select.onchange = () => {
    setQuality(select.value as GraphicsQuality);
    save('quality', select.value);
  };
  const density = prefs.querySelector<HTMLSelectElement>('[name=density]')!;
  density.value = trafficDensity(read('density'));
  setDensity(trafficDensity(density.value));
  density.onchange = () => {
    setDensity(trafficDensity(density.value));
    save('density', density.value);
  };
  const sound = prefs.querySelector('input')!;
  sound.checked = read('sound') === 'on';
  sound.onchange = () => {
    save('sound', sound.checked ? 'on' : 'off');
    setSound(sound.checked);
  };
  overlay.append(prefs);
  return () => setSound(sound.checked);
}
