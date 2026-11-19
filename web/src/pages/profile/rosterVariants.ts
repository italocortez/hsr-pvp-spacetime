/*
 * The roster view's open look questions (S14.5b2, S14.5b3), for the user's pick. The page builds variant A; on the dev
 * server only, a hash on `/profile/roster` shows B so both can be compared on the real page, and the dev fixture page
 * (`/dev/roster`, `web/src/dev/RosterDemo.tsx`) takes them as address parameters:
 *
 * - delete: A a dialog naming the account and what is lost; B the mockup's two-press button ("Confirm delete?" for
 *   3 s). `#ab-deleteB`, `?delete=B`.
 * - chips on phones (560px and below): A they wrap onto more rows; B one row that scrolls sideways. `#ab-chipsB`,
 *   `?chips=B`.
 * - rename: A the profile's pencil field (`InlineEditField`); B the mockup's always-open field that saves when you
 *   leave it. `#ab-renameB`, `?rename=B`.
 * - card (S14.5b3, research L1): A the mockup's row card; B a square tile like the team builder's pool. `#ab-cardB`,
 *   `?card=B`.
 * - save (S14.5b3, research L4): A the text line; B the team builder's ring icon. `#ab-saveB`, `?save=B`.
 *
 * Several together: `#ab-deleteB-chipsB-renameB`. Behind `import.meta.env.DEV`: a production build always gets A.
 */

export type RosterVariants = {
    delete: 'dialog' | 'twoPress';
    chips: 'wrap' | 'scroll';
    rename: 'pencil' | 'open';
    card: 'row' | 'tile';
    save: 'line' | 'ring';
};

export const ROSTER_VARIANTS_A: RosterVariants = {
    delete: 'dialog',
    chips: 'wrap',
    rename: 'pencil',
    card: 'row',
    save: 'line',
};

/** The variants a set of B flags asks for. */
export function rosterVariantsOf(b: {
    delete?: boolean;
    chips?: boolean;
    rename?: boolean;
    card?: boolean;
    save?: boolean;
}) {
    return {
        delete: b.delete ? 'twoPress' : 'dialog',
        chips: b.chips ? 'scroll' : 'wrap',
        rename: b.rename ? 'open' : 'pencil',
        card: b.card ? 'tile' : 'row',
        save: b.save ? 'ring' : 'line',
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
        card: hash.includes('cardB'),
        save: hash.includes('saveB'),
    });
}
