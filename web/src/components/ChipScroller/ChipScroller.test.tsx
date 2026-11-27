import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChipScroller, scrollItemIntoRow } from './ChipScroller';

/*
 * T-S14.5w (A233 item 8): the shared chip row. When the row scrolls (a phone), the selected chip is scrolled into view
 * sideways only, clear of the edge fades, on mount and when the selection changes; a row that fits never scrolls.
 * jsdom has no layout: the row's and the chip's boxes are given by hand.
 */

function box(el: Element, left: number, width: number) {
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        left,
        right: left + width,
        width,
        top: 0,
        bottom: 40,
        height: 40,
        x: left,
        y: 0,
        toJSON: () => ({}),
    });
}

function sized(row: HTMLElement, scrollWidth: number, clientWidth: number) {
    Object.defineProperty(row, 'scrollWidth', { configurable: true, value: scrollWidth });
    Object.defineProperty(row, 'clientWidth', { configurable: true, value: clientWidth });
    const scrollBy = vi.fn();
    Object.defineProperty(row, 'scrollBy', { configurable: true, value: scrollBy });
    return scrollBy;
}

describe('scrollItemIntoRow', () => {
    afterEach(() => vi.restoreAllMocks());

    it('scrolls just enough to show an item past either edge, clear of the 24px fade', () => {
        const row = document.createElement('div');
        const item = document.createElement('label');
        const scrollBy = sized(row, 900, 350);
        box(row, 0, 350);
        box(item, 300, 160);
        scrollItemIntoRow(row, item);
        expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: 134 }));
        box(item, -50, 160);
        scrollItemIntoRow(row, item);
        expect(scrollBy).toHaveBeenLastCalledWith(expect.objectContaining({ left: -74 }));
        scrollBy.mockClear();
        box(item, 60, 160);
        scrollItemIntoRow(row, item);
        expect(scrollBy).not.toHaveBeenCalled();
    });

    it('a row that fits (wide screens wrap) never scrolls', () => {
        const row = document.createElement('div');
        const item = document.createElement('label');
        const scrollBy = sized(row, 350, 350);
        box(row, 0, 350);
        box(item, 300, 160);
        scrollItemIntoRow(row, item);
        expect(scrollBy).not.toHaveBeenCalled();
    });
});

describe('ChipScroller', () => {
    it('renders its chips in one row element and finds the checked radio’s chip', () => {
        const { container } = render(
            <ChipScroller selected={2}>
                <fieldset>
                    <label>
                        <input type="radio" name="g" /> One
                    </label>
                    <label>
                        <input type="radio" name="g" defaultChecked /> Two
                    </label>
                </fieldset>
                <button type="button">New account</button>
            </ChipScroller>,
        );
        const row = container.querySelector('[data-chip-scroller]') as HTMLElement;
        expect(row).not.toBeNull();
        expect(row.querySelector('input:checked')?.closest('label')).toHaveTextContent('Two');
    });
});
