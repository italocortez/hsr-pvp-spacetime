import { createFileRoute } from '@tanstack/react-router';
import { AchievementsView } from '@/pages/profile/AchievementsView';

export const Route = createFileRoute('/_authed/profile/achievements')({
    component: AchievementsView,
});
