import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { failureOfRefusal, ROSTER_REFUSAL } from './rosterEdits';

/*
 * T-S14.5b3 fix pass (review test gap 9): the refusal texts the roster save queue reads, pinned to the module's own
 * source, so a reworded refusal fails here instead of turning a "too quickly" into a rollback or a stale name into a
 * refusal. Read as text for the reason `gameAccounts.pin.test.ts` gives (the module's helpers cannot be imported into
 * the web suite).
 */

const moduleRoot = [process.cwd(), dirname(process.cwd())]
    .map((d) => join(d, 'spacetimedb', 'src'))
    .find((d) => existsSync(d)) as string;
const moduleSource = (path: string) => readFileSync(join(moduleRoot, path), 'utf8');

const reducers = moduleSource('reducers/roster/roster.ts');
const mutations = moduleSource('helpers/roster/rosterMutations.ts');
const abuse = moduleSource('helpers/lobby/abuseControls.ts');

/** A template literal of the source with each `${…}` filled with `name`. */
function filled(source: string, pattern: RegExp, name: string): string {
    const match = pattern.exec(source);
    if (!match?.[1]) throw new Error(`not found: ${pattern}`);
    return match[1].replace(/\$\{[^}]+\}/g, name);
}

describe('the roster refusals the queue reads', () => {
    it('"too quickly" is the shared allowance text the roster reducers pass', () => {
        expect(reducers).toContain(
            'consumeMembershipAllowance(ctx, user.id, MEMBERSHIP_ACTION_TEXT)',
        );
        expect(abuse).toContain(
            `export const MEMBERSHIP_ACTION_TEXT = '${ROSTER_REFUSAL.tooFast}';`,
        );
        expect(failureOfRefusal(ROSTER_REFUSAL.tooFast)).toEqual({ kind: 'too-fast' });
    });

    it('the account refusals are the module’s', () => {
        expect(reducers).toContain(`throw new SenderError('${ROSTER_REFUSAL.accountNotFound}')`);
        expect(reducers).toContain(`throw new SenderError('${ROSTER_REFUSAL.notYours}')`);
    });

    it('a name not on the account and an unknown character read as a stale name', () => {
        const notFound = filled(
            mutations,
            /SenderError\(`(Character "\$\{[^}]+\}" not found[^`]*)`\)/,
            'kafka',
        );
        const invalid = filled(mutations, /SenderError\(`(Invalid character: [^`]*)`\)/, 'nobody');
        expect(failureOfRefusal(notFound)).toEqual({ kind: 'stale', name: 'kafka' });
        expect(failureOfRefusal(invalid)).toEqual({ kind: 'stale', name: 'nobody' });
    });
});
