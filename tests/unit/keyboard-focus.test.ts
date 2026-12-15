import { expect, it } from 'vitest';
import { Keyboard } from '../../src/input/keyboard';

it('選單與失焦後需要重新按下油門，快捷鍵不觸發重置', () => {
  const target = new EventTarget();
  const keys = new Keyboard(target as Window);
  const press = (code: string, extra = {}) => target.dispatchEvent(Object.assign(new Event('keydown'),{code,...extra}));
  const actions: string[] = [];
  keys.onAction(a=>actions.push(a));
  press('KeyW');
  expect(keys.read().throttle).toBe(1);
  keys.release();
  press('KeyW',{repeat:true});
  expect(keys.read().throttle).toBe(0);
  press('KeyW');
  target.dispatchEvent(new Event('blur'));
  expect(keys.read().throttle).toBe(0);
  press('KeyR',{metaKey:true});
  press('KeyR',{isComposing:true});
  press('KeyR');
  expect(actions).toEqual(['reset']);
});
