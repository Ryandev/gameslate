import { describe, expect, it } from 'vitest';
import { roomProblems } from '../tools/ui-check-map-room.mjs';

/* The demo's check of where the Map opens (MAP-583), on made-up boxes. */
const box = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
});
const stage = box(0, 0, 1000, 800);
const note = { ...box(800, 14, 900, 48), atTop: true, name: 'Note' };
const follow = { ...box(900, 752, 986, 786), atTop: false, name: 'Follow' };
const controls = [note, follow];

describe('the check that the Map opens clear of the buttons', () => {
    it('MAP-583: a map between the bars passes', () => {
        expect(roomProblems({ stage, map: box(12, 60, 988, 740), controls })).toEqual([]);
    });
    it('MAP-583: a map that fills the stage is under each button', () => {
        expect(roomProblems({ stage, map: stage, controls })).toEqual([
            'the map opens under "Note"',
            'the map opens under "Follow"',
        ]);
    });
    it('MAP-583: a bar deeper than a quarter of the stage may lie over the map past that', () => {
        const deep = { ...box(14, 14, 200, 300), atTop: true, name: 'floors' };
        const at = (top: number) =>
            roomProblems({ stage, map: box(12, top, 988, 740), controls: [deep] });
        expect(at(212)).toEqual([]);
        expect(at(190)).toEqual(['the map opens under "floors"']);
    });
    it('MAP-583: a map past the edge fails, and so does a page with no buttons to measure', () => {
        const map = box(-5, 60, 988, 740);
        expect(roomProblems({ stage, map, controls })).toEqual([
            'the map opens past the left edge',
        ]);
        expect(roomProblems({ stage, map: box(12, 60, 988, 740), controls: [] })).toHaveLength(1);
    });
});
