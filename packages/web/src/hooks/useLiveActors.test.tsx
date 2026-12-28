import { describe, expect, it } from 'vitest';
import { guardNotNull, type EnemyActor, type PlacedActor, type SpoilerLevel } from '@gameslate/sdk';
import { cellMap, state } from '../testing/fixtures.js';
import { render } from '../testing/render.js';
import { scopeAt, underSpoilers } from '../testing/spoilers.js';
import { useLiveActors } from './useLiveActors.js';

/* MAP-151: an actor the level keeps off the Map covers no static pin of its room. */

const actor = (id: string, over: Partial<PlacedActor> = {}): PlacedActor => ({
    id,
    label: id,
    x: 0,
    y: 0,
    z: 0,
    roomId: 7,
    ...over,
});

function covered(level: SpoilerLevel, enemy: EnemyActor) {
    const map = cellMap([], ['a', 'b']);
    const layer = map.layers[0];
    guardNotNull(layer, 'the fixture map has a layer');
    const gameState = state({
        position: null,
        flags: { a: true, b: false },
        enemies: [enemy],
        npcs: [actor('npc', { cell: enemy.cell })],
    });
    let seen: ReturnType<typeof useLiveActors> | undefined;
    const Probe = () => {
        seen = useLiveActors(gameState, { showEnemies: true, showNpcs: true }, layer, map.layers);
        return null;
    };
    render(underSpoilers(<Probe />, scopeAt(level, { state: gameState })));
    guardNotNull(seen, 'the probe rendered');
    return seen;
}

describe('MAP-151: a hidden live actor covers no static pin', () => {
    it('leaves its room uncovered at "Only what I\'ve found"', () => {
        const r = covered('found', actor('ghoul', { cell: 'b' }));
        expect([...r.enemyCoveredRooms]).toEqual([]);
        expect([...r.npcCoveredRooms]).toEqual([]);
    });

    it('covers it when the actor is drawn: explored cell, or another level', () => {
        expect([...covered('found', actor('g', { cell: 'a' })).enemyCoveredRooms]).toEqual([7]);
        expect([...covered('all', actor('g', { cell: 'b' })).npcCoveredRooms]).toEqual([7]);
    });

    it('MAP-232: an enemy with no position covers no room, is on no floor, and the NPC still does', () => {
        const boss: EnemyActor = { id: 'b', label: 'Dracula', boss: true, roomId: 7 };
        const r = covered('all', boss);
        expect([...r.enemyCoveredRooms]).toEqual([]);
        expect(r.enemies).toEqual([]);
        expect([...r.npcCoveredRooms]).toEqual([7]);
    });
});
