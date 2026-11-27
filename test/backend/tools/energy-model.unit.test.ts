// T-ENG1 (user, 2026-11-26: "we can have our energy model corrected"): tools/energy-model.js, the arithmetic of the
// corrected model. Pure functions only; the one read is the module's table files (visibility check). No network.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The model is a dependency-free .js ES module without type declarations: loaded through a non-literal specifier so
// the test project's strict typecheck does not need a declaration file next to it.
const MODEL_URL = new URL('../../../tools/energy-model.js', import.meta.url).href;
// biome-ignore lint/suspicious/noExplicitAny: an untyped .js module
const M: Record<string, any> = await import(MODEL_URL);

const TODAY = () => M.scenarioFor('today');
const GROWTH = () => M.scenarioFor('growth');
const WORST = () => M.scenarioFor('worst');

describe('rates', () => {
    it('840 TeV per million calls, 2,000 TeV per 10 GB, 2,592 TeV per GB a month, budget 100,000', () => {
        expect(M.tevForCalls(1_000_000)).toBe(840);
        expect(M.tevForEgress(10 * M.GB)).toBe(2000);
        expect(M.tevForStorage(M.GB)).toBe(2592);
        expect(M.budgetShare(50_000)).toBe(0.5);
        expect(M.ENERGY.MONTHLY_BUDGET).toBe(100000);
    });
});

describe('row sizes (BSATN)', () => {
    it('sums the column tokens', () => {
        expect(M.rowBytes('u32 s6 ts')).toBe(4 + 10 + 8);
        expect(M.rowBytes('bool enum u8 u16 f32 f64 id')).toBe(1 + 1 + 1 + 2 + 4 + 8 + 32);
        expect(M.rowBytes('audit')).toBe(24);
        expect(M.rowBytes('44')).toBe(44);
    });
    it('options and arrays', () => {
        expect(M.tokenBytes('o')).toBe(1);
        expect(M.tokenBytes('o:u32')).toBe(5);
        expect(M.tokenBytes('a3:u32')).toBe(16);
        expect(M.tokenBytes('o:a3:u32')).toBe(17);
        expect(M.tokenBytes('a20:2')).toBe(44);
    });
    it('refuses an unknown token', () => {
        expect(() => M.rowBytes('u32 nope')).toThrow(/nope/);
    });
    it('the cursor event row is 24 B and its message to one member 72 B', () => {
        expect(M.rowBytes(M.ROWS.cursorEvent)).toBe(24);
        // header 2, querySets length 4, query set 8, table name 4 + 18, rows length 4, variant tag 1,
        // fixed-size row list 1 + 2 + 4, the row 24
        expect(M.MESSAGE.cursorEvent).toBe(2 + 4 + 8 + 22 + 4 + 1 + 7 + 24);
    });
    it('a row list with offsets carries 8 B per row', () => {
        expect(M.rowListBytes([10, 20])).toBe(1 + 4 + 16 + 4 + 30);
        expect(M.rowListBytes([10, 20], true)).toBe(1 + 2 + 4 + 30);
    });
});

describe('the cursor: matches x drafting minutes x pointers x send rate x moving share', () => {
    it('reproduces the review cases at 20 Hz', () => {
        expect(M.cursorMonthly(TODAY()).calls).toBe(300 * 15 * 60 * 3 * 20 * 0.3); // 4.86 M
        expect(M.cursorMonthly(GROWTH()).calls).toBe(900 * 15 * 60 * 3 * 20 * 0.3); // 14.58 M
        expect(M.cursorMonthly(WORST()).calls).toBe(900 * 15 * 60 * 8 * 20); // 129.6 M
        expect(M.cursorMonthly(WORST()).callsTev).toBeCloseTo(108_864, 6);
    });
    it('is linear in each factor', () => {
        const base = M.cursorMonthly(TODAY()).calls;
        for (const [key, factor] of [['matchesPerMonth', 2], ['draftingMinutes', 3], ['pointers', 2], ['sendRateHz', 0.5],
            ['movingShare', 2]] as const) {
            const s = TODAY();
            const changed = M.cursorMonthly({ ...s, [key]: s[key] * factor }).calls;
            expect(changed, key).toBeCloseTo(base * factor, 6);
        }
    });
    it('bills every call but delivers events only up to the server cap', () => {
        expect(M.MEASURED.serverCursorCapHz).toBe(20);
        const atCap = M.cursorMonthly(TODAY());
        const over = M.cursorMonthly({ ...TODAY(), sendRateHz: 50 });
        expect(over.calls).toBeCloseTo(atCap.calls * 2.5, 6);
        expect(over.accepted).toBeCloseTo(atCap.accepted, 6);
        expect(over.dropped).toBeCloseTo(over.calls - over.accepted, 6);
        expect(atCap.dropped).toBe(0);
    });
    it('event egress = accepted x (members x message + caller reply) + dropped x empty reply', () => {
        const s = { ...TODAY(), sendRateHz: 30 };
        const c = M.cursorMonthly(s);
        const expected = c.accepted * (s.membersPerMatch * M.MESSAGE.cursorEvent + M.PROTOCOL.callerReply) +
            c.dropped * M.PROTOCOL.emptyReply;
        expect(c.egressBytes).toBeCloseTo(expected, 3);
        expect(c.tev).toBeCloseTo(M.tevForCalls(c.calls) + M.tevForEgress(c.egressBytes), 6);
    });
    it('counts every pointer as a member', () => {
        const c = M.cursorMonthly({ ...TODAY(), pointers: 8, membersPerMatch: 5 });
        expect(c.recipients).toBe(8);
    });
});

