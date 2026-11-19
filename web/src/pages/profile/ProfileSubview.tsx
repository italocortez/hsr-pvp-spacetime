import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { ArrowLeftIcon } from '@/components/Icons/Icons';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { HistoryIcon } from './ProfileIcons';
import styles from './ProfileSubview.module.css';
import { type SubviewKind, PROFILE_TEXT as TEXT } from './profileText';

/*
 * A profile sub-view on the shared frame (S14.5a): the mockup's panel bar (back to the home, the kicker, the italic
 * title with its iris word) and, until its step lands, an honest stub (the mockup's `.panelStub`). Titles and the
 * player card come with S14.5e, the roster with S14.5b, the stats with S14.5d; the history stays the mockup's stub
 * (A226 R8). A view that has landed passes its content as `children` in place of the stub (the roster, S14.5b2).
 */

export function ProfileSubview({ kind, children }: { kind: SubviewKind; children?: ReactNode }) {
    const text = TEXT.sub[kind];
    useDocumentTitle(TEXT.subTitle(text.title));
    return (
        <section className={styles.view} aria-labelledby={`profile-${kind}-title`}>
            <div className={styles.bar}>
                <Link
                    to="/profile"
                    className={styles.back}
                    aria-label={TEXT.back}
                    title={TEXT.back}
                >
                    <ArrowLeftIcon className={styles.backIcon} />
                </Link>
                <div>
                    <p className={styles.kicker}>{text.kicker}</p>
                    <h2 id={`profile-${kind}-title`} className={styles.title}>
                        {text.lead} <em>{text.word}</em>
                    </h2>
                </div>
            </div>
            {children ?? (
                <div className={styles.stub}>
                    <span className={styles.stubIcon} aria-hidden="true">
                        <HistoryIcon />
                    </span>
                    <p className={styles.stubTitle}>
                        {kind === 'history' ? TEXT.historyStubTitle : TEXT.stubTitle}
                    </p>
                    {'stub' in text && <p className={styles.stubText}>{text.stub}</p>}
                </div>
            )}
        </section>
    );
}
