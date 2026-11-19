/*
 * Scales, ticks and number formats for the shared charts (S14.5d1, A227; component-hygiene.md Rule 6e). Pure: no DOM.
 *
 * A range is a closed interval with round bounds and an even step, so grid lines sit on clean values. Steps are 1, 2,
 * 2.5 or 5 times a power of ten (Chart.js's `niceNum` plus 2.5, as StackedBarChart's `chartScale.ts`). Three shapes:
 *
 * - `niceRange(min, max, ticks)`: an axis that need not start at 0 (ratings near 1,000).
 * - `zeroRange(largest, lines)`: an axis from 0 up (counts).
 * - `symmetricRange(largestAbs, stepsPerSide)`: an axis centred on 0 (signed changes, a diverging chart).
 */

export type ChartRange = {
    min: number;
    max: number;
    step: number;
    /** Every grid value from `min` to `max`, both included. */
    ticks: number[];
};

/** The smallest round step (1, 2, 2.5, 5 or 10 times a power of ten) at or above `raw`. */
export function niceStep(raw: number): number {
    if (!(raw > 0) || !Number.isFinite(raw)) return 1;
    const magnitude = 10 ** Math.floor(Math.log10(raw));
    const norm = raw / magnitude;
    // A tiny tolerance: a raw step of exactly 2.5 (from float division) stays 2.5.
    const nice =
        norm <= 1 + 1e-9
            ? 1
            : norm <= 2 + 1e-9
              ? 2
              : norm <= 2.5 + 1e-9
                ? 2.5
                : norm <= 5 + 1e-9
                  ? 5
                  : 10;
    return nice * magnitude;
}

/** Removes float noise (0.30000000000000004) from a multiple of a step. */
const clean = (n: number) => Number.parseFloat(n.toPrecision(12));

function ticksOf(min: number, max: number, step: number): number[] {
    const count = Math.round((max - min) / step);
    return Array.from({ length: count + 1 }, (_, i) => clean(min + i * step));
}

/**
 * A range around [min, max] with at most `maxTicks` grid lines (counting both bounds): the bounds are the multiples
 * of the step just outside the data. Equal min and max (one value, a flat line) get a step of air on each side, so
 * the line sits in the middle. Swapped or missing bounds are tolerated. `minStep` is the smallest step allowed: 1 for
 * whole-number data, so ratings 1,000 and 1,002 never get a "1,000.5" grid line.
 */
export function niceRange(min: number, max: number, maxTicks = 5, minStep = 0): ChartRange {
    let lo = Math.min(min, max);
    let hi = Math.max(min, max);
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
        lo = 0;
        hi = 1;
    }
    const intervals = Math.max(1, Math.floor(maxTicks) - 1);
    if (hi === lo) {
        const pad = lo === 0 ? 1 : 10 ** (Math.floor(Math.log10(Math.abs(lo))) - 1);
        lo -= pad;
        hi += pad;
    }
    let step = Math.max(niceStep((hi - lo) / intervals), minStep);
    let start = Math.floor(lo / step + 1e-9) * step;
    let end = Math.ceil(hi / step - 1e-9) * step;
    // Snapping both bounds outward can add an interval; take the next step up until it fits.
    while (Math.round((end - start) / step) > intervals) {
        step = niceStep(step * 1.0001);
        start = Math.floor(lo / step + 1e-9) * step;
        end = Math.ceil(hi / step - 1e-9) * step;
    }
    return {
        min: clean(start),
        max: clean(end),
        step,
        ticks: ticksOf(clean(start), clean(end), step),
    };
}

/**
 * A range from 0 to the first multiple of a round step at or above `largest`, with at most `lines` steps. No value
 * (or only 0 or negatives): one step of 1 per line, so an empty chart still draws its grid.
 */
export function zeroRange(largest: number, lines = 4): ChartRange {
    const n = Math.max(1, Math.floor(lines));
    if (!(largest > 0) || !Number.isFinite(largest))
        return { min: 0, max: n, step: 1, ticks: ticksOf(0, n, 1) };
    const step = niceStep(largest / n);
    const count = Math.max(1, Math.ceil(largest / step - 1e-9));
    const max = clean(count * step);
    return { min: 0, max, step, ticks: ticksOf(0, max, step) };
}

/** A range from -m to +m, m a round multiple of the step, `stepsPerSide` steps at most on each side of 0. */
export function symmetricRange(largestAbs: number, stepsPerSide = 2): ChartRange {
    const half = zeroRange(Math.abs(largestAbs), stepsPerSide);
    return {
        min: -half.max,
        max: half.max,
        step: half.step,
        ticks: ticksOf(-half.max, half.max, half.step),
    };
}

/** A value's place on the range, 0..100 (clamped). */
export function toPercent(value: number, range: Pick<ChartRange, 'min' | 'max'>): number {
    const span = range.max - range.min;
    if (!(span > 0)) return 50;
    return Math.min(100, Math.max(0, ((value - range.min) / span) * 100));
}

/**
 * Which of `count` category labels to show when at most `maxLabels` fit (Chart.js `autoSkip`): every k-th from the
 * first, and always the last; a regular label too close to the last (under half a step) gives way to it.
 */
export function pickTickIndices(count: number, maxLabels: number): number[] {
    if (count <= 0) return [];
    const max = Math.max(1, Math.floor(maxLabels));
    if (count <= max) return Array.from({ length: count }, (_, i) => i);
    if (max === 1) return [count - 1];
    const k = Math.ceil((count - 1) / (max - 1));
    const picked: number[] = [];
    for (let i = 0; i < count - 1; i += k) picked.push(i);
    const last = count - 1;
    const prev = picked[picked.length - 1];
    if (prev !== undefined && last - prev < k / 2) picked.pop();
    picked.push(last);
    return picked;
}

const grouped = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

/** "1,412"; "−7" with a real minus sign; a negative that rounds to zero is "0", never "−0". */
export function formatNumber(n: number): string {
    const text = grouped.format(Math.abs(n));
    return n < 0 && /[1-9]/.test(text) ? `−${text}` : text;
}

/** "+12", "−7", "0". */
export function signed(n: number): string {
    if (n > 0) return `+${formatNumber(n)}`;
    return formatNumber(n);
}

/** "64%" (rounded), "—" when there is nothing to divide by. */
export function percent(part: number, total: number): string {
    if (!(total > 0)) return '—';
    return `${Math.round((part / total) * 100)}%`;
}
