import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PackData, SpoilerLevel } from '@mabelguide/sdk';
import { ReferencePanel } from '../panels/ReferencePanel.js';
import { packData, state } from '../testing/fixtures.js';
import { stubGuide } from '../testing/guide.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* REFMAN-28 to REFMAN-31: the people, controls, on-screen and items pages. Every name and line is made up. */

const pack = (): PackData =>
    packData({
        items: [],
        reference: [
            {
                id: 'cast',
                title: 'Cast',
                entries: [
                    {
                        id: 'hero',
                        title: 'The Keeper',
                        icon: 'keeper',
                        summary: 'Holds the gate.',
                        notes: ['Carries a lamp.'],
                        area: 'The gate',
                    },
                    {
                        id: 'late',
                        title: 'The Pale Duke',
                        icon: 'duke',
                        summary: 'Waits below.',
                        area: 'The cellar',
                        revealWhen: { flag: 'cellar' },
                    },
                    {
                        id: 'maid',
                        title: 'The Maid',
                        summary: 'Sweeps the stairs.',
                        area: 'The stairs',
                        revealWhen: { flag: 'cellar' },
                    },
                ],
            },
            {
                id: 'relics',
                title: 'Relics',
                entries: [
                    {
                        id: 'lamp',
                        title: 'The Lamp',
                        icon: 'lamp',
                        summary: 'Lights dark rooms.',
                        where: 'In the gate house',
                        rows: [{ label: 'Swing it', detail: 'Throws it spinning ahead.' }],
                        area: 'The gate',
                    },
                    {
                        id: 'crown',
                        title: 'The Crown',
                        icon: 'crown',
                        summary: 'Heavy and cold.',
                        area: 'The cellar',
                        revealWhen: { flag: 'cellar' },
                    },
                ],
            },
            {
                id: 'pad',
                title: 'Pad',
                pad: 'ps',
                entries: [
                    {
                        id: 'moves',
                        title: 'Moves',
                        rows: [{ label: 'Jump', detail: 'Jump up', buttons: ['Cross'] }],
                    },
                    {
                        id: 'hearts',
                        title: 'Hearts',
                        summary: 'Spent on the sub-weapon.',
                        notes: ['Small ones give 1.'],
                    },
                    {
                        id: 'poison',
                        title: 'Poison',
                        summary: 'Drains life slowly.',
                        area: 'The marsh',
                        revealWhen: { flag: 'cellar' },
                    },
                ],
            },
        ],
        manual: {
            sections: [
                { id: 'cast', title: 'Characters', kind: 'people', ref: 'cast' },
                { id: 'pad', title: 'Controls', kind: 'controls', ref: 'pad', pad: 'ps' },
                {
                    id: 'screen',
                    title: 'On screen',
                    kind: 'onScreen',
                    picture: 'hud',
                    callouts: [
                        { label: 'Life', text: 'Your life bar.', at: [0.2, 0.1] },
                        { label: 'Magic', text: 'Spent on spells.', at: [0.2, 0.3], icon: 'gem' },
                        { label: 'Hearts', text: 'Ammunition.', at: [0.8, 0.1] },
                        { label: 'Score', text: 'Points so far.' },
                    ],
                },
                { id: 'relics', title: 'Relics', kind: 'items', ref: 'relics' },
            ],
        },
    });

function panel(level: SpoilerLevel, flags: Record<string, boolean> = { cellar: false }) {
    return render(
        underSpoilers(
            <ReferencePanel
                titleStrip={null}
                openPanelOptions={null}
                setOpenPanelOptions={() => undefined}
                pack={pack()}
                packLoading={false}
                gameState={state({ flags })}
                refOpen={{}}
                onToggleSection={() => undefined}
                guide={stubGuide({ iconSrc: id => `/icons/${id}.png` })}
                actorNotes={null}
                actorPictureSrc={() => null}
            />,
            scopeAt(level, { state: state({ flags }) }),
        ),
    );
}

