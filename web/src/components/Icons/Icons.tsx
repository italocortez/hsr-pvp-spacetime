/*
 * Glyphs used by more than one page or shared component, one source each (component-hygiene Rule 6). All decorative
 * (`aria-hidden`): the control or text that holds one carries the name. S14.5a: the pencil, check and trash moved
 * here from the team builder's icons, the right chevron from the costs page's (both files re-export them), for the
 * profile page and the shared edit field, picker and confirmation dialog.
 */

import type { ReactNode } from 'react';

type IconProps = { className?: string };

function Stroke({
    className,
    width = 2,
    children,
}: IconProps & { width?: number | string; children: ReactNode }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={width}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

/** A pencil: rename, edit in place. */
export function PencilIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </Stroke>
    );
}

/** A tick: done, chosen. */
export function CheckIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M20 6 9 17l-5-5" />
        </Stroke>
    );
}

/** A bin: delete. */
export function TrashIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M3 6h18" />
            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
        </Stroke>
    );
}

/** A right chevron: an expander (rotated when open), a card that leads somewhere. */
export function ChevronRightIcon({ className }: IconProps) {
    return (
        <Stroke className={className} width="2.4">
            <path d="m9 18 6-6-6-6" />
        </Stroke>
    );
}

/** A left arrow: back to the page above. */
export function ArrowLeftIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
        </Stroke>
    );
}

/** Two sheets: copy, duplicate (the team builder's Duplicate until S14.5a). */
export function CopyIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </Stroke>
    );
}

/** A tick in a circle: verified, linked. */
export function CheckCircleIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <path d="M22 4 12 14.01l-3-3" />
        </Stroke>
    );
}

/** A cross: close, cancel (the shared Dialog's close button, the edit field's cancel; S14.5a2-fix). */
export function CloseIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M18 6 6 18M6 6l12 12" />
        </Stroke>
    );
}

/** A plus: add a new one (S14.5b2: a new game account). */
export function PlusIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M12 5v14M5 12h14" />
        </Stroke>
    );
}

/** A padlock: a value that cannot be changed here (S14.5b2: a game account's region). */
export function LockIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <rect x="3" y="11" width="18" height="11" rx="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </Stroke>
    );
}

/** A medal: an achievement title (S14.5e: moved here from the profile's icons for the shared player card). */
export function MedalIcon({ className }: IconProps) {
    return (
        <Stroke className={className} width="1.7">
            <circle cx="12" cy="8" r="6" />
            <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
        </Stroke>
    );
}

/** A filled star: a rarity badge, a one-of-a-kind title (S14.5e: moved here from `RarityBadge`). */
export function StarIcon({ className }: IconProps) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2l2.9 6.3 6.9.6-5.2 4.5 1.6 6.7L12 17l-6.2 3.6 1.6-6.7L2.2 8.9l6.9-.6z" />
        </svg>
    );
}

/** A camera: change a picture. */
export function CameraIcon({ className }: IconProps) {
    return (
        <Stroke className={className}>
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
        </Stroke>
    );
}
