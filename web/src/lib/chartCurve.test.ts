import { describe, expect, it } from 'vitest';
import {
    areaPath,
    type ChartPoint,
    type CubicSegment,
    linePath,
    monotoneSegments,
    nearestIndex,
    pointX,
    spreadLabels,
} from './chartCurve';

/*
 * T-S14.5d1: the line geometry (tmp/profile/research-charts.md section 7): the smooth line passes through every point
 * and never overshoots (the monotone property), the straight line joins the points, the pointer finds the nearest
 * point, end labels never overlap.
 */

const pts = (ys: number[]): ChartPoint[] => ys.map((y, i) => ({ x: pointX(i, ys.length), y }));

function sample(s: CubicSegment, t: number): number {
    const u = 1 - t;
    return u ** 3 * s.y0 + 3 * u * u * t * s.c1y + 3 * u * t * t * s.c2y + t ** 3 * s.y1;
}

describe('monotoneSegments', () => {
    const cases = [
        [50, 10, 90, 20, 20, 80, 30],
        [0, 100, 0, 100],
        [40, 40, 40, 10, 10, 60],
        [90, 80, 85, 20, 21, 22, 95],
    ];

    it('passes through every point', () => {
        for (const ys of cases) {
            const segments = monotoneSegments(pts(ys));
            expect(segments).toHaveLength(ys.length - 1);
            segments.forEach((s, i) => {
                expect(s.y0).toBe(ys[i]);
                expect(s.y1).toBe(ys[i + 1]);
            });
        }
    });

    it('never leaves the band between two neighbouring values (no overshoot)', () => {
        for (const ys of cases) {
            for (const s of monotoneSegments(pts(ys))) {
                const lo = Math.min(s.y0, s.y1) - 1e-9;
                const hi = Math.max(s.y0, s.y1) + 1e-9;
                for (let t = 0; t <= 1; t += 0.05) {
                    const y = sample(s, t);
                    expect(y).toBeGreaterThanOrEqual(lo);
                    expect(y).toBeLessThanOrEqual(hi);
                }
            }
        }
    });

    it('equal neighbours draw a flat segment', () => {
        const [flat] = monotoneSegments(pts([40, 40, 40]));
        expect(flat).toMatchObject({ c1y: 40, c2y: 40 });
    });

    it("matches d3-shape's curveMonotoneX control points, the ends included", () => {
        /*
         * Reference worked by hand from d3-shape src/curve/monotone.js (v3): slope3 (inner tangent)
         * `(sign(s0) + sign(s1)) * min(|s0|, |s1|, 0.5 * |p|)` with `p = (s0 * h1 + s1 * h0) / (h0 + h1)`;
         * slope2 (end tangent) `h ? (3 * (y1 - y0) / h - t) / 2 : t`; point() puts the control points at
         * `x0 + dx, y0 + dx * t0` and `x1 - dx, y1 - dx * t1` with `dx = (x1 - x0) / 3`.
         * Points (0,0) (1,10) (2,30) (3,35): t1 = min(10, 20, 7.5) * 2 = 15, t2 = min(20, 5, 6.25) * 2 = 10,
         * t0 = (3 * 10 - 15) / 2 = 7.5, t3 = (3 * 5 - 10) / 2 = 2.5.
         */
        const segments = monotoneSegments([
            { x: 0, y: 0 },
            { x: 1, y: 10 },
            { x: 2, y: 30 },
            { x: 3, y: 35 },
        ]);
        const expected = [
            [2.5, 5],
            [15, 80 / 3],
            [100 / 3, 35 - 2.5 / 3],
        ];
        segments.forEach((s, i) => {
            expect(s.c1x).toBeCloseTo(i + 1 / 3, 9);
            expect(s.c2x).toBeCloseTo(i + 2 / 3, 9);
            expect(s.c1y).toBeCloseTo(expected[i]?.[0] as number, 9);
            expect(s.c2y).toBeCloseTo(expected[i]?.[1] as number, 9);
        });
        // The review's case: 80, 40, 40, 40 has a flat inner tangent, so the first tangent is
        // 3 * (-40) / 2 = -60 (not -120): the first control point sits a third of the way down, at 60.
        const [first] = monotoneSegments([
            { x: 0, y: 80 },
            { x: 1, y: 40 },
            { x: 2, y: 40 },
            { x: 3, y: 40 },
        ]);
        expect(first?.c1y).toBeCloseTo(60, 9);
        expect(first?.c2y).toBeCloseTo(40, 9);
    });

    it('two points make a straight segment; fewer make none', () => {
        const [s] = monotoneSegments(pts([10, 30]));
        expect(sample(s as CubicSegment, 0.5)).toBeCloseTo(20);
        expect(monotoneSegments(pts([10]))).toEqual([]);
        expect(monotoneSegments([])).toEqual([]);
    });
});

describe('linePath and areaPath', () => {
    it('smooth: a move then one cubic per segment', () => {
        const d = linePath(pts([10, 20, 30]), 'smooth');
        expect(d.startsWith('M0,10')).toBe(true);
        expect(d.match(/C/g)).toHaveLength(2);
        expect(d.endsWith('100,30')).toBe(true);
    });

    it('straight: a move then one line per segment', () => {
        expect(linePath(pts([10, 20, 30]), 'straight')).toBe('M0,10L50,20L100,30');
    });

    it('one point is a move only; no point is nothing', () => {
        expect(linePath(pts([42]))).toBe('M50,42');
        expect(linePath([])).toBe('');
    });

    it('the area closes along the base', () => {
        expect(areaPath(pts([10, 30]), 100, 'straight')).toBe('M0,10L100,30L100,100L0,100Z');
        expect(areaPath(pts([10]))).toBe('');
    });
});

describe('pointX and nearestIndex', () => {
    it('spreads points edge to edge; one point sits in the middle', () => {
        expect(pointX(0, 3)).toBe(0);
        expect(pointX(2, 3)).toBe(100);
        expect(pointX(0, 1)).toBe(50);
    });

    it('finds the nearest point, clamped at the edges', () => {
        expect(nearestIndex(0, 31)).toBe(0);
        expect(nearestIndex(100, 31)).toBe(30);
        expect(nearestIndex(-20, 31)).toBe(0);
        expect(nearestIndex(140, 31)).toBe(30);
        expect(nearestIndex(49, 3)).toBe(1);
        expect(nearestIndex(24, 3)).toBe(0);
        expect(nearestIndex(26, 3)).toBe(1);
        expect(nearestIndex(70, 1)).toBe(0);
        expect(nearestIndex(70, 0)).toBe(-1);
    });
});

describe('spreadLabels', () => {
    it('leaves labels that do not touch where they are', () => {
        expect(spreadLabels([10, 50, 90], 9)).toEqual([10, 50, 90]);
    });

    it('pushes touching labels apart and keeps their order', () => {
        const placed = spreadLabels([40, 42, 41], 9);
        const sorted = [...placed].sort((a, b) => a - b);
        for (let i = 1; i < sorted.length; i++) {
            expect((sorted[i] as number) - (sorted[i - 1] as number)).toBeGreaterThanOrEqual(
                9 - 1e-9,
            );
        }
        expect(placed[0]).toBeLessThan(placed[2] as number);
        expect(placed[2]).toBeLessThan(placed[1] as number);
    });

    it('stays inside the plot at the bottom edge', () => {
        const placed = spreadLabels([99, 100, 100], 9);
        expect(Math.max(...placed)).toBeLessThanOrEqual(100);
        expect(Math.min(...placed)).toBeGreaterThanOrEqual(0);
    });
});
