import { describe, expect, it } from 'vitest';
import { matchesPhrase } from './ConfirmByTypingDialog';

/* T-S14.5a: the phrase check of the confirm-by-typing dialog (the dialog itself is covered by the profile tests). */

describe('matchesPhrase', () => {
    it.each([
        ['delete', true],
        ['  DELETE ', true],
        ['Delete', true],
        ['delet', false],
        ['delete it', false],
        ['', false],
    ])('%j: %s', (typed, expected) => {
        expect(matchesPhrase(typed, 'delete')).toBe(expected);
    });
});
