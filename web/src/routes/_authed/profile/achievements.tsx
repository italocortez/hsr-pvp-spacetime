import { createFileRoute } from '@tanstack/react-router';
import { ProfileSubview } from '@/pages/profile/ProfileSubview';

export const Route = createFileRoute('/_authed/profile/achievements')({
    component: () => <ProfileSubview kind="achievements" />,
});
