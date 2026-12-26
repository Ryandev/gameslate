import { describe, expect, it } from 'vitest';
import { backFrom, openList } from './checklistOpen.js';

describe('openList (ITEMS-86, ITEMS-88)', () => {
    it.each([
        ['a new list goes on top', ['hearts'], 'pieces', ['hearts', 'pieces']],
        [
            'the list in view again changes nothing',
            ['hearts', 'pieces'],
            'pieces',
            ['hearts', 'pieces'],
        ],
        ['A opens B opens A goes back to A', ['a', 'b'], 'a', ['a']],
        [
            'a list deeper down is gone back to, the ones above it dropped',
            ['a', 'b', 'c'],
            'b',
            ['a', 'b'],
        ],
    ] as const)('%s', (_, stack, id, expected) => {
        expect(openList(stack, id)).toEqual(expected);
    });
});

describe('backFrom (ITEMS-87)', () => {
    it('goes back to the list it came from', () => {
        expect(backFrom(['hearts', 'pieces'])).toEqual(['hearts']);
    });

    it('leaves the first list where it is', () => {
        expect(backFrom(['hearts'])).toEqual(['hearts']);
    });
});
