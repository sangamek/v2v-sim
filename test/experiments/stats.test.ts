import { describe, expect, it } from 'vitest';
import { averageRanks, bootstrapCi, mean, spearman } from '../../src/experiments/stats.js';

describe('bootstrapCi', () => {
  const data = [1, 4, 2, 8, 5, 7, 3, 9, 0, 6, 2, 5, 4, 4, 1, 7, 8, 3, 6, 5];
  it('is deterministic for a given seed and differs across seeds', () => {
    expect(bootstrapCi(data, 11)).toEqual(bootstrapCi(data, 11));
    const fractional = data.map((x, i) => x + i / 7);
    const cis = [11, 12, 13].map(seed => JSON.stringify(bootstrapCi(fractional, seed)));
    expect(new Set(cis).size).toBeGreaterThan(1);
  });
  it('contains the mean and reports it', () => {
    const ci = bootstrapCi(data, 5);
    expect(ci.mean).toBe(mean(data));
    expect(ci.lo).toBeLessThanOrEqual(ci.mean);
    expect(ci.hi).toBeGreaterThanOrEqual(ci.mean);
    expect(ci.hi).toBeGreaterThan(ci.lo);
  });
  it('pins the 2000-resample percentile CI (sorted indices 50 and 1949) for a known seed', () => {
    const fractional = data.map((x, i) => x + i / 7);
    const ci = bootstrapCi(fractional, 11);
    expect(ci.lo).toBe(4.628571428571428);
    expect(ci.hi).toBe(7.107142857142856);
  });
  it('gives a zero-width CI for constant data', () => {
    const ci = bootstrapCi(new Array(20).fill(3.7), 9);
    expect(ci.hi - ci.lo).toBe(0);
    expect(ci.lo).toBeCloseTo(3.7, 12);
  });
  it('gives [0, 10] for the known case [0, 10] (resample means are 0, 5 or 10 and both ends occur)', () => {
    const ci = bootstrapCi([0, 10], 3);
    expect([ci.mean, ci.lo, ci.hi]).toEqual([5, 0, 10]);
  });
});
describe('spearman', () => {
  it('is +1 and -1 for perfectly monotone data', () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 35, 90])).toBe(1);
    expect(spearman([1, 2, 3, 4], [9, 5, 2, 1])).toBe(-1);
  });
  it('uses average ranks for ties', () => {
    expect(averageRanks([5, 1, 5, 9])).toEqual([2.5, 1, 2.5, 4]);
    // ranks x: 1,2.5,2.5,4; y: 1,2,3,4 -> hand value 0.948683298051
    expect(spearman([1, 2, 2, 3], [1, 2, 3, 4])).toBeCloseTo(0.948683298051, 9);
  });
  it('is null when a side has no variance', () => {
    expect(spearman([1, 2, 3], [4, 4, 4])).toBeNull();
    expect(spearman([1], [1])).toBeNull();
  });
});
