import type { AccountRatingConfig, HsrCharacter } from '@bindings/types';
import { Link } from '@tanstack/react-router';
import { InfoPopover } from '@/components/InfoPopover/InfoPopover';
import { RemoteImage } from '@/components/RemoteImage/RemoteImage';
import { MODE_SHORT } from '@/lib/rosterModel';
import styles from './ProfileRail.module.css';
import {
    type ActiveAccount,
    formatCount,
    type MmrSummary,
    MODE_KEYS,
    ratingWeights,
    regionLabel,
} from './profileModel';
import { PROFILE_TEXT as TEXT } from './profileText';

/*
 * The profile's rail (profile.html `.rail`): the avatar's portrait ("Equipped"), the MMR card (Global and the three
 * modes of the active season) and the active game account with its rating and the rating explanation (the shared
 * `InfoPopover` panel). A guest has no game accounts: the card says so.
 */

export function ProfileRail({
    avatar,
    avatarLoading,
    mmr,
    isGuest,
    account,
    accountKnown,
    ratingConfig,
}: {
    avatar: HsrCharacter | undefined;
    avatarLoading: boolean;
    mmr: MmrSummary;
    isGuest: boolean;
    account: ActiveAccount | undefined;
    /** The roster view has answered (so "no account" is true, not "not loaded yet"). */
    accountKnown: boolean;
    ratingConfig: AccountRatingConfig | undefined;
}) {
    const weights = ratingWeights(ratingConfig);
    return (
        <aside className={styles.rail} aria-label={TEXT.railLabel}>
            <figure className={styles.showcase} data-loading={avatarLoading || undefined}>
                {avatar && (
                    <RemoteImage
                        src={avatar.imageUrl}
                        alt=""
                        width={296}
                        height={395}
                        aboveFold
                        className={styles.showcaseImage}
                    />
                )}
                <figcaption className={styles.showcaseTag}>
                    <span className={styles.showcaseKicker}>{TEXT.equipped}</span>
                    <span className={styles.showcaseName}>
                        {avatar ? avatar.displayName : avatarLoading ? '…' : TEXT.noAvatar}
                    </span>
                </figcaption>
            </figure>

            <section className={styles.card} aria-label={TEXT.globalMmr}>
                <div className={styles.mmrPrimary}>
                    <span className={styles.cardLabel}>{TEXT.globalMmr}</span>
                    <span className={styles.mmrValue}>{formatCount(mmr.global)}</span>
                </div>
                <div className={styles.divider} />
                <dl className={styles.modes}>
                    {MODE_KEYS.map((key) => (
                        <div key={key} className={styles.mode}>
                            <dt className={styles.modeLabel}>
                                <abbr title={TEXT.modeTitle[key]}>{MODE_SHORT[key]}</abbr>
                            </dt>
                            <dd className={styles.modeValue}>{formatCount(mmr[key])}</dd>
                        </div>
                    ))}
                </dl>
                <p className={styles.note}>{TEXT.mmrNote}</p>
            </section>

            <section className={styles.card} aria-label={TEXT.activeAccount}>
                <span className={styles.accountKicker}>{TEXT.activeAccount}</span>
                {isGuest ? (
                    <p className={styles.accountEmpty}>{TEXT.noAccountGuest}</p>
                ) : account ? (
                    <>
                        <p className={styles.accountName}>{account.label}</p>
                        <p className={styles.accountMeta}>
                            {TEXT.accountMeta(regionLabel(account.region), account.uid)}
                        </p>
                        <div className={styles.ratingRow}>
                            <span className={styles.ratingGroup}>
                                <span className={styles.ratingLabel}>{TEXT.rating}</span>
                                <InfoPopover
                                    label={TEXT.ratingInfo}
                                    heading={TEXT.ratingHeading}
                                    list={[
                                        TEXT.ratingDepth(weights.depth),
                                        TEXT.ratingBreadth(weights.breadth),
                                    ]}
                                    foot={`${TEXT.ratingWeights} ${TEXT.ratingFoot}`}
                                    className={styles.ratingInfo}
                                >
                                    {TEXT.ratingText}
                                </InfoPopover>
                            </span>
                            <span className={styles.ratingValue}>
                                {formatCount(account.rating)}
                            </span>
                        </div>
                    </>
                ) : (
                    <p className={styles.accountEmpty}>
                        {accountKnown ? (
                            <>
                                {TEXT.noAccount}{' '}
                                <Link to="/profile/roster" className={styles.link}>
                                    {TEXT.addAccount}
                                </Link>
                            </>
                        ) : (
                            '…'
                        )}
                    </p>
                )}
            </section>
        </aside>
    );
}
