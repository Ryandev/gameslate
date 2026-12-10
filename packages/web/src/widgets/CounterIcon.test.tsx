import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { CounterIcon, CounterLabelRow } from './CounterIcon.js';

describe('CounterLabelRow', () => {
    it("ITEMS-13: a card that opens a checklist has its arrow in the label's row, in an icon-wide box", () => {
        const row = render(<CounterLabelRow label="Bottles" opens />).container.querySelector(
            '.counter-bottom-row',
        );
        expect([...(row?.children ?? [])].map(e => e.className)).toEqual([
            'counter-lbl',
            'counter-chev-slot',
        ]);
        expect(row?.querySelector('.counter-chev-slot .counter-chev')).not.toBeNull();
    });

    it('ITEMS-13: a card that opens nothing has no arrow', () => {
        const { container } = render(<CounterLabelRow label="Wallet" opens={false} />);
        expect(container.querySelector('.counter-chev')).toBeNull();
        expect(container.querySelector('.counter-lbl')?.textContent).toBe('Wallet');
    });
});

describe('CounterIcon', () => {
    it('draws the icon, muted when asked, and nothing without one', () => {
        const { container } = render(<CounterIcon src="wallet.webp" muted />);
        expect(container.querySelector('img')?.className).toBe('counter-hd-icon is-muted');
        expect(render(<CounterIcon src={null} />).container.querySelector('img')).toBeNull();
    });
});
