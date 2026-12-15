import { describe, expect, it, vi } from 'vitest';
import { DriveSound, drivingMix } from '../../src/audio/drive-sound';

// 檢查資源生命週期與事件，不在單元測試開啟真實音訊裝置。
function audio() {
  const param = () => ({
    value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    start: vi.fn(), stop: vi.fn(), disconnect: vi.fn(), connect: (destination: unknown) => destination,
    frequency: param(), gain: param(), Q: param(),
    setPeriodicWave: vi.fn(), onended: undefined as (() => void) | undefined,
  });
  const sources: ReturnType<typeof node>[] = [];
  const source = () => {
    const s = node();
    sources.push(s);
    return s;
  };
  const ctx = {
    sampleRate: 48000, currentTime: 0, destination: node(),
    createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(128) })),
    createPeriodicWave: vi.fn(), createOscillator: source, createBufferSource: source,
    createBiquadFilter: node, createGain: node,
  };
  const create = vi.fn(() => ctx as unknown as BaseAudioContext);
  return { ctx, create, sources, sound: new DriveSound(create) };
}

describe('駕駛音效', () => {
  it('未啟用時不建節點，瀏覽器拒絕音訊仍可正常進入遊戲', () => {
    const { sound, create } = audio();
    sound.drive(30, 1, false, '');
    sound.horn();
    sound.impact(8, 'car');
    expect(create).not.toHaveBeenCalled();
    create.mockImplementation(() => { throw new Error('audio unavailable'); });
    expect(() => sound.setEnabled(true)).not.toThrow();
    expect(sound.active).toBe(false);
  });

  it('速度、負載、倒車與實際接地分別控制引擎和輪胎', () => {
    const coasting = drivingMix(60, 0, false, 0, 0, true);
    const accelerating = drivingMix(60, 1, false, 0, 0, true);
    expect(accelerating.hz).toBeGreaterThan(coasting.hz);
    expect(accelerating.intake).toBeGreaterThan(coasting.intake);
    expect(drivingMix(100, 0, false, 0, 0, true).road).toBeGreaterThan(coasting.road);
    expect(drivingMix(-20, 0, false, 1, 0, true).brake).toBe(0);
    expect(drivingMix(-20, 1, false, 0, 0, true).brake).toBeGreaterThan(0);
    expect(drivingMix(50, 0, false, 0, -4, true).skid).toBeGreaterThan(0);
    expect(drivingMix(60, 0, true, 1, 8, false)).toMatchObject({ road: 0, brake: 0, skid: 0 });
    expect(drivingMix(0, 0, true, 1, 8, true)).toMatchObject({ road: 0, brake: 0, skid: 0 });
  });

  it('急停與重設不製造碰撞聲，真實碰撞依對象發聲且短時間不連播', () => {
    const { sound, ctx, sources } = audio();
    sound.setEnabled(true);
    sound.drive(120, 1, false, '');
    for (let i = 0; i < 120; i++) sound.drive(0, 0, false, '');
    sound.impact(NaN, 'wall');
    sound.impact(0.2, 'car');
    expect(sources).toHaveLength(2);
    sound.impact(12, 'wall');
    sound.impact(12, 'car');
    expect(sources).toHaveLength(4);
    ctx.currentTime += 0.25;
    sound.impact(8, 'car');
    expect(sources).toHaveLength(7);
  });

  it('H 鍵和提示音可淡出，暫停清掉排定的音符，恢復時重用 context 與雜訊', () => {
    const { sound, ctx, sources, create } = audio();
    sound.setEnabled(true);
    sound.drive(20, 0, false, 'pickup');
    sound.horn();
    expect(sources).toHaveLength(4);
    sound.drive(0, 0, false, 'success');
    expect(sources).toHaveLength(7);
    sound.quiet();
    for (const s of sources) {
      expect(s.stop).toHaveBeenLastCalledWith(0.04);
      s.onended?.();
      expect(s.disconnect).toHaveBeenCalledOnce();
    }
    sound.horn();
    sound.impact(10, 'wall');
    expect(sources).toHaveLength(7);
    sound.drive(0, 0, false, 'success');
    expect(sources).toHaveLength(9);
    sound.setEnabled(false);
    sound.drive(30, 1, false, 'pickup');
    expect(sources).toHaveLength(9);
    sound.setEnabled(true);
    sound.drive(30, 1, false, 'pickup');
    expect(create).toHaveBeenCalledOnce();
    expect(ctx.createBuffer).toHaveBeenCalledOnce();
  });
});

it('不耐煩達八成時每程只播放一次雙音提醒', () => {
  const {sound,sources} = audio();
  sound.setEnabled(true);
  const drive = (phase:string,value:number) => sound.drive(5,0,false,phase,0,0,true,value);
  drive('pickup',79);
  const before = sources.length;
  drive('pickup',80);
  drive('pickup',90);
  expect(sources.length).toBe(before+2);
  sound.quiet();
  drive('pickup',90);
  expect(sources.length).toBe(before+4);
  drive('dropoff',45);
  drive('dropoff',80);
  expect(sources.length).toBe(before+7);
});
