import { StarIcon } from '@/components/Icons/Icons';
import hidden from '@/styles/visuallyHidden.module.css';
import styles from './RarityBadge.module.css';

/*
 * The rarity badge of the cost tables (S14.2; the mockup's `.rarityBadge`): the number and a star
 * on the rarity colour (`--lc-5star`, `--lc-4star`, and `--lc-3star` for 3-star light cones, user
 * ruling 2026-11-16 item 4). Read as "5 star". The star glyph is the shared `StarIcon` (S14.5e).
 */

export function RarityBadge({ rarity }: { rarity: number }) {
    const tier = rarity >= 5 ? '5' : rarity === 4 ? '4' : '3';
    return (
        <span className={styles.badge} data-tier={tier}>
            {rarity}
            <StarIcon className={styles.star} />
            <span className={hidden.visuallyHidden}> star</span>
        </span>
    );
}
