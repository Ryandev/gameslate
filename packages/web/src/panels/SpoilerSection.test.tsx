import { act } from 'react';
import type { SpoilerLevel } from '@mabelguide/sdk';
import { describe, expect, it } from 'vitest';
import { render } from '../testing/render.js';
import { SpoilerSection, type SpoilerSettings } from './SpoilerSection.js';

/* a tap on a level's row: the label wraps its radio button, so the click reaches it */
const tapRow = (root: HTMLElement, value: string) => {
    const label = root.querySelector(`input[value="${value}"]`)?.closest('label');
    if (!label) throw new Error(`no row for ${value}`);
    act(() => label.click());
};
const rows = (root: HTMLElement) =>
    [...root.querySelectorAll('.choice-row')].map(row => [
        row.querySelector('input')?.value,
        row.querySelector('.choice-row-name')?.textContent,
        row.querySelector('.choice-row-desc')?.textContent,
    ]);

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
    it('SPOILERS-01, SETTINGS-354, SETTINGS-358, SPOILERS-82: a row for each level with its line, the level chosen marked; a tap picks it', () => {
        const { r, heard } = section();
        expect(r.text()).toContain('For Game, on this device.');
        expect(r.container.querySelector('select')).toBeNull();
        expect(r.container.querySelector('legend')?.textContent).toBe('How much to show');
        expect(rows(r.container)).toEqual([
            [
                'found',
                'Only what I’ve found',
                'Only what you’ve found or reached is named. The rest stays out of sight.',
            ],
            ['left', 'Where to go next', 'Shows where to go next. How to do it is one tap away.'],
            ['all', 'Everything', 'Everything the guide knows, ahead or not.'],
        ]);
        expect(r.container.querySelector<HTMLInputElement>('input:checked')?.value).toBe('left');
        tapRow(r.container, 'found');
        expect(heard).toEqual(['found']);
        /* the old switches are gone */
        expect(r.text()).not.toMatch(/Hide (items|quests) not/);
    });

    it('SETTINGS-660, SETTINGS-661: with no game open, the three choices show with the starting level marked, and the page says what they apply to', () => {
        const { r, heard } = section({ gameTitle: null, level: 'found' });
        expect(rows(r.container).map(row => row[0])).toEqual(['found', 'left', 'all']);
        expect(r.container.querySelector<HTMLInputElement>('input:checked')?.value).toBe('found');
        expect(r.text()).toContain('Where a game starts, until you choose for it.');
        expect(r.text()).not.toContain('Open a game');
        tapRow(r.container, 'all');
        expect(heard).toEqual(['all']);
    });

    it('SPOILERS-14: "Hide revealed again" shows only with something revealed, and says how many', () => {
        expect(section().r.button(/Hide revealed again/)).toBeUndefined();
        const { r, heard } = section({ revealed: 3 });
        r.click(r.button('Hide revealed again (3)'));
        expect(heard).toEqual(['hide']);
    });
});
