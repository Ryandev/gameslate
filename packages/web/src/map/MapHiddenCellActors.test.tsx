import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnemyActor, PlacedActor, SpoilerLevel } from '@gameslate/sdk';
import { MapPanel } from './MapPanel.js';
import { mapPanelProps as props } from '../testing/mapPanelProps.js';
import { render } from '../testing/render.js';
import { MapStatusBars } from './MapStatusBars.js';
import { cellMap, packData, state } from '../testing/fixtures.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';

/* MAP-151: a live enemy or NPC the pack put in a cell the level leaves out is left out with it. */

const at = { x: 0, y: 0, z: 0 };
const actor = (id: string, over: Partial<PlacedActor> = {}): PlacedActor => ({
    id,
    label: id,
    ...at,
    ...over,
});

function drawnActors(level: SpoilerLevel, enemies: EnemyActor[], npcs: PlacedActor[] = []) {
    const gameState = state({ position: null, flags: { a: true, b: false }, enemies, npcs });
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState,
                    mapConfig: cellMap([], ['a', 'b']),
                    mapOptions: {
                        ...props().mapOptions,
                        showEnemies: true,
                        showNpcs: true,
                        groupPinsBelowZoom: 0,
                    },
                })}
            />,
            scopeAt(level, { state: gameState }),
        ),
    );
    return [...r.container.querySelectorAll('button[title]')].map(
        b => b.getAttribute('title') ?? '',
    );
}

describe('MAP-151: the Map draws a live actor by its cell', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    const enemies = [
        actor('ghoul in a', { cell: 'a' }),
        actor('ghoul in b', { cell: 'b' }),
        actor('ghoul loose'),
        actor('ghoul cellar', { cell: 'cellar' }),
        actor('ghoul hurt in b', { cell: 'b', health: { left: 3, full: 9 } }),
    ];
    const npcs = [actor('baker in b', { cell: 'b' }), actor('baker in a', { cell: 'a' })];
    const has = (titles: string[], name: string) => titles.some(t => t.startsWith(name));

    it('at "Only what I\'ve found" leaves out enemies and people of a cell not explored', () => {
        const titles = drawnActors('found', enemies, npcs);
        expect(has(titles, 'ghoul in a')).toBe(true);
        expect(has(titles, 'ghoul loose')).toBe(true);
        expect(has(titles, 'ghoul cellar')).toBe(true);
        expect(has(titles, 'baker in a')).toBe(true);
        expect(has(titles, 'ghoul in b')).toBe(false);
        expect(has(titles, 'baker in b')).toBe(false);
    });

    it('still draws an enemy the player has hurt', () => {
        expect(has(drawnActors('found', enemies, npcs), 'ghoul hurt in b')).toBe(true);
    });

    it.each<SpoilerLevel>(['left', 'all'])('at level %s draws every actor', level => {
        const titles = drawnActors(level, enemies, npcs);
        expect(has(titles, 'ghoul in b')).toBe(true);
        expect(has(titles, 'baker in b')).toBe(true);
    });
});

describe('MAP-153: the boss bar follows MAP-151', () => {
    const bossIn = (cell: string, health = { left: 900, full: 900 }) =>
        actor('boss', { label: 'Dracula', boss: true, cell, health });
    const bars = (level: SpoilerLevel, enemies: EnemyActor[]) => {
        const gameState = {
            ...state({ flags: { a: true, b: false }, enemies }),
            counters: { next: 5, step: 9, lv: 2 },
        };
        const r = render(
            underSpoilers(
                <MapStatusBars
                    p={{
                        catalogue: packData({
                            levelProgress: { toNext: 'next', step: 'step', level: 'lv' },
                        }).catalogue,
                        gameState,
                        actorNotes: null,
                        mapConfig: cellMap([], ['a', 'b']),
                    }}
                />,
                scopeAt(level, { state: gameState }),
            ),
        );
        return r.container;
    };

    it('gives a full-health boss in a cell not explored no bar, and the level bar stays', () => {
        const c = bars('found', [bossIn('b')]);
        expect(c.querySelector('.boss-bar')).toBeNull();
        expect(c.querySelector('.level-bar')).not.toBeNull();
    });

    it('gives one a bar when explored, hurt, or at the other two levels', () => {
        expect(bars('found', [bossIn('a')]).querySelector('.boss-bar')).not.toBeNull();
        expect(
            bars('found', [bossIn('b', { left: 5, full: 900 })]).querySelector('.boss-bar'),
        ).not.toBeNull();
        for (const level of ['left', 'all'] as const)
            expect(bars(level, [bossIn('b')]).querySelector('.boss-bar')).not.toBeNull();
    });

    /* MAP-231: a boss that has no position follows its cell like any boss */
    const floating = (cell: string, health = { left: 900, full: 900 }): EnemyActor => ({
        id: 'boss',
        label: 'Dracula',
        boss: true,
        cell,
        health,
    });

    it('MAP-231: a boss with no position in a hidden cell has no bar, and is not named', () => {
        const c = bars('found', [floating('b')]);
        expect(c.querySelector('.boss-bar')).toBeNull();
        expect(c.textContent).not.toContain('Dracula');
    });

    it('MAP-231: a boss with no position gets its named bar when explored or hurt', () => {
        expect(bars('found', [floating('a')]).querySelector('.boss-bar-name')?.textContent).toBe(
            'Dracula',
        );
        expect(
            bars('found', [floating('b', { left: 5, full: 900 })]).querySelector('.boss-bar'),
        ).not.toBeNull();
    });
});

describe('MAP-232: an enemy with no position has no marker', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('draws the placed enemy and not the boss that has none', () => {
        const titles = drawnActors('all', [
            actor('ghoul'),
            { id: 'boss', label: 'Dracula', boss: true, health: { left: 5, full: 9 } },
        ]);
        expect(titles.some(t => t.includes('ghoul'))).toBe(true);
        expect(titles.some(t => t.includes('Dracula'))).toBe(false);
    });
});
