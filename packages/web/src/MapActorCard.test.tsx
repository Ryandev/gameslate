import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameState, SpoilerLevel } from '@mabelguide/sdk';
import { MapPanel } from './map/MapPanel.js';
import { mapPanelProps as props } from './testing/mapPanelProps.js';
import { render, spokenText } from './testing/render.js';
import { oneLayerMap, pin, state } from './testing/fixtures.js';
import { scopeAt, underSpoilers } from './testing/spoilers.js';
import { chanceText } from './widgets/ActorFactsCard.js';
import type { ActorNotes } from './notes/actorNotes.js';

/* MAP-20: an enemy's card shows what the player's own game data says of it */

const here = state({ position: null, locationId: 'temple', inventory: [] });
const knight = pin('knight1', { label: 'Axe Knight', kind: 'enemy', world: [40, 0, 40] });
const door = pin('door', { label: 'Door', kind: 'entry', world: [60, 0, 60] });
const notes: ActorNotes = {
    axe_knight: {
        hp: 32,
        stats: [{ label: 'EXP', value: '12' }],
        weakTo: ['Holy', 'Fire'],
        drops: [
            { item: 'Axe Lord Armor', chance: 0.03125 },
            { item: 'Gold Ring', hadWhen: { flag: 'had_ring' } },
        ],
    },
};

function cardAt(
    level: SpoilerLevel,
    over: {
        reveals?: string[];
        tapped?: string;
        built?: string[];
        notes?: ActorNotes;
        state?: GameState;
    } = {},
) {
    const onReveal = vi.fn<(key: string) => void>();
    const r = render(
        underSpoilers(
            <MapPanel
                {...props({
                    gameState: over.state ?? here,
                    mapConfig: oneLayerMap([knight, door]),
                    getSpotHint: lm => (lm ? { title: lm.label, tier1: '', landmark: lm } : null),
                    actorNotes: over.notes ?? notes,
                    gameId: 'g',
                    localActors: new Set(over.built ?? []),
                    mapOptions: { ...props({}).mapOptions, showEnemies: true },
                })}
            />,
            scopeAt(level, {
                state: here,
                reveals: over.reveals,
                catalogue: {
                    items: [{ id: 'armor', label: 'Axe Lord Armor' }],
                    counters: [],
                    flagSets: [],
                    inventoryLayouts: [],
                    missions: [],
                    collectibles: [],
                    reference: [],
                    chips: [],
                    pinRules: [],
                },
            }),
            onReveal,
        ),
    );
    const target = [...r.container.querySelectorAll<HTMLButtonElement>('button.map-landmark')].find(
        b => b.title.includes(over.tapped ?? 'Axe Knight'),
    );
    if (!target) throw new Error('no pin');
    act(() => target.click());
    const facts = r.container.querySelector('.spot-popover .actor-facts');
    return { r, facts, onReveal };
}

describe('MAP-20: an enemy’s card', () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('draws its HP, stats, weaknesses and drops on labelled lines, the rate first', () => {
        const { facts } = cardAt('all');
        const lines = [...(facts?.querySelectorAll('dt') ?? [])].map(dt => [
            dt.textContent,
            dt.nextElementSibling ? spokenText(dt.nextElementSibling) : '',
        ]);
        expect(lines).toEqual([
            ['HP', '32'],
            ['EXP', '12'],
            ['Weak to', 'Holy, Fire'],
            ['Drops', '3.1% · Axe Lord ArmorGold Ring'],
        ]);
    });

    it("QUEST-12: a drop the game records had is ticked on the pin's card", () => {
        const tick = (flags: Record<string, boolean>) =>
            cardAt('all', {
                state: state({ position: null, locationId: 'temple', inventory: [], flags }),
            }).facts?.querySelectorAll('.actor-drop [aria-label="Had"]').length;
        expect(tick({ had_ring: true })).toBe(1);
        const had = cardAt('all', {
            state: state({
                position: null,
                locationId: 'temple',
                inventory: [],
                flags: { had_ring: true },
            }),
        }).facts?.querySelector('.actor-drop [aria-label="Had"]');
        expect(had?.closest('li')?.textContent).toContain('Gold Ring');
        expect(tick({ had_ring: false })).toBe(0);
        expect(tick({})).toBe(0);
    });

    it('draws none on a pin that is no actor', () => {
        expect(cardAt('all', { tapped: 'Door' }).facts).toBeNull();
    });

    it('SPOILERS-13: a drop naming something the level keeps back is its rate, a "?" and a Reveal', () => {
        const { facts, onReveal, r } = cardAt('left');
        expect(facts?.textContent).not.toContain('Axe Lord Armor');
        expect(facts?.textContent).toContain('Gold Ring');
        const reveal = facts?.querySelector<HTMLButtonElement>('.actor-drop .reveal-btn');
        act(() => reveal?.click());
        expect(onReveal).toHaveBeenCalledWith('drop:axe_knight/Axe Lord Armor');
        expect(r.container.querySelector('.actor-drop.is-unseen')?.textContent).toContain('3.1%');
        const revealed = cardAt('left', { reveals: ['drop:axe_knight/Axe Lord Armor'] });
        expect(revealed.facts?.textContent).toContain('Axe Lord Armor');
    });

    it.each([
        [0.25, '25%'],
        [0.03125, '3.1%'],
        [0.001, '0.1%'],
        [1, '100%'],
    ])('writes a chance of %f as %s', (chance, text) => {
        expect(chanceText(chance)).toBe(text);
    });
});

describe("QUEST-11: an enemy's picture on its map card", () => {
    beforeEach(() => {
        vi.stubGlobal(
            'fetch',
            vi.fn(() => Promise.resolve(new Response('', { status: 404 }))),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
    const pictured: ActorNotes = { axe_knight: { ...notes.axe_knight, picture: 'knight-art' } };
    const picture = (r: ReturnType<typeof cardAt>['r']) =>
        r.container.querySelector('.spot-popover .actor-picture')?.getAttribute('src');

    it('draws the picture the note names, once built', () => {
        const { r } = cardAt('all', { notes: pictured, built: ['knight-art'] });
        expect(picture(r)).toBe('/local-assets/g/actors/knight-art.webp');
    });

    it('draws none before it is built, or when the note names none', () => {
        expect(picture(cardAt('all', { notes: pictured }).r)).toBeUndefined();
        expect(picture(cardAt('all', { built: ['knight-art'] }).r)).toBeUndefined();
    });
});
