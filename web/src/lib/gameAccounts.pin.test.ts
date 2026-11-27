import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    defaultAccountName,
    GAME_ACCOUNT_MAX,
    GAME_ACCOUNT_NAME_MAX,
    GAME_ACCOUNT_TEXT,
    gameAccountNameError,
    regionOfUid,
    uidError,
} from './gameAccounts';

/*
 * T-S14.5b2 fix pass (review M2): the rules `gameAccounts.ts` mirrors, pinned to the module's own source, so a change
 * on the module's side fails here instead of leaving the page's checks quietly out of step.
 *
 * Why the module's source is read as text: the module's helpers throw `SenderError` from `spacetimedb/server`, and
 * the web suite does not resolve the module's `@module/` paths, so they cannot be imported here; the unit suite, where
 * `shared/lobby-rules/lobbySettings.test.ts` imports the module's helpers for the same kind of pin, cannot import this
 * file (it reaches `@/` paths that suite's TypeScript project does not know). The lobby rules test also pins module
 * decisions by their source text (`moduleSource`); this follows it. Nothing here reaches the web bundle.
 */

// jsdom gives this file a non-file import.meta.url: the repository is found from the cwd (as in costChartModel.test.ts).
const moduleRoot = [process.cwd(), dirname(process.cwd())]
    .map((d) => join(d, 'spacetimedb', 'src'))
    .find((d) => existsSync(d)) as string;
const moduleSource = (path: string) => readFileSync(join(moduleRoot, path), 'utf8');

const helpers = moduleSource('helpers/roster/rosterHelpers.ts');
const reducers = moduleSource('reducers/roster/roster.ts');

/** The body of `export const create_hsr_account = …` / `update_hsr_account`, up to the next reducer. */
function reducerBody(name: string): string {
    const start = reducers.indexOf(`export const ${name} =`);
    if (start < 0) throw new Error(`${name} not found`);
    const next = reducers.indexOf('export const ', start + 1);
    return reducers.slice(start, next < 0 ? undefined : next);
}

describe('the game account rules mirrored from the module (pinned to its source)', () => {
    it('the name length: MAX_DISPLAY_LABEL_LENGTH and its sentence', () => {
        const max = /export const MAX_DISPLAY_LABEL_LENGTH = (\d+);/.exec(helpers)?.[1];
        expect(Number(max)).toBe(GAME_ACCOUNT_NAME_MAX);
        // The module's template literal, as written in its source.
        const sentence = [
            '`Display label cannot exceed $',
            '{MAX_DISPLAY_LABEL_LENGTH} characters`',
        ];
        expect(helpers).toContain(`throw new SenderError(${sentence.join('')});`);
        expect(GAME_ACCOUNT_TEXT.nameTooLong).toBe(
            `Display label cannot exceed ${Number(max)} characters`,
        );
        expect(gameAccountNameError('x'.repeat(Number(max) + 1))).toBe(
            GAME_ACCOUNT_TEXT.nameTooLong,
        );
    });

    it('a blank name: refused on a rename with the module’s sentence; named "Account N" on creation', () => {
        const update = reducerBody('update_hsr_account');
        expect(update).toContain('const trimmed = displayLabel.trim();');
        expect(update).toContain(
            `if (!trimmed) throw new SenderError('${GAME_ACCOUNT_TEXT.nameEmpty}');`,
        );
        const create = reducerBody('create_hsr_account');
        expect(create).toContain(
            "const label = displayLabel.trim() || 'Account ' + (existing.length + 1);",
        );
        expect(defaultAccountName(2)).toBe(`Account ${2 + 1}`);
    });

    it('the UID: nine digits, the first one in the region map, with the module’s sentences', () => {
        const validate = /export function validateUid[\s\S]*?\n}/.exec(helpers)?.[0] ?? '';
        expect(validate).toContain('if (!/^\\d{9}$/.test(uid)) {');
        expect(validate).toContain(`throw new SenderError('${GAME_ACCOUNT_TEXT.uidFormat}');`);
        expect(validate).toContain('if (!REGION_MAP[uid[0]]) {');
        expect(validate).toContain(`throw new SenderError(\`${GAME_ACCOUNT_TEXT.uidRegion}\`);`);
    });

    it('the region map: each first digit gives the module’s region, the others none', () => {
        const block = /const REGION_MAP: Record<string, string> = \{([\s\S]*?)\};/.exec(
            helpers,
        )?.[1];
        if (!block) throw new Error('REGION_MAP not found');
        const map = Object.fromEntries(
            [...block.matchAll(/'(\d)':\s*'([^']+)'/g)].map((m) => [m[1], m[2]]),
        );
        expect(Object.keys(map).length).toBeGreaterThan(0);
        for (const digit of '0123456789') {
            const uid = `${digit}12345678`;
            expect(regionOfUid(uid)).toBe(map[digit]);
            expect(uidError(uid) === null).toBe(map[digit] !== undefined);
        }
        // The region sentence names exactly the map's digits.
        const digits = Object.keys(map).sort();
        expect(GAME_ACCOUNT_TEXT.uidRegion).toBe(
            `Invalid UID: first digit must be ${digits.slice(0, -1).join(', ')}, or ${digits.at(-1)}`,
        );
    });

    it('the account limit and its sentence', () => {
        const create = reducerBody('create_hsr_account');
        const limit = /if \(existing\.length >= (\d+)\) \{/.exec(create)?.[1];
        expect(Number(limit)).toBe(GAME_ACCOUNT_MAX);
        expect(create).toContain(`throw new SenderError('${GAME_ACCOUNT_TEXT.tooMany}');`);
        expect(GAME_ACCOUNT_TEXT.tooMany).toBe(`Maximum ${Number(limit)} HSR accounts per user`);
    });

    // T-S14.5w (A233 item 12): the page's own-UID check reads as the module's refusal of the same case.
    it('a UID the caller already has: the module’s sentence, refused in create_hsr_account', () => {
        expect(helpers).toContain(
            `export const OWN_DUPLICATE_UID_TEXT = '${GAME_ACCOUNT_TEXT.ownDuplicate}';`,
        );
        expect(reducerBody('create_hsr_account')).toContain(
            'if (userHoldsUid(ctx, user.id, uid)) throw new SenderError(OWN_DUPLICATE_UID_TEXT);',
        );
    });
});
