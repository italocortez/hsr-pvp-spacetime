/*
 * The roster view's three open look questions (S14.5b2), for the user's pick. The page builds variant A; on the dev
 * server only, a hash on `/profile/roster` shows B so both can be compared on the real page, and the dev fixture page
 * (`/dev/roster`, `web/src/dev/RosterDemo.tsx`) takes them as address parameters:
 *
 * - delete: A a dialog naming the account and what is lost; B the mockup's two-press button ("Confirm delete?" for
 *   3 s). `#ab-deleteB`, `?delete=B`.
 * - chips on phones (560px and below): A they wrap onto more rows; B one row that scrolls sideways. `#ab-chipsB`,
 *   `?chips=B`.
 * - rename: A the profile's pencil field (`InlineEditField`); B the mockup's always-open field that saves when you
 *   leave it. `#ab-renameB`, `?rename=B`.
 *
 * Several together: `#ab-deleteB-chipsB-renameB`. Behind `import.meta.env.DEV`: a production build always gets A.
 */

export type RosterVariants = {
    delete: 'dialog' | 'twoPress';
    chips: 'wrap' | 'scroll';
    rename: 'pencil' | 'open';
};

export const ROSTER_VARIANTS_A: RosterVariants = {
    delete: 'dialog',
    chips: 'wrap',
    rename: 'pencil',
};

/** The variants a set of B flags asks for. */
export function rosterVariantsOf(b: { delete?: boolean; chips?: boolean; rename?: boolean }) {
    return {
        delete: b.delete ? 'twoPress' : 'dialog',
        chips: b.chips ? 'scroll' : 'wrap',
        rename: b.rename ? 'open' : 'pencil',
    } satisfies RosterVariants;
}

/** The page's variants: A, or on the dev server the B flags of an `#ab-` hash. */
export function rosterVariants(): RosterVariants {
    if (!import.meta.env.DEV || typeof window === 'undefined') return ROSTER_VARIANTS_A;
    const hash = window.location.hash;
    if (!hash.startsWith('#ab-')) return ROSTER_VARIANTS_A;
    return rosterVariantsOf({
        delete: hash.includes('deleteB'),
        chips: hash.includes('chipsB'),
        rename: hash.includes('renameB'),
    });
}
