import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { CounterIcon } from './CounterIcon.js';

describe('CounterIcon', () => {
    it("ITEMS-13: a card that opens a checklist has its arrow beside the icon, in the icon's row", () => {
        const { container } = render(<CounterIcon src="bottle.webp" opens />);
        const group = container.querySelector('.counter-icon-group');
        expect([...(group?.children ?? [])].map(e => e.className.trim())).toEqual([
            'counter-hd-icon',
            'counter-chev',
        ]);
    });

    it('ITEMS-13: the arrow shows without an icon, and a card that opens nothing has none', () => {
        expect(
            render(<CounterIcon src={null} opens />).container.querySelector('.counter-chev'),
        ).not.toBeNull();
        const plain = render(<CounterIcon src="wallet.webp" opens={false} />).container;
        expect(plain.querySelector('.counter-chev')).toBeNull();
        expect(plain.querySelector('img')?.getAttribute('src')).toBe('wallet.webp');
    });
});
