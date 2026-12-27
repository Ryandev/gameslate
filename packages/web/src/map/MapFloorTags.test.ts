import { describe, expect, it } from 'vitest';
import { floorChangeLabel } from './MapFloorTags.js';
import type { FloorChange } from '../nav/navMap.js';

const change = (direction: FloorChange['direction'], needs: string | null): FloorChange => ({
    from: 'f1',
    at: [0, 0, 0],
    to: 'f2',
    arrive: [0, 0, 0],
    direction,
    needs,
});

describe('floorChangeLabel', () => {
    it.each([
        ['up', null, 'Up to Floor 2'],
        ['up', 'a small key', 'Up to Floor 2'],
        ['down', null, 'Down to Floor 2'],
        ['down', 'a small key', 'Down to Floor 2'],
        ['drop', null, 'Down to Floor 2'],
        ['level', null, 'To Floor 2'],
        ['level', 'the boss key', 'To Floor 2'],
    ] as const)('MAP-469: %s, needing %s, reads only "%s"', (direction, needs, label) => {
        expect(floorChangeLabel(change(direction, needs), 'Floor 2')).toBe(label);
    });
});
