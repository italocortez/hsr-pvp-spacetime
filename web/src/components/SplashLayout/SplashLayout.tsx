import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { BrandLogo } from '@/components/BrandLogo/BrandLogo';
import { IpcButton } from '@/components/IpcButton/IpcButton';
import { useInShell } from '@/shell/shellContext';
import styles from './SplashLayout.module.css';

type Props = {
    /** Full-bleed background art (public path); decorative. */
    image: { src: string; width: number; height: number };
    /**
     * The small line above the heading. Optional: the standby, maintenance, out-of-date and
     * suspended screens have none (user ruling 2026-11-27); without it nothing renders above the h1.
     */
    eyebrow?: string;
    title: ReactNode;
    lede: ReactNode;
    /** Optional block between the title and the lede (the standby module pill). */
    children?: ReactNode;
    /** The CTA; default: the "Return to Base" link to `/` (the connection splashes pass Retry). */
    action?: ReactNode;
    /**
     * Default true: the brand mark links to `/`. False renders the mark without the link (the
     * suspended screen, whose one action is "Sign out" and whose address must not change).
     */
    brandLink?: boolean;
};

/**
 * Full-bleed editorial screen from design/mockups/standby.html (DESIGN.md §4.5): art + scrims,
 * brand mark, text column with one IPC CTA back to base, bottom HUD line. No top-right chip and
 * no sector text (user ruling, SUS2 fix pass).
 * Used by the standby page and, through `ErrorSplash`, the 404 and no-access pages, and through
 * `ConnectionSplash` the offline and maintenance screens. Inside the app shell (S14.1: the standby
 * block of an unported page) it renders without its own `main` and brand link.
 */
export function SplashLayout({
    image,
    eyebrow,
    title,
    lede,
    children,
    action = <IpcButton to="/">Return to Base</IpcButton>,
    brandLink = true,
}: Props) {
    // Inside the app shell (S14.1: the standby block of an unported page) the shell owns the
    // `main` landmark and the brand mark, and sets `--shell-offset` to its bar height.
    const inShell = useInShell();
    const Root = inShell ? 'div' : 'main';
    const brandContent = (
        <>
            <BrandLogo className={styles.brandLogo} />
            <span className={styles.brandWord}>IPC Battlegrounds</span>
        </>
    );
    return (
        <Root className={styles.splash}>
            <img
                className={styles.image}
                src={image.src}
                width={image.width}
                height={image.height}
                alt=""
                // LCP image. React 18 does not know the camelCase prop yet: pass the attribute.
                {...{ fetchpriority: 'high' }}
            />
            <div className={styles.scrimLeft} aria-hidden="true" />
            <div className={styles.scrimEdges} aria-hidden="true" />

            {/* The word is hidden on narrow screens; the label keeps the link's name (= the visible text). */}
            {!inShell &&
                (brandLink ? (
                    <Link className={styles.brand} to="/" aria-label="IPC Battlegrounds">
                        {brandContent}
                    </Link>
                ) : (
                    <div className={styles.brand}>{brandContent}</div>
                ))}

            <div className={styles.overlay}>
                {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
                <h1 className={styles.title}>{title}</h1>
                {children}
                <p className={styles.lede}>{lede}</p>
                <div className={styles.cta}>{action}</div>
            </div>

            <div className={styles.bottomHud} aria-hidden="true">
                <span>{'IPC // Battlegrounds'}</span>
                <span className={styles.sep} />
                <span>v0.9</span>
            </div>
        </Root>
    );
}
