/*
 * Moved to `lib/useFieldErrors.ts` in S14.5b3 (forms in other folders use it). This path re-exports it, so the lobby
 * settings form's imports and tests keep working; new callers import `@/lib/useFieldErrors`.
 */
export { ANNOUNCE_DELAY_MS, type FieldErrorsOptions, useFieldErrors } from '@/lib/useFieldErrors';