describe('sensitivity table', () => {
    it('5, 10 and 20 Hz for 2, 3 and 8 pointers; doubles with the rate below the cap', () => {
        const table = M.cursorSensitivity(TODAY());
        expect(table.map((r: { sendRateHz: number }) => r.sendRateHz)).toEqual([5, 10, 20]);
        for (const row of table) expect(row.cells.map((c: { pointers: number }) => c.pointers)).toEqual([2, 3, 8]);
        expect(table[1].cells[1].tev).toBeCloseTo(table[0].cells[1].tev * 2, 6);
        expect(table[2].cells[1].tev).toBeCloseTo(table[1].cells[1].tev * 2, 6);
        expect(table[2].cells[1].tev).toBeCloseTo(M.cursorMonthly(TODAY()).tev, 6);
    });
});

describe('the whole model', () => {
    for (const name of ['today', 'growth', 'worst']) {
        it(`${name}: classes add up, items add up to their class, the top three are the largest`, () => {
            const model = M.computeModel(M.scenarioFor(name), 6);
            const c = model.classes;
            expect(model.total).toBeCloseTo(c.calls.tev + c.egress.tev + c.storage.tev, 6);
            expect(model.share).toBeCloseTo(model.total / 100000, 9);
            const sumCalls = model.calls.reduce((s: number, i: { calls: number }) => s + i.calls, 0);
            const sumEgress = model.egress.reduce((s: number, i: { bytes: number }) => s + i.bytes, 0);
            expect(c.calls.amount).toBeCloseTo(sumCalls, 3);
            expect(c.egress.amount).toBeCloseTo(sumEgress, 3);
            expect(c.storage.amount).toBeCloseTo(model.storage.totalBytes, 3);
            const all = [...model.calls, ...model.egress].map((i: { tev: number }) => i.tev);
            expect(model.top3).toHaveLength(3);
            expect(model.top3[0].tev).toBeGreaterThanOrEqual(Math.max(...all));
            expect(model.top3[0].tev).toBeGreaterThanOrEqual(model.top3[1].tev);
            expect(model.top3[1].tev).toBeGreaterThanOrEqual(model.top3[2].tev);
            expect(model.top3[0].label).toBe('Cursor calls');
        });
    }
    it('the worst case is labelled a bound, runs every pointer at the cap and is over the budget', () => {
        const w = WORST();
        expect(w.label).toMatch(/upper bound, not a forecast/);
        expect(w.sendRateHz).toBe(M.MEASURED.serverCursorCapHz);
        expect(w.movingShare).toBe(1);
        expect(w.pointers).toBe(8);
        expect(M.computeModel(w, 6).total).toBeGreaterThan(100000);
        expect(M.computeModel(TODAY(), 6).total).toBeLessThan(100000);
    });
    it('session egress uses the measured cold loads', () => {
        const s = { ...TODAY(), routeShares: { costsOrTeambuilder: 1, baseReferenceOnly: 0, lobbies: 0, profile: 0, stats: 0,
            loadouts: 0 } };
        expect(M.sessionBytes(s)).toBe(626 + 41434);
    });
});

