import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '../testing/render.js';
import { ManualBar } from './ManualBar.js';

const SECTIONS = [
    { id: 'story', title: 'Story', kind: 'story' as const, ref: 'lore' },
    { id: 'relics', title: 'Relics', kind: 'items' as const, ref: 'relics' },
];

describe('REFMAN-42: the bar’s fade', () => {
    afterEach(() => {
        Reflect.deleteProperty(document, 'fonts');
        vi.restoreAllMocks();
    });

    it('is drawn once the titles’ font arrives and makes the bar too wide', () => {
        const fonts = new EventTarget();
        Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
        const width = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(300);
        vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(300);
        /* the current title as wide as the bar: jsdom, unlike a browser, scrolls to a negative place */
        vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
        const { container } = render(
            <ManualBar sections={SECTIONS} current="story" onPick={() => {}} />,
        );
        const strip = container.querySelector('.ref-bar-strip');
        expect(strip?.className).not.toContain('has-after');

        width.mockReturnValue(420);
        act(() => {
            fonts.dispatchEvent(new Event('loadingdone'));
        });
        expect(strip?.className).toContain('has-after');
    });
});
