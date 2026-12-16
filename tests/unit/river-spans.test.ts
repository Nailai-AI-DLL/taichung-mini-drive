import { expect, it } from 'vitest';
import { GridElevationSampler } from '../../src/world/surface';

it('blends sagging river crossings into both banks without lowering high ground', () => {
  const grid = { minX: 0, minZ: 0, step: 40, cols: 5, rows: 2, heights: [5,4,2,6,5,5,4,2,6,5] };
  const original = new GridElevationSampler(grid);
  const adjusted = new GridElevationSampler({...grid, riverSpans: [[0,0,160,0,6]]});
  expect(adjusted.sampleY(80,0)).toBeCloseTo(5,5);
  expect(adjusted.sampleY(120,0)).toBe(6);
  for (const x of [0,160]) expect(adjusted.sampleY(x,0)).toBe(original.sampleY(x,0));
  expect(adjusted.sampleY(80,40)).toBe(2);
  expect(adjusted.sampleY(80,22)).toBeCloseTo(3.5);
  expect(adjusted.sampleY(1,0)).toBeCloseTo(original.sampleY(1,0),3);
});
