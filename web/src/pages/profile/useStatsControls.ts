import { useCallback, useState } from 'react';
import { NO_FILTERS, type StatsFilters, type TopN } from './statsModel';

/*
 * The stats view's controls (S14.5d2): the four filters and each ranked chart's Top N. Page state only (not in the
 * address, not stored): the view opens on All and Top 8, as the mockup. Lifted out of the view because the Mode filter
 * also picks the rating history's subscription (`useStatsData`).
 */

export type TopKey = 'characters' | 'matchups' | 'banned' | 'faced';

/** The mockup's selected option on every ranked chart. */
export const DEFAULT_TOP: Record<TopKey, TopN> = {
    characters: 8,
    matchups: 8,
    banned: 8,
    faced: 8,
};

export type StatsControls = {
    filters: StatsFilters;
    setFilter: <K extends keyof StatsFilters>(key: K, value: StatsFilters[K]) => void;
    top: Record<TopKey, TopN>;
    setTop: (key: TopKey, value: TopN) => void;
};

export function useStatsControls(initial: StatsFilters = NO_FILTERS): StatsControls {
    const [filters, setFilters] = useState<StatsFilters>(initial);
    const [top, setTops] = useState<Record<TopKey, TopN>>(DEFAULT_TOP);
    const setFilter = useCallback(
        <K extends keyof StatsFilters>(key: K, value: StatsFilters[K]) =>
            setFilters((f) => ({ ...f, [key]: value })),
        [],
    );
    const setTop = useCallback(
        (key: TopKey, value: TopN) => setTops((t) => ({ ...t, [key]: value })),
        [],
    );
    return { filters, setFilter, top, setTop };
}
