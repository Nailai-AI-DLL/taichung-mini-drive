import { afterEach, describe, expect, it, vi } from 'vitest';
import { PickupHud } from '../../src/ui/pickup-hud';

// 只模擬 HUD 操作的 DOM 介面。計時使用 Vitest 虛擬時鐘，避免等待實際四秒結算。
class ElementStub {
  className = '';
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  textContent = '';
  children: ElementStub[] = [];
  classList = new Set<string>() as Set<string> & { remove(name: string): void };
  constructor() {
    this.classList.remove = (name) => this.classList.delete(name);
  }
  append(...nodes: ElementStub[]) { this.children.push(...nodes); }
  replaceChildren() { this.children = []; }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('接送結算離場', () => {
  it.each(['win', 'lose'] as const)('%s 橫幅與台詞在離開時清除，舊計時器不能覆蓋下一輪', (kind) => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('document', { createElement: () => new ElementStub() });
    const parent = new ElementStub();
    const hud = new PickupHud(parent as unknown as HTMLElement);
    const [root, banner] = parent.children;
    const bubble = root.children.find((e) => e.className === 'cici-bubble')!;
    hud.say('第一輪', 1);
    hud.showBanner(kind, '結算', '第一輪', 1);
    hud.setVisible(false);
    expect(banner.classList.has('show')).toBe(false);
    expect(banner.children).toHaveLength(0);
    expect(bubble.classList.has('show')).toBe(false);
    expect(bubble.textContent).toBe('');
    expect(vi.getTimerCount()).toBe(0);
    hud.setVisible(true);
    hud.showBanner(kind, '結算', '第二輪', 2);
    hud.say('第二輪', 2);
    vi.advanceTimersByTime(1100);
    expect(banner.classList.has('show')).toBe(true);
    expect(bubble.classList.has('show')).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(banner.classList.has('show')).toBe(false);
    expect(bubble.classList.has('show')).toBe(false);
  });
});
