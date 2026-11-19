import { createFileRoute } from '@tanstack/react-router';
import { ProfileHome } from '@/pages/profile/ProfileHome';

export const Route = createFileRoute('/_authed/profile/')({
    component: ProfileHome,
});
