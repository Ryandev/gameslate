import { describe, expect, it } from 'vitest';
import { render } from './testing/render.js';
import { VitalsStrip } from './widgets/VitalsStrip.js';

describe('VitalsStrip', () => {
    it('shows each vital as a labelled meter filled to its percentage', () => {
        const { container } = render(
            <VitalsStrip
                vitals={[
                    { role: 'health', label: 'Health', pct: 50 },
                    { role: 'magic', label: 'Magic', pct: 25 },
                ]}
            />,
        );
        const meters = [...container.querySelectorAll('[role="meter"]')];
        expect(
            meters.map(m => [m.getAttribute('aria-label'), m.getAttribute('aria-valuenow')]),
        ).toEqual([
            ['Health', '50'],
            ['Magic', '25'],
        ]);
        const fill = container.querySelector<HTMLElement>('.vital-magic .vital-fill');
        expect(fill?.style.width).toBe('25%');
    });

    it('ITEMS-40: a hacked 250% shows its number, with the bar full; -25% shows its number, the bar empty', () => {
        const { container } = render(
            <VitalsStrip
                vitals={[
                    { role: 'health', label: 'Health', pct: 250 },
                    { role: 'magic', label: 'Magic', pct: -25 },
                ]}
            />,
        );
        const texts = [...container.querySelectorAll('.vital-pct')].map(e => e.textContent);
        expect(texts).toEqual(['250%', '-25%']);
        const widths = [...container.querySelectorAll<HTMLElement>('.vital-fill')].map(
            e => e.style.width,
        );
        expect(widths).toEqual(['100%', '0%']);
    });
});
