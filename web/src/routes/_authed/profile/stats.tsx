import { createFileRoute } from '@tanstack/react-router';
import { StatsView } from '@/pages/profile/StatsView';

export const Route = createFileRoute('/_authed/profile/stats')({
    component: StatsView,
});
