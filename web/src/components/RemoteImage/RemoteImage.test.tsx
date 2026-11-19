import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { RemoteImage } from './RemoteImage';

/* T-M10: the UploadThing image rule (docs/frontend/pages.md) is built into the component. */

const SRC = 'https://zmvtaeh9bl.ufs.sh/f/key';

describe('T-M10 RemoteImage', () => {
    it('renders a CORS image with its size, lazily by default', () => {
        render(<RemoteImage src={SRC} alt="Acheron" width={96} height={96} />);
        const img = screen.getByRole('img', { name: 'Acheron' });
        expect(img).toHaveAttribute('src', SRC);
        expect(img).toHaveAttribute('crossorigin', 'anonymous');
        expect(img).toHaveAttribute('width', '96');
        expect(img).toHaveAttribute('height', '96');
        expect(img).toHaveAttribute('loading', 'lazy');
    });

    it('crossorigin and loading are set before src (attribute order as React set them)', () => {
        render(<RemoteImage src={SRC} alt="Acheron" width={96} height={96} />);
        const names = screen.getByRole('img', { name: 'Acheron' }).getAttributeNames();
        expect(names.indexOf('crossorigin')).toBeGreaterThanOrEqual(0);
        expect(names.indexOf('crossorigin')).toBeLessThan(names.indexOf('src'));
        expect(names.indexOf('loading')).toBeGreaterThanOrEqual(0);
        expect(names.indexOf('loading')).toBeLessThan(names.indexOf('src'));
        expect(names.at(-1)).toBe('src');
    });

    it('a failed load (error event) becomes a neutral box of the same size and class', () => {
        const { container, rerender } = render(
            <RemoteImage src={SRC} alt="" width={34} height={34} className="portrait" />,
        );
        fireEvent.error(container.querySelector('img') as HTMLImageElement);
        expect(container.querySelector('img')).toBeNull();
        const box = container.querySelector('[data-image-failed]') as HTMLElement;
        expect(box.tagName).toBe('SPAN');
        expect(box).toHaveClass('portrait');
        expect(box).toHaveAttribute('aria-hidden', 'true');
        // The size reaches the box as custom properties read by a zero-specificity rule, so the
        // caller's class (28px at a breakpoint) still wins over it (S14.2b, C1): no fixed size is
        // written inline.
        expect(box.style.getPropertyValue('--remote-w')).toBe('34px');
        expect(box.style.getPropertyValue('--remote-h')).toBe('34px');
        expect(box.style.inlineSize).toBe('');
        expect(box.style.blockSize).toBe('');
        // A new address tries again.
        rerender(
            <RemoteImage src={`${SRC}2`} alt="" width={34} height={34} className="portrait" />,
        );
        expect(container.querySelector('img')).toHaveAttribute('src', `${SRC}2`);
    });

    it('T-S14.5a-fix: a failed image with a fallback shows the fallback instead of the box', () => {
        const { container } = render(
            <RemoteImage
                src={SRC}
                alt=""
                width={60}
                height={60}
                fallback={<span data-testid="initial">K</span>}
            />,
        );
        fireEvent.error(container.querySelector('img') as HTMLImageElement);
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('[data-image-failed]')).toBeNull();
        expect(screen.getByTestId('initial')).toHaveTextContent('K');
    });

    it("a failed image with alt text keeps it as the box's name", () => {
        render(<RemoteImage src={SRC} alt="Acheron" width={96} height={96} />);
        fireEvent.error(screen.getByRole('img', { name: 'Acheron' }));
        const box = screen.getByRole('img', { name: 'Acheron' });
        expect(box.tagName).toBe('SPAN');
    });

    it('an image above the fold loads at once (no loading attribute)', () => {
        render(<RemoteImage src={SRC} alt="Acheron" width={96} height={96} aboveFold />);
        const img = screen.getByRole('img', { name: 'Acheron' });
        expect(img).not.toHaveAttribute('loading');
        expect(img).toHaveAttribute('crossorigin', 'anonymous');
    });
});
