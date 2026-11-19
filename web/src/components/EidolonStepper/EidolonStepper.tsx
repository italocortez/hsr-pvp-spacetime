import { memo } from 'react';
import styles from './EidolonStepper.module.css';

/*
 * The eidolon stepper (S14.5b3; design/mockups/profile.html `.eidStepper`): − E n +, E0 to E6. For every place that
 * sets a character's eidolon level: the profile's roster grid now, an admin roster editor or the team builder later.
 *
 * - The two buttons are named for the character ("Lower Kafka's eidolon"), since a grid holds many steppers.
 * - At the ends a button is shown but not offered (`aria-disabled`, not `disabled`): pressing + up to E6 keeps focus
 *   on the button instead of dropping it to the page.
 * - The value is an `output` (a polite live region), so a press reads the new level out.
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
};

export const EidolonStepper = memo(function EidolonStepper({
    name,
    value,
    onChange,
    min = 0,
    max = 6,
    size = 'small',
}: EidolonStepperProps) {
    const atMin = value <= min;
    const atMax = value >= max;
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
                onClick={() => {
                    if (!atMin) onChange(value - 1);
                }}
            >
                <span aria-hidden="true">−</span>
            </button>
            <output className={styles.value}>{EIDOLON_STEPPER_TEXT.value(value)}</output>
            <button
                type="button"
                className={styles.button}
                aria-label={EIDOLON_STEPPER_TEXT.raise(name)}
                aria-disabled={atMax || undefined}
                onClick={() => {
                    if (!atMax) onChange(value + 1);
                }}
            >
                <span aria-hidden="true">+</span>
            </button>
        </span>
    );
});
