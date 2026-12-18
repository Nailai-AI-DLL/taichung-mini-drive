import { it, expect } from 'vitest';
import { PerfTracker } from '../../src/core/perf-tracker';

it('一般長幀也記錄上一幀工作，讀取結果不會改寫紀錄', () => {
  const perf = new PerfTracker(0);
  perf.beginFrame(16);
  perf.work.build = 7;
  perf.endFrame();
  expect(perf.p95FrameMs()).toBe(16);
  perf.beginFrame(58);
  perf.previousFrame().build = 0;
  expect(perf.previousFrame().build).toBe(7);
  expect(perf.p95FrameMs()).toBe(42);
  expect(perf.reportWorst()).toEqual([]);
});