describe('the people page (REFMAN-28)', () => {
    it('REFMAN-28: a card with its portrait, title, summary and notes', () => {
        const r = panel('all');
        const hero = [...r.container.querySelectorAll('.person-card')].find(c =>
            c.textContent?.includes('The Keeper'),
        );
        expect(hero?.querySelector('img')?.getAttribute('src')).toBe('/icons/keeper.png');
        expect(hero?.textContent).toContain('Holds the gate.');
        expect(hero?.textContent).toContain('Carries a lamp.');
    });

    it('REFMAN-28: a held-back person is a silhouette and a "?", with its area and nothing else', () => {
        const r = panel('left');
        const held = r.container.querySelector('.person-card.is-held');
        expect(held).not.toBeNull();
        expect(held?.querySelector('.person-silhouette')).not.toBeNull();
        expect(held?.textContent).toContain('?');
        expect(held?.textContent).toContain('The cellar');
        expect(r.text()).not.toContain('The Pale Duke');
        expect(r.text()).not.toContain('Waits below.');
        expect(r.container.querySelector('.person-card.is-held img')).toBeNull();
    });

    it('REFMAN-28: a held-back person has the Reveal that Story’s held-back parts have', () => {
        const r = panel('left');
        const held = r.container.querySelector('.person-card.is-held');
        const reveal = held?.querySelector('button');
        expect(reveal?.textContent).toBe('Reveal');
        expect(held?.textContent).not.toContain('The Pale Duke');
    });

    it('REFMAN-28: an outline stands only for a picture: none for a person that has none', () => {
        const held = [...panel('left').container.querySelectorAll('.person-card.is-held')];
        expect(held).toHaveLength(2);
        const outlines = held.map(h => h.querySelector('.person-silhouette') !== null);
        /* the Duke has a picture the setting keeps back; the Maid has none to stand for */
        expect(outlines).toEqual([true, false]);
        const full = panel('all', { cellar: true });
        expect(full.container.querySelector('.person-silhouette')).toBeNull();
    });

    it('REFMAN-28: at the most hidden setting the held-back person has no card at all', () => {
        const r = panel('found');
        expect(r.container.querySelectorAll('.person-card')).toHaveLength(1);
        expect(r.text()).not.toContain('The cellar');
    });

    it('REFMAN-28: once its revealWhen holds the person shows in full', () => {
        const r = panel('left', { cellar: true });
        expect(r.container.querySelectorAll('.person-card.is-held')).toHaveLength(0);
        expect(r.text()).toContain('Waits below.');
    });
});

