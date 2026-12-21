import { describe, expect, it } from 'vitest';
import { currentLocationFirst } from './asset-order.js';

const part = (id: string, locations?: string[]) => ({ id, locations });
const ids = (parts: Array<{ id: string }>) => parts.map(p => p.id);

describe('currentLocationFirst', () => {
    const listed = [part('a', ['x']), part('b', ['y', 'z']), part('c'), part('d', ['y'])];

    it("MAP-51: the parts that build the player's place come first, the rest in listed order", () => {
        expect(ids(currentLocationFirst(listed, 'y'))).toEqual(['b', 'd', 'a', 'c']);
        expect(ids(currentLocationFirst(listed, 'x'))).toEqual(['a', 'b', 'c', 'd']);
    });

    it('MAP-51: with no place, an unknown place or parts that name none, the listed order stands', () => {
        const names = ['a', 'b', 'c', 'd'];
        expect(ids(currentLocationFirst(listed, null))).toEqual(names);
        expect(ids(currentLocationFirst(listed, ''))).toEqual(names);
        expect(ids(currentLocationFirst(listed, 'nowhere'))).toEqual(names);
        expect(ids(currentLocationFirst([part('p'), part('q')], 'y'))).toEqual(['p', 'q']);
    });
});
