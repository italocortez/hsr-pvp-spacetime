/*
 * Line geometry for the shared line chart (S14.5d1; component-hygiene.md Rule 6e). Pure: no DOM.
 *
 * Points live in the chart's 0..100 drawing space (x to the right, y down, as the SVG `viewBox="0 0 100 100"`). The
 * smooth shape is a monotone cubic with d3-shape's `curveMonotoneX` tangents (Steffen 1990; `slope3` inside, `slope2`
 * at the two ends; chartCurve.test.ts pins reference control points): each segment stays between its two points'
 * values, so the drawn line never overshoots a real value (Chart.js's `tension` can).
 * The straight shape joins the points with segments.
 */

export type ChartPoint = { x: number; y: number };

export type LineShape = 'smooth' | 'straight';

/** One cubic segment: from (x0, y0) to (x1, y1) with two control points. */
export type CubicSegment = {
    x0: number;
    y0: number;
    c1x: number;
    c1y: number;
    c2x: number;
    c2y: number;
    x1: number;
    y1: number;
};

const sign = (n: number) => (n < 0 ? -1 : 1);

/** The monotone tangent at an inner point, from the slopes on its two sides (d3 `slope3`). */
function innerTangent(p0: ChartPoint, p1: ChartPoint, p2: ChartPoint): number {
    const h0 = p1.x - p0.x;
    const h1 = p2.x - p1.x;
    const s0 = h0 ? (p1.y - p0.y) / h0 : 0;
    const s1 = h1 ? (p2.y - p1.y) / h1 : 0;
    const p = (s0 * h1 + s1 * h0) / (h0 + h1 || 1);
    return (sign(s0) + sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) || 0;
}

/**
 * The tangent at an end point, from its one neighbour and that neighbour's tangent (d3 `slope2`:
 * `(3 * secant - t) / 2`, the one-sided three-point estimate; without the halving the line leaves its first and last
 * point at twice the slope).
 */
function endTangent(a: ChartPoint, b: ChartPoint, tangentAtB: number): number {
    const h = b.x - a.x;
    return h ? ((3 * (b.y - a.y)) / h - tangentAtB) / 2 : tangentAtB;
}

/** The monotone cubic segments through the points (sorted by x). Fewer than two points: none. */
export function monotoneSegments(points: readonly ChartPoint[]): CubicSegment[] {
    const n = points.length;
    if (n < 2) return [];
    const at = (i: number) => points[i] as ChartPoint;
    const t: number[] = new Array(n).fill(0);
    if (n === 2) {
        const h = at(1).x - at(0).x;
        const s = h ? (at(1).y - at(0).y) / h : 0;
        t[0] = s;
        t[1] = s;
    } else {
        for (let i = 1; i < n - 1; i++) t[i] = innerTangent(at(i - 1), at(i), at(i + 1));
        t[0] = endTangent(at(0), at(1), t[1] as number);
        t[n - 1] = endTangent(at(n - 1), at(n - 2), t[n - 2] as number);
    }
    const segments: CubicSegment[] = [];
    for (let i = 0; i < n - 1; i++) {
        const a = at(i);
        const b = at(i + 1);
        const dx = (b.x - a.x) / 3;
        segments.push({
            x0: a.x,
            y0: a.y,
            c1x: a.x + dx,
            c1y: a.y + dx * (t[i] as number),
            c2x: b.x - dx,
            c2y: b.y - dx * (t[i + 1] as number),
            x1: b.x,
            y1: b.y,
        });
    }
    return segments;
}

/** A number for a path: at most three decimals, no "-0". */
const num = (n: number) => {
    const r = Math.round(n * 1000) / 1000;
    return Object.is(r, -0) ? '0' : String(r);
};

/** The SVG path of a line through the points. One point: a move only (the chart draws a dot for it). */
export function linePath(points: readonly ChartPoint[], shape: LineShape = 'smooth'): string {
    const first = points[0];
    if (!first) return '';
    const start = `M${num(first.x)},${num(first.y)}`;
    if (shape === 'straight') {
        return (
            start +
            points
                .slice(1)
                .map((p) => `L${num(p.x)},${num(p.y)}`)
                .join('')
        );
    }
    return (
        start +
        monotoneSegments(points)
            .map(
                (s) =>
                    `C${num(s.c1x)},${num(s.c1y)} ${num(s.c2x)},${num(s.c2y)} ${num(s.x1)},${num(s.y1)}`,
            )
            .join('')
    );
}

/** The SVG path of the area between the line and the horizontal `baseY` (100: the bottom of the plot). */
export function areaPath(
    points: readonly ChartPoint[],
    baseY = 100,
    shape: LineShape = 'smooth',
): string {
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last || points.length < 2) return '';
    return `${linePath(points, shape)}L${num(last.x)},${num(baseY)}L${num(first.x)},${num(baseY)}Z`;
}

/** The x of point `index` of `count` evenly spaced points, 0..100 (a single point sits in the middle). */
export function pointX(index: number, count: number): number {
    if (count <= 1) return 50;
    return (index / (count - 1)) * 100;
}

/** The index of the evenly spaced point nearest to `xPercent` (0..100), or -1 when there is none. */
export function nearestIndex(xPercent: number, count: number): number {
    if (count <= 0) return -1;
    if (count === 1) return 0;
    const i = Math.round((Math.min(100, Math.max(0, xPercent)) / 100) * (count - 1));
    return i;
}

/**
 * Places end labels on one column without overlap: each label wants its line's y (0..100, down); labels closer than
 * `gap` are pushed apart, keeping their order, and the group stays inside [0, 100]. Returns the placed y per input.
 */
export function spreadLabels(wanted: readonly number[], gap: number): number[] {
    const order = wanted.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y || a.i - b.i);
    const placed = order.map((o) => o.y);
    for (let k = 1; k < placed.length; k++) {
        placed[k] = Math.max(placed[k] as number, (placed[k - 1] as number) + gap);
    }
    // Pushed past the bottom: shift back up from the end.
    const overflow = (placed[placed.length - 1] ?? 0) - 100;
    if (overflow > 0) {
        for (let k = placed.length - 1; k >= 0; k--) {
            const limit = k === placed.length - 1 ? 100 : (placed[k + 1] as number) - gap;
            placed[k] = Math.min(placed[k] as number, limit);
        }
    }
    const out: number[] = new Array(wanted.length);
    order.forEach((o, k) => {
        out[o.i] = Math.max(0, placed[k] as number);
    });
    return out;
}
