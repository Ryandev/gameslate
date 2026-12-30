import { describe, expect, it } from 'vitest';
import {
    guardNotNull,
    type EnemyActor,
    type PlacedActor,
    type SpoilerLevel,
} from '@mabelguide/sdk';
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

describe('MAP-577: an actor high in a tall room is on the floor that lists the room', () => {
    /** Which of a two-floor place's floors draw the actor, and whether its room is covered. */
    function floorsDrawing(rooms: [number[], number[]], y: number) {
        const map = cellMap([], []);
        const base = map.layers[0];
        guardNotNull(base, 'the fixture map has a layer');
        const floor = (id: string, listed: number[], yRange: [number, number]) => ({
            ...base,
            id,
            rooms: listed,
            yRange,
        });
        const layers = [
            floor('1F', rooms[0], [-300, 400]),
            floor('B2-1F', rooms[1], [-1035, -315]),
        ];
        const wart = actor('wart', { roomId: 8, y, boss: true });
        const gameState = state({ position: null, enemies: [wart], npcs: [wart] });
        const seen: Record<string, ReturnType<typeof useLiveActors>> = {};
        const Probe = ({ at }: { at: number }) => {
            const layer = layers[at];
            guardNotNull(layer, 'one of the two floors');
            seen[layer.id] = useLiveActors(
                gameState,
                { showEnemies: true, showNpcs: true },
                layer,
                layers,
            );
            return null;
        };
        const both = (
            <>
                <Probe at={0} />
                <Probe at={1} />
            </>
        );
        render(underSpoilers(both, scopeAt('all', { state: gameState })));
        const on = (kind: 'enemies' | 'npcs') =>
            Object.keys(seen).filter(id => seen[id]?.[kind].length === 1);
        return {
            enemies: on('enemies'),
            npcs: on('npcs'),
        };
    }

    it('Wart on his ceiling is drawn on his own floor', () => {
        expect(floorsDrawing([[1], [8]], 20)).toEqual({
            enemies: ['B2-1F'],
            npcs: ['B2-1F'],
        });
    });

    it('in a room both floors list, it is on the one that holds its height, else the nearest', () => {
        expect(floorsDrawing([[1, 8], [8]], 20).enemies).toEqual(['1F']);
        expect(floorsDrawing([[1, 8], [8]], 2000).enemies).toEqual(['1F']);
        expect(floorsDrawing([[1, 8], [8]], -3000).enemies).toEqual(['B2-1F']);
    });
});
