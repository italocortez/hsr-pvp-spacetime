import { createFileRoute } from '@tanstack/react-router';
import { RosterView } from '@/pages/profile/RosterView';

export const Route = createFileRoute('/_authed/profile/roster')({
    component: RosterView,
});
