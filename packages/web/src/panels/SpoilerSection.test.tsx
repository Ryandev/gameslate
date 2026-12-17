import { act } from 'react';
import type { SpoilerLevel } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { SpoilerSection, type SpoilerSettings } from './SpoilerSection.js';

const choose = (select: HTMLSelectElement | null, value: string) => {
    if (!select) throw new Error('no dropdown');
    act(() => {
        select.value = value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
};
const options = (root: HTMLElement) =>
    [...root.querySelectorAll('option')].map(o => [o.value, o.textContent]);

function section(over: Partial<SpoilerSettings> = {}) {
    const heard: Array<SpoilerLevel | 'hide'> = [];
    const r = render(
        <SpoilerSection
            gameTitle="Game"
            level="left"
            revealed={0}
            onLevel={l => heard.push(l)}
            onHideRevealed={() => heard.push('hide')}
            {...over}
        />,
    );
    return { r, heard };
}

describe('Settings → Spoilers', () => {
    it('SPOILERS-01: one dropdown for the game, its three levels in order, the level chosen', () => {
        const { r, heard } = section();
        expect(r.text()).toContain('For Game, on this device.');
        expect(options(r.container)).toEqual([
            ['found', 'Only what I’ve found'],
            ['left', 'What’s left, not what it is'],
            ['all', 'Everything'],
        ]);
        const select = r.container.querySelector('select');
        expect(select?.value).toBe('left');
        expect(r.container.querySelector('.spoiler-level-help')?.textContent).toBe(
            'What’s left shows as “?” and counts, never what it is. Tap Reveal under one to see it.',
        );
        choose(select, 'found');
        expect(heard).toEqual(['found']);
        r.rerender(
            <SpoilerSection
                gameTitle="Game"
                level="found"
                revealed={0}
                onLevel={() => undefined}
                onHideRevealed={() => undefined}
            />,
        );
        /* the chosen level's line under the dropdown (SPOILERS-03 keeps it in Settings) */
        expect(r.container.querySelector('.spoiler-level-help')?.textContent).toBe(
            'Only what you’ve found or reached is named. The rest stays out of sight.',
        );
        /* the old switches are gone */
        expect(r.text()).not.toMatch(/Hide (items|quests) not/);
    });

    it('SPOILERS-01: with no game open, says so and offers no dropdown', () => {
        const { r } = section({ gameTitle: null });
        expect(r.container.querySelector('select')).toBeNull();
        expect(r.text()).toContain('Open a game');
    });

    it('SPOILERS-14: "Hide revealed again" shows only with something revealed, and says how many', () => {
        expect(section().r.button(/Hide revealed again/)).toBeUndefined();
        const { r, heard } = section({ revealed: 3 });
        r.click(r.button('Hide revealed again (3)'));
        expect(heard).toEqual(['hide']);
    });
});
