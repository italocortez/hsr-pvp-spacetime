import { describe, expect, it } from 'vitest';
import {
    formatNumber,
    niceRange,
    niceStep,
    percent,
    pickTickIndices,
    signed,
    symmetricRange,
    toPercent,
    zeroRange,
} from './chartTicks';

/*
 * T-S14.5d1: the shared charts' scales, ticks and formats (tmp/profile/research-charts.md section 7, unit plan).
 */

describe('niceStep', () => {
    it('rounds up to 1, 2, 2.5, 5 or 10 times a power of ten', () => {
        expect(niceStep(0.7)).toBe(1);
        expect(niceStep(1.4)).toBe(2);
        expect(niceStep(2.5)).toBe(2.5);
        expect(niceStep(3)).toBe(5);
        expect(niceStep(45)).toBe(50);
        expect(niceStep(60)).toBe(100);
    });

    it('a step of nothing is 1', () => {
        expect(niceStep(0)).toBe(1);
        expect(niceStep(Number.NaN)).toBe(1);
    });
});

describe('niceRange', () => {
    it('gives round bounds around ratings that do not start at 0', () => {
        const r = niceRange(1000, 1180, 5);
        expect(r).toMatchObject({ min: 1000, max: 1200, step: 50 });
        expect(r.ticks).toEqual([1000, 1050, 1100, 1150, 1200]);
    });

    it('never gives more grid lines than asked', () => {
        for (const [lo, hi] of [
            [1497, 1765],
            [3, 97],
            [-12, 31],
            [0.1, 0.92],
        ] as const) {
            const r = niceRange(lo, hi, 5);
            expect(r.ticks.length).toBeLessThanOrEqual(5);
            expect(r.min).toBeLessThanOrEqual(lo);
            expect(r.max).toBeGreaterThanOrEqual(hi);
        }
    });

    it('one value (a flat line) gets air on both sides', () => {
        const r = niceRange(1000, 1000, 5);
        expect(r.min).toBeLessThan(1000);
        expect(r.max).toBeGreaterThan(1000);
        expect(toPercent(1000, r)).toBe(50);
    });

    it('a flat line at 0 and swapped bounds still give a range', () => {
        expect(niceRange(0, 0).min).toBeLessThan(0);
        expect(niceRange(10, 2)).toEqual(niceRange(2, 10));
    });

    it('works below 0', () => {
        const r = niceRange(-40, -5, 5);
        expect(r.min).toBeLessThanOrEqual(-40);
        expect(r.max).toBeGreaterThanOrEqual(-5);
        expect(r.ticks[0]).toBe(r.min);
    });

    it('no data gives 0 to 1 rather than infinities', () => {
        const r = niceRange(Math.min(), Math.max(), 5);
        expect(Number.isFinite(r.min) && Number.isFinite(r.max)).toBe(true);
    });

    it('a minimum step keeps whole-number data on whole grid lines', () => {
        expect(niceRange(1000, 1002, 5).ticks).toContain(1000.5);
        const r = niceRange(1000, 1002, 5, 1);
        expect(r.step).toBe(1);
        expect(r.ticks).toEqual([1000, 1001, 1002]);
        expect(niceRange(5, 5, 5, 1).ticks.every(Number.isInteger)).toBe(true);
    });

    it('float spans give clean ticks (no 0.30000000000000004)', () => {
        const r = niceRange(0.1, 0.3, 5);
        expect(r.ticks).toEqual([0.1, 0.15, 0.2, 0.25, 0.3]);
    });

    it('very large and very small spans stay round and bounded', () => {
        const big = niceRange(1e9, 3.4e9, 5);
        expect(big.ticks.length).toBeLessThanOrEqual(5);
        expect(big.min).toBeLessThanOrEqual(1e9);
        expect(big.max).toBeGreaterThanOrEqual(3.4e9);
        const small = niceRange(0.0001, 0.00042, 5);
        expect(small.ticks.length).toBeLessThanOrEqual(5);
        expect(small.ticks.every((t) => String(t).length < 12)).toBe(true);
    });
});

describe('zeroRange', () => {
    it('picks a round top just above the largest value (as chartScale)', () => {
        expect(zeroRange(88, 4)).toMatchObject({ min: 0, max: 100, step: 25 });
        expect(zeroRange(12.5, 5)).toMatchObject({ max: 12.5, step: 2.5 });
        expect(zeroRange(4, 4).ticks).toEqual([0, 1, 2, 3, 4]);
    });

    it('an empty or all-zero list keeps one step of 1 per line', () => {
        expect(zeroRange(0, 4)).toMatchObject({ max: 4, step: 1 });
        expect(zeroRange(-3, 4)).toMatchObject({ max: 4, step: 1 });
    });
});

describe('symmetricRange', () => {
    it('is centred on 0 with round ends (matchups: 25 or 50)', () => {
        expect(symmetricRange(21, 1)).toMatchObject({ min: -25, max: 25 });
        expect(symmetricRange(36, 1)).toMatchObject({ min: -50, max: 50 });
        expect(symmetricRange(-31, 2).ticks).toEqual([-40, -20, 0, 20, 40]);
    });
});

describe('toPercent', () => {
    it('places a value on the range and clamps outside values', () => {
        const r = { min: -50, max: 50 };
        expect(toPercent(0, r)).toBe(50);
        expect(toPercent(-50, r)).toBe(0);
        expect(toPercent(80, r)).toBe(100);
        expect(toPercent(5, { min: 3, max: 3 })).toBe(50);
    });
});

describe('pickTickIndices', () => {
    it('keeps every label when they fit', () => {
        expect(pickTickIndices(5, 8)).toEqual([0, 1, 2, 3, 4]);
    });

    it('skips evenly, always shows the last, and never more than asked', () => {
        for (const [count, max] of [
            [31, 8],
            [31, 5],
            [18, 5],
            [100, 7],
            [9, 2],
        ] as const) {
            const picked = pickTickIndices(count, max);
            expect(picked.length).toBeLessThanOrEqual(max);
            expect(picked[0]).toBe(0);
            expect(picked[picked.length - 1]).toBe(count - 1);
        }
        expect(pickTickIndices(31, 5)).toEqual([0, 8, 16, 24, 30]);
    });

    it('a regular label too close to the last gives way to it', () => {
        // Steps of 4 from 0 reach 12; the last (13) is one away: 12 goes.
        expect(pickTickIndices(14, 5)).toEqual([0, 4, 8, 13]);
        // Far enough: both stay.
        expect(pickTickIndices(10, 3)).toEqual([0, 5, 9]);
    });

    it('nothing and a single slot', () => {
        expect(pickTickIndices(0, 5)).toEqual([]);
        expect(pickTickIndices(12, 1)).toEqual([11]);
    });
});

describe('formats', () => {
    it('signs with a real minus and groups thousands', () => {
        expect(signed(12)).toBe('+12');
        expect(signed(-7)).toBe('−7');
        expect(signed(0)).toBe('0');
        expect(formatNumber(1412)).toBe('1,412');
        expect(formatNumber(-1412)).toBe('−1,412');
    });

    it('a negative that rounds to zero is "0", never "−0"', () => {
        expect(formatNumber(-0.001)).toBe('0');
        expect(signed(-0.001)).toBe('0');
        expect(formatNumber(-0.01)).toBe('−0.01');
        expect(formatNumber(0.004)).toBe('0');
    });

    it('a rate is rounded, and a dash when nothing was played', () => {
        expect(percent(56, 88)).toBe('64%');
        expect(percent(0, 0)).toBe('—');
    });
});
