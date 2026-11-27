import { memo } from 'react';
import styles from './EidolonStepper.module.css';

/*
 * The eidolon stepper (S14.5b3; design/mockups/profile.html `.eidStepper`): − E n +, E0 to E6. For every place that
 * sets a character's eidolon level: the profile's roster grid now, an admin roster editor or the team builder later.
 *
 * - The two buttons are named for the character ("Lower Kafka's eidolon"), since a grid holds many steppers.
 * - At the ends a button is shown but not offered (`aria-disabled`, not `disabled`): pressing + up to E6 keeps focus
 *   on the button instead of dropping it to the page.
 * - The value is an `output` (a polite live region), so a press reads the new level out. A caller that reads changes
 *   out itself (the roster grid, where a rollback would make every changed stepper speak) passes `liveValue={false}`.
 * - Touch: 32px buttons with a 44px hit area around each (review low 6).
 * - `disabled` (S14.5w, A233 item 6: a locked account): both buttons shown but not offered (`aria-disabled`, focus
 *   kept), described by the caller's reason (`describedBy`, the shared `LockNote`).
 */

export const EIDOLON_STEPPER_TEXT = {
    lower: (name: string) => `Lower ${name}’s eidolon`,
    raise: (name: string) => `Raise ${name}’s eidolon`,
    value: (level: number) => `E${level}`,
} as const;

export type EidolonStepperProps = {
    /** The character's shown name, for the buttons' names. */
    name: string;
    value: number;
    onChange: (level: number) => void;
    min?: number;
    max?: number;
    /** The tile form (a little larger targets, centred). */
    size?: 'small' | 'medium';
    /** The value reads itself out on a change (default); false when the caller announces. */
    liveValue?: boolean;
    /** Both buttons not offered (a locked account). */
    disabled?: boolean;
    /** The id of the line that says why it is disabled. */
    describedBy?: string;
};

export const EidolonStepper = memo(function EidolonStepper({
    name,
    value,
    onChange,
    min = 0,
    max = 6,
    size = 'small',
    liveValue = true,
    disabled = false,
    describedBy,
}: EidolonStepperProps) {
    const atMin = disabled || value <= min;
    const atMax = disabled || value >= max;
    return (
        // biome-ignore lint/a11y/useSemanticElements: a small labelled group of two buttons and a value, not a form fieldset
        <span
            className={styles.stepper}
            role="group"
            aria-label={`${name} eidolon`}
            data-size={size}
        >
            <button
                type="button"
                className={styles.button}
                aria-label={EIDOLON_STEPPER_TEXT.lower(name)}
                aria-disabled={atMin || undefined}
                aria-describedby={disabled ? describedBy : undefined}
                onClick={() => {
                    if (!atMin) onChange(value - 1);
                }}
            >
                <span aria-hidden="true">−</span>
            </button>
            <output className={styles.value} aria-live={liveValue ? undefined : 'off'}>
                {EIDOLON_STEPPER_TEXT.value(value)}
            </output>
            <button
                type="button"
                className={styles.button}
                aria-label={EIDOLON_STEPPER_TEXT.raise(name)}
                aria-disabled={atMax || undefined}
                aria-describedby={disabled ? describedBy : undefined}
                onClick={() => {
                    if (!atMax) onChange(value + 1);
                }}
            >
                <span aria-hidden="true">+</span>
            </button>
        </span>
    );
});
