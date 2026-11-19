import { createFileRoute } from '@tanstack/react-router';
import { ProfileLayout } from '@/pages/profile/ProfileLayout';

/** S14.5a: the profile's frame (header, rail); its views are the child routes. */
export const Route = createFileRoute('/_authed/profile')({
    component: ProfileLayout,
});
