// 本機 Web Audio 合成。第一次明確開啟才建立 context，暫停後保留取樣資料，停止所有聲源。
import type { ChassisImpact } from '../physics/impact';

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** 音色依水平速度、動力負載及輪胎側滑變化。倒車時 S 是動力，W 是煞車。 */
export function drivingMix(kmh: number, throttle: number, handbrake: boolean, brake: number, lateralMps: number, grounded: boolean) {
  const speed = Math.abs(kmh);
  const ratio = clamp(speed / 120);
  const reverse = kmh < -0.5;
  const load = clamp(reverse ? brake - throttle : throttle - brake);
  const stopping = clamp(reverse ? throttle : brake);
  const rolling = grounded ? clamp(speed / 15) : 0;
  const slide = clamp((Math.abs(lateralMps) - 0.9) / 4);
  const slip = rolling * Math.max(slide, handbrake ? clamp((speed - 5) / 18) : 0);
  // 低速提高轉速較快，高速區逐漸變緩。收油、空轉及負載另由音量和高次諧波區別。
  const hz = 32 + 136 * ratio / (ratio + 0.65) + load * (16 + 10 * ratio);
  return {
    hz, engine: 0.085 + 0.05 * ratio + 0.10 * load, intake: 0.025 + 0.23 * load,
    road: rolling * (0.075 + 0.32 * ratio), roadHz: 260 + 430 * ratio,
    brake: rolling * stopping * (0.1 + 0.14 * ratio), skid: 0.52 * slip, skidHz: 1020 + 520 * slip,
  };
}

function noiseBuffer(ctx: BaseAudioContext) {
  const buffer = ctx.createBuffer(1, Math.round(2 * ctx.sampleRate), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // 固定雜訊種子，不消耗車流或任務的亂數，重播也能比對波形。
  let seed = 0x39fd1b5;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed / 2147483648 - 1;
  }
  return buffer;
}

function band(ctx: BaseAudioContext, hz: number, q: number) {
  const node = ctx.createBiquadFilter();
  node.type = 'bandpass';
  node.frequency.value = hz;
  node.Q.value = q;
  return node;
}

class SoundSession {
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private readonly master: GainNode;
  private readonly motor: OscillatorNode;
  private readonly engine: AudioParam;
  private readonly intake: AudioParam;
  private readonly road: { gain: AudioParam; frequency: AudioParam };
  private readonly brake: AudioParam;
  private readonly skid: { gain: AudioParam; frequency: AudioParam };
  private lastHorn = -Infinity;
  private lastImpact = -Infinity;