describe('storage', () => {
    it('grows with the months and sums its tables', () => {
        const s = GROWTH();
        const m1 = M.storageAfter(s, 1);
        const m12 = M.storageAfter(s, 12);
        expect(m12.totalBytes).toBeGreaterThan(m1.totalBytes);
        expect(m1.totalBytes).toBeCloseTo(m1.tables.reduce((x: number, t: { bytes: number }) => x + t.bytes, 0), 3);
        const history = (st: { tables: { name: string; bytes: number }[] }) =>
            st.tables.find((t) => t.name === 'match_session_history')?.bytes ?? 0;
        expect(history(m12)).toBeCloseTo(history(m1) * 12, 3);
    });
    it('lists every table of the module with its visibility', () => {
        const root = fileURLToPath(new URL('../../../spacetimedb/src/tables/', import.meta.url));
        const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.ts'));
        const module = new Map<string, string>();
        for (const f of files) {
            const src = readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
            const name = /name:\s*'([a-z0-9_]+)'/.exec(src)?.[1];
            if (!name) continue;
            const pub = /public:\s*true/.test(src);
            module.set(name, pub ? (/event:\s*true/.test(src) ? 'public event' : 'public') : 'private');
        }
        const model = new Map<string, string>(M.TABLES.map((t: { name: string; vis: string }) => [t.name, t.vis]));
        expect([...model.keys()].sort()).toEqual([...module.keys()].sort());
        for (const [name, vis] of module) expect(model.get(name), name).toBe(vis);
    });
});

describe('command line', () => {
    it('defaults to the summary of the three presets, storage of month 6', () => {
        expect(M.parseArgs([])).toEqual({ mode: 'summary', scenario: undefined, months: 6, overrides: {} });
    });
    it('keeps the old flags: --scenario, --months, --users, --matches-per-day, --concurrent, --all, --help', () => {
        expect(M.parseArgs(['--scenario', 'growth', '--months', '12'])).toMatchObject({ mode: 'detail', scenario: 'growth', months: 12 });
        expect(M.parseArgs(['--scenario', 'current']).scenario).toBe('today');
        expect(M.parseArgs(['--users', '300', '--matches-per-day', '40'])).toMatchObject({
            mode: 'detail', scenario: 'today', overrides: { activeUsers: 300, matchesPerMonth: 1200 },
        });
        expect(M.parseArgs(['--concurrent', '50']).overrides).toEqual({ concurrentUsers: 50 });
        expect(M.parseArgs(['--all']).mode).toBe('all');
        expect(M.parseArgs(['--help']).mode).toBe('help');
    });
    it('takes the cursor factors', () => {
        expect(M.parseArgs(['--send-rate', '10', '--pointers', '2', '--moving-share', '0.5', '--drafting-minutes', '20',
            '--members', '4', '--matches', '100']).overrides).toEqual({
            sendRateHz: 10, pointers: 2, movingShare: 0.5, draftingMinutes: 20, membersPerMatch: 4, matchesPerMonth: 100,
        });
    });
    it('refuses unknown options, scenarios and bad numbers', () => {
        expect(() => M.parseArgs(['--bogus'])).toThrow(/Unknown option/);
        expect(() => M.parseArgs(['--scenario', 'peak'])).toThrow(/Unknown scenario/);
        expect(() => M.parseArgs(['--months', '0'])).toThrow();
        expect(() => M.parseArgs(['--months', '1.5'])).toThrow();
        expect(() => M.parseArgs(['--moving-share', '2'])).toThrow();
        expect(() => M.parseArgs(['--users'])).toThrow();
    });
    it('main prints every mode and returns the exit code', () => {
        const out: string[] = [];
        const print = (text: string) => out.push(text);
        expect(M.main([], print)).toBe(0);
        expect(out.join('\n')).toMatch(/Cursor sensitivity/);
        expect(M.main(['--scenario', 'worst'], print)).toBe(0);
        expect(M.main(['--all'], print)).toBe(0);
        expect(M.main(['--help'], print)).toBe(0);
        expect(M.main(['--bogus'], print)).toBe(1);
    });
    it('a preset override applies to a copy, never to the preset', () => {
        const s = M.scenarioFor('today', { pointers: 8 });
        expect(s.pointers).toBe(8);
        expect(s.label).toMatch(/custom: pointers 8/);
        expect(M.SCENARIOS.today.pointers).toBe(3);
    });
});