describe('the controls page (REFMAN-29)', () => {
    const open = (level: SpoilerLevel) => {
        const r = panel(level);
        r.click(r.button('Controls'));
        return r;
    };

    it('REFMAN-29: is the pad panel’s drawing, with the moves under it', () => {
        const r = open('all');
        expect(r.container.querySelector('.ref-page .pad-set')).not.toBeNull();
        expect(r.container.querySelector('.ref-page .pad-figure')).not.toBeNull();
    });

    it('REFMAN-29: an entry with no button is a folded card under the pad, opened by a tap', () => {
        const r = open('all');
        const cards = [
            ...r.container.querySelectorAll<HTMLDetailsElement>('.ref-page details.ctl-card'),
        ];
        expect(cards.map(c => c.querySelector('summary')?.textContent)).toEqual([
            'Hearts',
            'Poison',
        ]);
        expect(cards[0]?.open).toBe(false);
        expect(cards[0]?.textContent).toContain('Spent on the sub-weapon.');
        expect(cards[0]?.textContent).toContain('Small ones give 1.');
        expect(r.container.querySelector('.ref-page .pad-set')?.textContent).not.toContain(
            'Hearts',
        );
    });

    it('REFMAN-29: a held-back one with no button is a "?" card with its area and a Reveal', () => {
        const r = open('left');
        const held = r.container.querySelector('.ref-page .ctl-card.is-held');
        expect(held?.textContent).toContain('The marsh');
        expect(held?.querySelector('button')?.textContent).toBe('Reveal');
        expect(r.text()).not.toContain('Poison');
    });

    it('REFMAN-29: at the most hidden setting the held-back one has no card', () => {
        const r = open('found');
        expect(r.container.querySelectorAll('.ref-page .ctl-card')).toHaveLength(1);
    });

    it('REFMAN-38: the button list and the picked set take the paper’s colours, not the game page’s', () => {
        const css = fs.readFileSync(path.resolve(__dirname, 'manual.css'), 'utf8');
        const board = /\.ref-manual \.ref-page \.pad-board\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        for (const v of ['--pad-panel', '--pad-soft', '--pad-lit', '--pad-text'])
            expect(board, v).toMatch(new RegExp(`${v}:`));
        expect(board).not.toMatch(/--page-|--accent/);
        const picked = /pad-switch-btn\[aria-pressed='true'\]\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(picked).toMatch(/background:\s*#/);
        expect(picked).not.toMatch(/--accent/);
        /* the drawing's quiet buttons: the paper's quiet ink, which is 4.5:1 on it */
        const faint = /\.ref-page \.pad-button\.is-faint\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        expect(faint).toMatch(/color:\s*var\(--paper-muted\)/);
    });

    it('REFMAN-36: the Controls page keeps margins small enough for the labelled pad on an iPad', () => {
        const css = fs.readFileSync(path.resolve(__dirname, 'manual.css'), 'utf8');
        const rule = /\.ref-page:has\(\.pad-set\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
        const side = Number(/padding-left:\s*(\d+)px/.exec(rule)?.[1] ?? 99);
        /* the iPad's 820 px leaves a 742 px page, less its 2 px border each side: 696 px is wide */
        expect(742 - 4 - 2 * side).toBeGreaterThanOrEqual(696);
    });

    it('REFMAN-29: the bar offers both kinds', () => {
        const names = [...panel('all').container.querySelectorAll('.ref-bar-entry')].map(
            e => e.textContent,
        );
        expect(names).toEqual(['Characters', 'Controls', 'On screen', 'Relics']);
    });
});

describe('the on-screen page (REFMAN-30)', () => {
    const open = (level: SpoilerLevel) => {
        const r = panel(level);
        r.click(r.button('On screen'));
        return r;
    };

    it.each(['found', 'left', 'all'] as const)(
        'REFMAN-30: at %s the callouts are numbered on the picture and listed in order',
        level => {
            const r = open(level);
            const marks = [...r.container.querySelectorAll('.screen-mark')];
            expect(marks.map(m => m.textContent)).toEqual(['1', '2', '3']);
            const first = marks[0] as HTMLElement;
            expect(first.style.left).toBe('20%');
            expect(first.style.top).toBe('10%');
            const rows = [...r.container.querySelectorAll('.screen-callout')];
            expect(rows.map(c => c.querySelector('.callout-label')?.textContent)).toEqual([
                'Life',
                'Magic',
                'Hearts',
                'Score',
            ]);
            expect(rows[1]?.textContent).toContain('Spent on spells.');
            expect(rows[1]?.querySelector('img')?.getAttribute('src')).toBe('/icons/gem.png');
        },
    );

    it('REFMAN-30: a callout with no place is listed under the picture with no number', () => {
        const r = open('all');
        const rows = [...r.container.querySelectorAll('.screen-callout')];
        expect(rows).toHaveLength(4);
        expect(rows[3]?.classList.contains('is-unplaced')).toBe(true);
        expect(rows.slice(0, 3).some(c => c.classList.contains('is-unplaced'))).toBe(false);
        expect(r.container.querySelectorAll('.screen-mark')).toHaveLength(3);
    });

    it('REFMAN-30: the picture is as tall as its own shape makes it, not a forced 16:9', () => {
        const css = fs.readFileSync(path.resolve(__dirname, 'manual.css'), 'utf8');
        const rule = (sel: string) =>
            new RegExp(`${sel.replace('.', '\\.')}[^{]*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
        expect(rule('.screen-picture')).not.toMatch(/aspect-ratio|object-fit/);
        expect(rule('.screen-picture')).toMatch(/height:\s*auto/);
        expect(rule('.screen-figure')).toMatch(/fit-content/);
    });

    it('REFMAN-30: the pack’s picture is drawn when built, and a plain frame when not', () => {
        const r = open('all');
        expect(r.container.querySelector('.screen-figure img')?.getAttribute('src')).toBe(
            '/icons/hud.png',
        );
        const none = render(
            underSpoilers(
                <ReferencePanel
                    titleStrip={null}
                    openPanelOptions={null}
                    setOpenPanelOptions={() => undefined}
                    pack={pack()}
                    packLoading={false}
                    gameState={state({ flags: {} })}
                    refOpen={{}}
                    onToggleSection={() => undefined}
                    guide={stubGuide({ iconSrc: () => null })}
                    actorNotes={null}
                    actorPictureSrc={() => null}
                />,
                scopeAt('all'),
            ),
        );
        none.click(none.button('On screen'));
        expect(none.container.querySelector('.screen-figure img')).toBeNull();
        expect(none.container.querySelector('.screen-frame')).not.toBeNull();
        expect(none.container.querySelectorAll('.screen-mark')).toHaveLength(3);
    });
});

describe('the items page (REFMAN-31)', () => {
    const open = (level: SpoilerLevel, flags?: Record<string, boolean>) => {
        const r = panel(level, flags);
        r.click(r.button('Relics'));
        return r;
    };

    it('REFMAN-31: a picture each in a grid, with its number and name, not a card', () => {
        const r = open('all', { cellar: true });
        const tiles = [...r.container.querySelectorAll('.ref-page .actor-tile')];
        expect(tiles).toHaveLength(2);
        expect(r.container.querySelector('.relic-card')).toBeNull();
        expect(tiles[0]?.querySelector('.tile-number')?.textContent).toBe('1');
        expect(tiles[0]?.querySelector('img')?.getAttribute('src')).toBe('/icons/lamp.png');
        expect(tiles[0]?.textContent).toContain('The Lamp');
        expect(tiles[1]?.querySelector('.tile-number')?.textContent).toBe('2');
    });

    it('REFMAN-31: a tap opens what it does, where, its rows and Ask AI under the row', () => {
        const r = open('all', { cellar: true });
        r.click(r.button(/The Lamp/));
        const details = r.container.querySelector('.ref-page .actor-details');
        expect(details?.textContent).toContain('Lights dark rooms.');
        expect(details?.textContent).toContain('In the gate house');
        expect(details?.textContent).toContain('Swing it');
        expect(details?.textContent).toContain('Throws it spinning ahead.');
        expect(details?.querySelector('.guide-act')?.textContent).toContain('Ask');
        r.click(r.button(/The Lamp/));
        expect(r.container.querySelector('.ref-page .actor-details')).toBeNull();
    });

    it('REFMAN-31: a held-back relic is a "?" tile with its number, no name or picture', () => {
        const r = open('left');
        const held = r.container.querySelector('.actor-tile-blank.is-unseen');
        expect(held).not.toBeNull();
        expect(held?.closest('.actor-tile')?.querySelector('.tile-number')?.textContent).toBe('2');
        expect(r.text()).not.toContain('The Crown');
        expect(r.text()).not.toContain('Heavy and cold.');
        expect(r.container.querySelector('img[src*="crown"]')).toBeNull();
    });

    it('REFMAN-31: a held-back relic opens its area and a Reveal', () => {
        const r = open('left');
        r.click(
            r.container.querySelector<HTMLElement>('.is-unseen')?.closest('button') ?? undefined,
        );
        const details = r.container.querySelector('.ref-page .actor-details');
        expect(details?.textContent).toContain('The cellar');
        expect(details?.textContent).toContain('Reveal');
        expect(details?.textContent).not.toContain('The Crown');
    });

    it('REFMAN-31: at the most hidden setting the held-back relic has no tile', () => {
        const r = open('found');
        expect(r.container.querySelectorAll('.ref-page .actor-tile')).toHaveLength(1);
        expect(r.text()).not.toContain('The cellar');
    });
});
