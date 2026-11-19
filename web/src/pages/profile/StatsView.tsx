import { ProfileSubview } from './ProfileSubview';
import { StatsDashboard } from './StatsDashboard';
import { useStatsControls } from './useStatsControls';
import { useStatsData } from './useStatsData';

/*
 * `/profile/stats` (S14.5d2): the sub-view's bar and the stats dashboard on the live rows (`useStatsData`). The Mode
 * filter also picks the rating history's argument set, so the controls live here, above both.
 */

export function StatsView() {
    const controls = useStatsControls();
    const data = useStatsData(controls.filters.mode);
    return (
        <ProfileSubview kind="stats">
            <StatsDashboard data={data} controls={controls} />
        </ProfileSubview>
    );
}
