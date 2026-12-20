import type { GameManifest } from '@gameslate/sdk';
import { describe, expect, it } from 'vitest';
import { packData, state } from '../testing/fixtures.js';
import { scopeAt } from '../testing/spoilers.js';

const catalogue = packData({
    items: [
        { id: 'bow', label: 'Fairy Bow' },
        { id: 'sword', label: 'Kokiri Sword' },
    ],
    missions: [
        {
            id: 'boss',
            title: 'Beat Phantom Ganon',
            group: 'main',
            done: { flag: 'ganon' },
            revealWhen: { flag: 'met_ganon' },
        },
    ],
}).catalogue;
const s = state({ inventory: ['sword'], flags: { ganon: false, met_ganon: false } });
const manifest: GameManifest = {
    schemaVersion: 1,
    gameId: 'game',
    requiresStateSchema: 2,
    title: 'Game',
    capabilities: ['location'],
    locations: { temple: { name: 'Forest Temple' }, cellar: { name: 'Shadow Cellar' } },
    items: {},
};

describe('SPOILERS-07: the names a level keeps back', () => {
    const at = (level: 'found' | 'left' | 'all', reveals: string[] = [], visited: string[] = []) =>
        scopeAt(level, { catalogue, state: s, manifest, reveals, visited });

    it.each(['found', 'left'] as const)(
        'at %s, an item not found, a quest kept back and an area not visited',
        level => {
            const scope = at(level);
            expect(scope.namesUnseen('Use the Fairy Bow here')).toBe(true);
            expect(scope.namesUnseen('Phantom Ganon waits')).toBe(false);
            expect(scope.namesUnseen('Beat Phantom Ganon first')).toBe(true);
            expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(true);
            /* found, or where the player is, is said */
            expect(scope.namesUnseen('Swing the Kokiri Sword')).toBe(false);
            expect(scope.namesUnseen('Inside the Forest Temple')).toBe(false);
        },
    );

    it('SPOILERS-30: the place an attract demo plays on the title is no area visited', () => {
        const demo = { ...s, phase: 'title' as const };
        const scope = scopeAt('left', {
            catalogue,
            state: demo,
            manifest,
            reveals: [],
            visited: [],
        });
        expect(scope.namesUnseen('Inside the Forest Temple')).toBe(true);
    });

    it('at level 3, nothing', () => {
        expect(at('all').namesUnseen('Use the Fairy Bow in the Shadow Cellar')).toBe(false);
    });

    it('a revealed thing and a visited area are said', () => {
        const scope = at('left', ['item:bow', 'mission:boss'], ['cellar']);
        expect(scope.namesUnseen('Use the Fairy Bow')).toBe(false);
        expect(scope.namesUnseen('Beat Phantom Ganon first')).toBe(false);
        expect(scope.namesUnseen('Down to the Shadow Cellar')).toBe(false);
    });

    it("a thing that names one is kept back with it, unless it's found", () => {
        const scope = at('left');
        expect(scope.view('chip:x', { found: 'none', kind: 'title' }, ['Fairy Bow tips'])).toBe(
            'masked',
        );
        expect(scope.view('chip:x', { found: 'met', kind: 'title' }, ['Fairy Bow tips'])).toBe(
            'shown',
        );
        expect(
            at('found').view('chip:x', { found: 'none', kind: 'title' }, ['Fairy Bow tips']),
        ).toBe('withheld');
    });
});
