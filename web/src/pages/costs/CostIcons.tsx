/*
 * The costs page's glyphs, one source each (component-hygiene Rule 6). All decorative: the
 * control that holds one carries the name.
 */

import { MagnifierIcon } from '@/components/SearchField/SearchField';

type IconProps = { className?: string };

/** A right chevron: the synergy expander (rotated when open); its one copy is shared since S14.5a. */
export { ChevronRightIcon } from '@/components/Icons/Icons';
/** An upward chevron: the sort direction (rotated for descending); its one copy is the intro's (S14.3a). */
export { ChevronUpIcon } from '@/components/PageIntro/PageIntro';

/** A magnifier with a minus: the empty state (the search field's magnifier, one source). */
export function NoResultsIcon({ className }: IconProps) {
    return <MagnifierIcon className={className} strokeWidth={1.6} minus />;
}
