// 本機合成聲音。只在玩家操作後建立一組節點，重回選單時保留節點並淡出。
export class DriveSound {
  private context?: AudioContext;
  private master?: GainNode;
  private motor?: OscillatorNode;
  private engine?: GainNode;
  private skid?: GainNode;
  private enabled = false;
  private lastSpeed = 0;
  private lastPhase = '';

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) {
      this.quiet();
      return;
    }
    if (!window.AudioContext) return;
    if (!this.context) {
      const ctx = this.context = new AudioContext();
      const master = this.master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      const engine = this.engine = ctx.createGain();
      engine.gain.value = 0;
      const motor = this.motor = ctx.createOscillator();
      motor.type = 'triangle';
      motor.connect(engine).connect(master);
      motor.start();
      const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1250;
      const skid = this.skid = ctx.createGain();
      skid.gain.value = 0;
      noise.connect(filter).connect(skid).connect(master);
      noise.start();
    }
    void this.context.resume().catch(() => {});
  }

  quiet() {
    if (this.context) this.master!.gain.setTargetAtTime(0, this.context.currentTime, 0.025);
    this.lastSpeed = 0;
    this.lastPhase = '';
  }

  private tone(hz: number, duration: number, delay = 0) {
    if (!this.context || !this.enabled) return;
    const ctx = this.context, t = ctx.currentTime + delay;
    const source = ctx.createOscillator(), gain = ctx.createGain();
    source.frequency.value = hz;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.23, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    source.connect(gain).connect(this.master!);
    source.start(t);
    source.stop(t + duration);
  }

  horn() {
    this.tone(350, 0.55);
    this.tone(440, 0.55);
  }

  drive(kmh: number, throttle: number, handbrake: boolean, phase: string) {
    if (!this.enabled || !this.context) return;
    const t = this.context.currentTime;
    const speed = Math.abs(kmh);
    this.master!.gain.setTargetAtTime(0.36, t, 0.035);
    this.motor!.frequency.setTargetAtTime(42 + Math.min(95, speed * 1.1) + 22 * throttle, t, 0.09);
    this.engine!.gain.setTargetAtTime(0.08 + throttle * 0.12, t, 0.08);
    this.skid!.gain.setTargetAtTime(handbrake && speed > 18 ? 0.28 : 0, t, 0.05);
    if (this.lastSpeed - speed > 17) this.tone(84, 0.28);
    if (phase !== this.lastPhase && this.lastPhase) {
      if (phase === 'dropoff') this.tone(554, 0.26);
      if (phase === 'success') [523, 659, 784].forEach((hz, i) => this.tone(hz, 0.38, i * 0.11));
      if (phase === 'failed') this.tone(196, 0.45);
    }
    this.lastPhase = phase;
    this.lastSpeed = speed;
  }
}
