/*
 * The profile's two open look questions (S14.5a), for the user's pick. The page builds variant A; on the dev server
 * only, a hash shows variant B so both can be compared on the real page:
 *
 * - L1, name editing: A the mockup's in-place field (`inline`), B a boxed field with a counter and Save / Cancel
 *   (`panel`). `#ab-L1B`.
 * - L2, the rail on phones and tablets (one column, 1040px and below): A the rail above every sub-view (the
 *   mockup's), B a sub-view first and the rail under it. `#ab-L2B`.
 *
 * Both hashes together: `#ab-L1B-L2B`. Behind `import.meta.env.DEV`: a production build always gets A.
 */

export type ProfileVariants = { nameForm: 'inline' | 'panel'; railOnSubview: 'above' | 'below' };

const A: ProfileVariants = { nameForm: 'inline', railOnSubview: 'above' };

export function profileVariants(): ProfileVariants {
    if (!import.meta.env.DEV || typeof window === 'undefined') return A;
    const hash = window.location.hash;
    if (!hash.startsWith('#ab-')) return A;
    return {
        nameForm: hash.includes('L1B') ? 'panel' : 'inline',
        railOnSubview: hash.includes('L2B') ? 'below' : 'above',
    };
}
