import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { StatusStrip } from './StatusStrip.js';

const shown = (container: HTMLElement, selector: string) =>
    [...container.querySelectorAll(selector)].map(el => el.textContent);

describe('StatusStrip', () => {
    /* ui-polish-notes item 6: "K 3/24 · I 1/12" read as noise where there was room to say it */
    it('offers the spelled-out detail where there is room and the shorthand where there is not', () => {
        const { container } = render(
            <StatusStrip
                view={{ label: 'Level 1', detail: 'Kills 3/24', detailShort: 'K 3/24' }}
            />,
        );
        expect(shown(container, '.strip-detail-wide')).toEqual(['Kills 3/24']);
        expect(shown(container, '.strip-detail-narrow')).toEqual(['K 3/24']);
    });

    it('shows a detail without a shorthand at every width', () => {
        const { container } = render(<StatusStrip view={{ label: 'Day 1', detail: '6:13 AM' }} />);
        expect(container.textContent).toContain('6:13 AM');
        expect(shown(container, '.strip-detail-wide, .strip-detail-narrow')).toEqual([]);
    });
});
