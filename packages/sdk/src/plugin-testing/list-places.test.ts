import { describe, expect, it } from 'vitest';
import { listPlaceProblems, listPlacesOf, parseListPlaces } from './list-places.js';

const people = (...ids: string[]) => ({ hollow: { people: ids } });

describe('TEMPLATE-60: comparing the recorded places with the lists now', () => {
    it.each([
        ['the same lists', people('a', 'b', 'c'), people('a', 'b', 'c'), []],
        ['one added at the end', people('a', 'b'), people('a', 'b', 'c'), []],
        ['several added at the end', people('a'), people('a', 'b', 'c'), []],
        ['nothing recorded yet', {}, people('a', 'b'), []],
        ['a pack recorded with no list', { hollow: {} }, people('a'), []],
        [
            'a new list beside an old one',
            people('a'),
            { hollow: { people: ['a'], places: ['x'] } },
            [],
        ],
        [
            'one put in front',
            people('a', 'b'),
            people('c', 'a', 'b'),
            [
                'hollow/people: "a" was place 0, is now place 1',
                'hollow/people: "b" was place 1, is now place 2',
            ],
        ],
        [
            'two swapped',
            people('a', 'b'),
            people('b', 'a'),
            [
                'hollow/people: "a" was place 0, is now place 1',
                'hollow/people: "b" was place 1, is now place 0',
            ],
        ],
        [
            'one taken out of the middle',
            people('a', 'b', 'c'),
            people('a', 'c'),
            [
                'hollow/people: "b" was place 1, is gone',
                'hollow/people: "c" was place 2, is now place 1',
            ],
        ],
        [
            'a list that is gone',
            { hollow: { people: ['a'], places: ['x'] } },
            people('a'),
            ['hollow/places: the list is gone (it had 1 facts)'],
        ],
        [
            'a pack that is gone',
            { hollow: { people: ['a'] }, other: { foes: ['f'] } },
            people('a'),
            ['other/foes: the list is gone (it had 1 facts)'],
        ],
        [
            'a fact listed twice',
            people('a'),
            people('a', 'b', 'b'),
            ['hollow/people: "b" is listed twice (places 1 and 2)'],
        ],
    ])('%s', (_, recorded, current, expected) => {
        expect(listPlaceProblems(recorded, current)).toEqual(expected);
    });
});

describe('TEMPLATE-61: the lists the packs declare', () => {
    it('reads each pack, and names the packs with no list', () => {
        expect(
            listPlacesOf([
                { id: 'hollow', orderedLists: { people: ['a', 'b'] } },
                { id: 'plain' },
                { id: 'empty', orderedLists: {} },
            ]),
        ).toEqual({ places: { hollow: { people: ['a', 'b'] } }, without: ['plain', 'empty'] });
    });

    it('refuses a record that is not pack → list → ids', () => {
        expect(parseListPlaces({ hollow: { people: ['a'] } })).toEqual({
            hollow: { people: ['a'] },
        });
        expect(() => parseListPlaces({ hollow: { people: 'a' } })).toThrow();
        expect(() => parseListPlaces([])).toThrow();
    });
});
