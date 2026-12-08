import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { StatusStrip } from './StatusStrip.js';

const details = (container: HTMLElement) =>
    [...container.querySelectorAll('.mm-moonfall-clock')].map(el => [
        el.textContent,
        el.className.trim(),
    ]);

describe('StatusStrip', () => {
    /* ui-polish-notes item 6: "K 3/24 · I 1/12" read as noise where there was room to say it */
    it('offers the spelled-out detail where there is room and the shorthand where there is not', () => {
        const { container } = render(
            <StatusStrip
                view={{ label: 'Level 1', detail: 'Kills 3/24', detailShort: 'K 3/24' }}
            />,
        );
        expect(details(container)).toEqual([
            ['Kills 3/24', 'mm-moonfall-clock strip-detail-wide'],
            ['K 3/24', 'mm-moonfall-clock strip-detail-narrow'],
        ]);
    });

    it('shows a detail without a shorthand at every width', () => {
        const { container } = render(<StatusStrip view={{ label: 'Day 1', detail: '6:13 AM' }} />);
        expect(details(container)).toEqual([['6:13 AM', 'mm-moonfall-clock']]);
    });
});