  constructor(private readonly ctx: BaseAudioContext, private readonly noise: AudioBuffer, private phase: string) {
    const master = this.master = ctx.createGain();
    master.gain.value = 0;
    master.gain.setTargetAtTime(0.44, ctx.currentTime, 0.022);
    master.connect(ctx.destination);
    const motor = this.motor = ctx.createOscillator();
    motor.frequency.value = 32;
    // 點火基頻和諧波。較高頻進氣聲、路噪與輪胎共用循環雜訊，各自濾波。
    const harmonics = new Float32Array([0, 1, 0.48, 0.3, 0.16, 0.1, 0.07, 0.04]);
    motor.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(harmonics.length), harmonics));
    this.engine = this.channel(motor);
    const bed = ctx.createBufferSource();
    bed.buffer = noise;
    bed.loop = true;
    const filtered = (frequency: number, q: number) => {
      const filter = band(ctx, frequency, q);
      bed.connect(filter);
      return { gain: this.channel(filter), frequency: filter.frequency };
    };
    this.intake = filtered(430, 1).gain;
    this.road = filtered(260, 0.6);
    this.brake = filtered(2650, 4).gain;
    this.skid = filtered(1020, 2);
    this.play(motor);
    this.play(bed);
  }

  private channel(source: AudioNode) {
    const gain = this.ctx.createGain();
    source.connect(gain);
    gain.gain.value = 0;
    gain.connect(this.master);
    return gain.gain;
  }

  private play(source: AudioScheduledSourceNode, start = this.ctx.currentTime, duration?: number) {
    this.sources.add(source);
    source.onended = () => {
      source.disconnect();
      this.sources.delete(source);
      if (!this.sources.size) this.master.disconnect();
    };
    source.start(start);
    if (duration !== undefined) source.stop(start + duration);
  }

  quiet() {
    // 舊聲源在新一局使用獨立匯流排，避免快速恢復時重播先前排定的提示音。
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(0, now, 0.007);
    for (const source of this.sources) source.stop(now + 0.04);
  }

  private tone(hz: number, duration: number, delay = 0, level = 0.21, endHz = hz) {
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.frequency.setValueAtTime(hz, start);
    if (endHz !== hz) osc.frequency.exponentialRampToValueAtTime(endHz, start + duration * 0.6);
    this.envelope(this.channel(osc), start, duration, level);
    this.play(osc, start, duration);
  }

  private envelope(gain: AudioParam, start: number, duration: number, level: number) {
    gain.setValueAtTime(0, start);
    gain.linearRampToValueAtTime(level, start + 0.006);
    gain.exponentialRampToValueAtTime(0.0001, start + duration);
  }

  horn() {
    if (this.ctx.currentTime - this.lastHorn < 0.2) return;
    this.lastHorn = this.ctx.currentTime;
    this.tone(350, 0.55);
    this.tone(440, 0.55);
  }

  impact(deltaV: number, kind: ChassisImpact['kind']) {
    const now = this.ctx.currentTime;
    if (!Number.isFinite(deltaV) || deltaV < 0.5 || now - this.lastImpact < 0.16) return;
    this.lastImpact = now;
    const car = kind === 'car';
    const strength = 0.16 + 0.38 * clamp(deltaV / 13);
    const duration = car ? 0.3 : 0.22;
    // 鈑金較亮、有餘振，硬牆偏低沉。一次實體接觸只播一個衝擊包絡。
    this.tone(car ? 186 : 119, duration, 0, strength, car ? 66 : 42);
    if (car) this.tone(684, 0.24, 0.012, strength * 0.32, 512);
    const hit = this.ctx.createBufferSource();
    hit.buffer = this.noise;
    this.envelope(this.channel(hit.connect(band(this.ctx, car ? 2350 : 840, 0.7))), now, duration, strength * 1.25);
    this.play(hit, now, duration);
  }

  private warned = true;
  update(mix: ReturnType<typeof drivingMix>, phase: string, impatience: number) {
    if (phase !== this.phase || impatience < 80) this.warned = false;
    if (!this.warned && impatience >= 80 && (phase === 'pickup' || phase === 'dropoff')) {
      this.warned = true;
      this.tone(440, 0.12, 0, 0.13);
      this.tone(330, 0.16, 0.15, 0.13);
    }
    const t = this.ctx.currentTime;
    this.motor.frequency.setTargetAtTime(mix.hz, t, 0.095);
    this.engine.setTargetAtTime(mix.engine, t, 0.065);
    this.intake.setTargetAtTime(mix.intake, t, 0.055);
    this.road.frequency.setTargetAtTime(mix.roadHz, t, 0.12);
    this.road.gain.setTargetAtTime(mix.road, t, 0.09);
    this.brake.setTargetAtTime(mix.brake, t, 0.042);
    this.skid.frequency.setTargetAtTime(mix.skidHz, t, 0.07);
    this.skid.gain.setTargetAtTime(mix.skid, t, 0.048);
    if (phase !== this.phase && this.phase) {
      if (phase === 'dropoff') this.tone(554, 0.26);
      if (phase === 'success') [523, 659, 784].forEach((hz, i) => this.tone(hz, 0.38, i * 0.11));
      if (phase === 'failed') this.tone(196, 0.45);
    }
    this.phase = phase;
  }
}

export class DriveSound {
  private context?: BaseAudioContext;
  private noise?: AudioBuffer;
  private session?: SoundSession;
  private enabled = false;

  // 可注入 OfflineAudioContext 實際渲染音訊，不需操作系統音量或麥克風。
  constructor(private readonly createContext: () => BaseAudioContext | undefined = () =>
    typeof AudioContext === 'undefined' ? undefined : new AudioContext()) {}

  get active() { return this.enabled && !!this.context; }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) return this.quiet();
    try {
      this.context ??= this.createContext();
      if (this.context && 'close' in this.context) void (this.context as AudioContext).resume().catch(() => {});
    } catch {
      // 瀏覽器拒絕建立音訊時不中斷駕駛。
      this.enabled = false;
    }
  }

  quiet() {
    this.session?.quiet();
    this.session = undefined;
  }

  horn() { this.session?.horn(); }
  impact(deltaV: number, kind: ChassisImpact['kind']) { this.session?.impact(deltaV, kind); }

  drive(kmh: number, throttle: number, handbrake: boolean, phase: string, brake = 0, lateralMps = 0, grounded = true, impatience = 0) {
    if (!this.enabled || !this.context) return;
    this.session ??= new SoundSession(this.context, this.noise ??= noiseBuffer(this.context), phase);
    this.session.update(drivingMix(kmh, throttle, handbrake, brake, lateralMps, grounded), phase, impatience);
  }
}
