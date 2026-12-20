import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { StalePageBanner } from './StalePageBanner.js';

describe('StalePageBanner', () => {
    it("SHELL-20: asks for a reload when the page doesn't understand the PC", () => {
        const r = render(<StalePageBanner stale />);
        expect(r.container.querySelector('[role="alert"]')?.textContent).toBe(
            'This page doesn’t understand the PC’s GameSlate (updated?). Reload the page.',
        );
    });

    it('shows nothing otherwise', () => {
        expect(render(<StalePageBanner stale={false} />).text()).toBe('');
    });
});
