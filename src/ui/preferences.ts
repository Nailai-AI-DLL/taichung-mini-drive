import { DEFAULT_QUALITY, type GraphicsQuality } from '../render/quality';

function read(key: string) {
  try { return localStorage.getItem('drive.' + key); } catch { return null; }
}
function save(key: string, value: string) {
  try { localStorage.setItem('drive.' + key, value); } catch { /* 隱私瀏覽仍能在本局調整 */ }
}

export function initialQuality(): GraphicsQuality {
  const value = read('quality');
  return value === 'low' || value === 'high' || value === 'balanced' ? value : DEFAULT_QUALITY;
}

export function setupPreferences(overlay: HTMLElement, setQuality: (v: GraphicsQuality) => void, setSound: (v: boolean) => void) {
  const prefs = document.createElement('div');
  prefs.className = 'drive-settings';
  prefs.innerHTML = '<label>畫質 <select><option value="low">流暢</option><option value="balanced">平衡</option><option value="high">精緻</option></select></label>' +
    '<label><input type="checkbox">音效</label>';
  const select = prefs.querySelector('select')!;
  select.value = initialQuality();
  select.onchange = () => {
    setQuality(select.value as GraphicsQuality);
    save('quality', select.value);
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
