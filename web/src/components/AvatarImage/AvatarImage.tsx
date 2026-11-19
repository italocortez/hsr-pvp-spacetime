import type { CSSProperties } from 'react';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import styles from './AvatarImage.module.css';

/*
 * A round avatar (S14.5a2, A231 item 9): the person's initial on a disc, with the avatar character's portrait over it
 * (`RemoteImage`) when there is one. The initial shows while the portrait loads, when there is none, and when it fails
 * (the portrait then leaves the tree). Decorative: the name beside it, or the control around it, says who it is. Used
 * by the bar's account chip and the profile header's avatar button. The caller's `className` gives the disc its look
 * (border, background, the initial's type); the size is `size` px.
 */

export function AvatarImage({
    name,
    imageUrl,
    size,
    aboveFold = true,
    className,
}: {
    /** The person's name: its first character is the initial. */
    name: string;
    /** The avatar character's portrait (UploadThing), or undefined for none (yet). */
    imageUrl: string | undefined;
    size: number;
    aboveFold?: boolean;
    className?: string;
}) {
    return (
        <span
            className={className ? `${styles.disc} ${className}` : styles.disc}
            style={{ '--avatar-size': `${size}px` } as CSSProperties}
            aria-hidden="true"
            data-avatar-image=""
        >
            <span className={styles.initial}>{initialOf(name)}</span>
            {imageUrl && (
                <RemoteImage
                    src={imageUrl}
                    alt=""
                    width={size}
                    height={size}
                    aboveFold={aboveFold}
                    className={styles.image}
                    fallback={null}
                />
            )}
        </span>
    );
}

/**
 * The first character of `name` as the reader sees it (a grapheme: an emoji sequence, a letter
 * with its combining marks), upper-cased unless that would make it more than one character
 * (`ß` upper-cases to "SS"); `?` for a blank name. The avatar fallback.
 */
export function initialOf(name: string): string {
    const first = firstGrapheme(name.trim());
    if (!first) return '?';
    const upper = first.toLocaleUpperCase();
    return Array.from(upper).length === Array.from(first).length ? upper : first;
}

function firstGrapheme(text: string): string | undefined {
    if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
        const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text);
        for (const { segment } of segments) return segment;
        return undefined;
    }
    // No Segmenter: one whole code point (never half of a surrogate pair).
    return Array.from(text)[0];
}
