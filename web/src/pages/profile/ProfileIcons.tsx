import type { ReactNode } from 'react';

/*
 * The profile page's own glyphs (profile.html), one source each (component-hygiene Rule 6). Decorative: the card or
 * cell that holds one carries the name. Shared glyphs (pencil, copy, tick, bin, chevron, arrow, camera) are in
 * `@/components/Icons`, the person in `@/components/PersonIcon`, Discord in `@/components/DiscordIcon`.
 */

type IconProps = { className?: string };

function Glyph({ className, children }: IconProps & { children: ReactNode }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

/** Crossed swords: matches played. */
export function SwordsIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <path d="M14.5 17.5 3 6V3h3l11.5 11.5" />
            <path d="m13 19 6-6" />
            <path d="m16 16 4 4" />
            <path d="m19 21 2-2" />
            <path d="M14.5 6.5 18 3h3v3l-3.5 3.5" />
            <path d="m5 14 4 4" />
            <path d="m7 17-3 3" />
            <path d="m3 19 2 2" />
        </Glyph>
    );
}

/** A trophy: wins. */
export function TrophyIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
            <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
            <path d="M4 22h16" />
            <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
            <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
            <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
        </Glyph>
    );
}

/** An eye: matches spectated. */
export function EyeIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
            <circle cx="12" cy="12" r="3" />
        </Glyph>
    );
}

/** A medal: the achievement title. */
export function MedalIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <circle cx="12" cy="8" r="6" />
            <path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />
        </Glyph>
    );
}

/** Two people: the roster. */
export function UsersIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </Glyph>
    );
}

/** A clock turning back: match history. */
export function HistoryIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <path d="M3 3v5h5" />
            <path d="M3.05 13A9 9 0 1 0 6 5.3L3 8" />
            <path d="M12 7v5l4 2" />
        </Glyph>
    );
}

/** Three bars: the stats dashboard. */
export function BarsIcon({ className }: IconProps) {
    return (
        <Glyph className={className}>
            <path d="M18 20V10" />
            <path d="M12 20V4" />
            <path d="M6 20v-6" />
        </Glyph>
    );
}
