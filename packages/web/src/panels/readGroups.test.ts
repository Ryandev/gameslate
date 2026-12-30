import { describe, expect, it } from 'vitest';
import { readPlaces, type ReadPlace } from '@mabelguide/sdk';
import { questionPlugin } from '../testing/buildQuestion.js';
import {
    filesInWords,
    fullPath,
    laterRead,
    placesOf,
    readGroups,
    type ReadGroup,
} from './readGroups.js';

/* What a plugin reads, by one rule (FILES-34 to 38). */

const place = (folder: string, files: string[], over: Partial<ReadPlace> = {}): ReadPlace => ({
    folder,
    sub: null,
    files,
    ...over,
});
/* a group as its heading and its folders */
const said = (g: ReadGroup) => [
    g.kind === 'files' ? g.words : `same as ${g.as}`,
    ...g.rows.map(r => (r.each ? `each in ${r.path}` : r.path)),
];

describe('FILES-34: the kinds of file, each of them said', () => {
    it.each([
        [['*.iso'], '.iso files'],
        [['*.bin', '*.cue', '*.iso', '*.img'], '.bin, .cue, .iso and .img files'],
        [['*.nvmbnd.dcx'], '.nvmbnd.dcx files'],
        [['*.wad', 'Common.kpf'], '.wad files and Common.kpf'],
        [['doom.wad'], 'doom.wad'],
        [['a.bin', 'track*.bin', '*.cue'], '.cue files, a.bin and files named like track*.bin'],
        [['*.bin', '*'], 'every file and .bin files'],
    ])('%j reads "%s"', (names, words) => {
        expect(filesInWords(names)).toBe(words);
    });

    it('never counts or drops: forty names are forty names', () => {
        const names = Array.from({ length: 40 }, (_, i) => `c${i}.chrbnd`);
        const words = filesInWords(names);
        for (const n of names) expect(words).toContain(n);
        expect(words).not.toMatch(/more/);
    });

    it('puts the kinds read from exactly the same folders under one heading, and the others under their own', () => {
        const groups = readGroups([
            place('~/a', ['*.x', '*.y']),
            place('~/b', ['*.x', '*.y', '*.z']),
        ]);
        expect(groups.map(said)).toEqual([
            ['.x and .y files', '~/a', '~/b'],
            ['.z files', '~/b'],
        ]);
    });

    it('puts a heading of every file first, though none of its folders is here', () => {
        const groups = readGroups([
            place('~/a', ['*.x'], { here: true }),
            place('~/wide', ['*'], { here: false }),
        ]);
        expect(groups.map(g => said(g)[0])).toEqual(['every file', '.x files']);
    });

    it('says every folder and file of the places it is given', () => {
        const places = Array.from({ length: 30 }, (_, i) => place(`~/f${i}`, [`*.k${i % 7}`]));
        const groups = readGroups(places);
        for (const p of places)
            expect(
                groups.some(
                    g =>
                        g.kind === 'files' &&
                        g.words.includes(`.k${p.folder.slice(3)}`.slice(0, 2)) &&
                        g.rows.some(r => r.path === p.folder),
                ),
            ).toBe(true);
    });
});

describe('FILES-34: what takes files of any type comes first', () => {
    it('among the groups: every file, then a name ending in a star, then the found folders', () => {
        const groups = readGroups([
            place('~/found', ['*.iso'], { here: true }),
            place('~/a', ['*.*'], { here: false }),
            place('~/b', ['level*'], { here: false }),
            place('~/c', ['*'], { here: false }),
        ]);
        expect(groups.map(g => said(g)[0])).toEqual([
            'every file',
            'files named like *.*',
            'files named like level*',
            '.iso files',
        ]);
    });

    it('inside a group too', () => {
        expect(filesInWords(['*.iso', 'a.bin', 'x*y', 'level*', '*.*', '*'])).toBe(
            'every file, files named like level*, files named like *.*, .iso files, a.bin and files named like x*y',
        );
    });
});

describe('FILES-41: what a yes reads later', () => {
    it.each([
        ['one missing', [{ here: false }], true],
        ['one missing and switched off', [{ here: false, blocked: 'folder' }], false],
        ['one missing, its game blocked', [{ here: false, blocked: 'game' }], false],
        ['one missing from a refused folder', [{ here: false, unused: 'other' }], false],
        ['one of each', [{ here: false, blocked: 'folder' }, { here: false }], true],
        ['none missing', [{ here: true }], false],
        ['the PC did not look', [{}], false],
    ] satisfies [string, Partial<ReadPlace>[], boolean][])('%s', (_, over, later) => {
        expect(laterRead(over.map((o, i) => place(`~/f${i}`, ['x'], o)))).toBe(later);
    });
});

describe('FILES-35: a subfolder is its own path, and a star is each folder inside', () => {
    it('draws neither as a star', () => {
        const [group] = readGroups(
            readPlaces([
                { folder: '~/X', pattern: 'mods/*.o2r' },
                { folder: '~/X', pattern: '*/*.o2r' },
            ]),
        );
        expect(group && said(group)).toEqual(['.o2r files', '~/X/mods', 'each in ~/X']);
        expect(JSON.stringify(group?.rows)).not.toContain('*');
    });
});

describe('FILES-36: the same folders in several places are written out once', () => {
    /* a disc's folders, read for different files, under one root */
    const disc = (root: string, here?: boolean): ReadPlace[] => [
        place(`${root}/map`, ['*.msb'], {
            sub: 'mapstudio',
            ...(here === undefined ? {} : { here }),
        }),
        place(`${root}/chr`, ['*.chrbnd'], { sub: '*', ...(here === undefined ? {} : { here }) }),
    ];

    it('writes out the place that is on the PC, and says the others once, not found', () => {
        const groups = readGroups([
            ...disc('~/A', false),
            ...disc('~/B', true),
            ...disc('~/C', false),
        ]);
        expect(groups.map(said)).toEqual([
            ['.msb files', '~/B/map/mapstudio'],
            ['.chrbnd files', 'each in ~/B/chr'],
            ['same as ~/B', '~/A', '~/C'],
        ]);
        expect(groups[2]?.rows.map(r => r.here)).toEqual([false, false]);
    });

    it('writes out every place with a folder found, even only one of its folders', () => {
        const half = disc('~/A', false).map((p, i) => (i === 0 ? { ...p, here: true } : p));
        const groups = readGroups([...half, ...disc('~/B', true), ...disc('~/C', false)]);
        expect(groups.at(-1) && said(groups.at(-1)!)).toEqual(['same as ~/A', '~/C']);
    });

    it('writes out the first when none is found, and says "not found" of none the PC did not look at', () => {
        const none = readGroups([...disc('~/A', false), ...disc('~/B', false)]);
        expect(none.map(said).at(-1)).toEqual(['same as ~/A', '~/B']);
        const unsaid = readGroups([...disc('~/A'), ...disc('~/B')]);
        expect(unsaid.at(-1)?.rows.map(r => r.here)).toEqual([undefined]);
    });

    it('writes out a place with a switch, so the switch has its bullet', () => {
        const groups = readGroups([...disc('~/A', false), ...disc('~/B', false)], {
            byItself: f => f === '~/B/chr',
        });
        expect(groups.at(-1) && said(groups.at(-1)!)).toEqual(['same as ~/B', '~/A']);
    });

    it.each([
        [
            'one file more in one place',
            [...disc('~/A'), ...disc('~/B').map(p => ({ ...p, files: [...p.files, 'extra.bin'] }))],
        ],
        [
            'the same files one folder deeper in one place',
            [...disc('~/A'), ...disc('~/B').map(p => ({ ...p, sub: null }))],
        ],
        [
            'the folders’ files swapped in one place',
            [
                ...disc('~/A'),
                place('~/B/map', ['*.chrbnd'], { sub: '*' }),
                place('~/B/chr', ['*.msb'], { sub: 'mapstudio' }),
            ],
        ],
        [
            'a folder more in one place',
            [...disc('~/A'), ...disc('~/B'), place('~/B/menu', ['*.tpf'])],
        ],
        [
            'folders all read for the same files',
            ['~/A', '~/B'].flatMap(r => [place(`${r}/dc`, ['*.gdi']), place(`${r}/gd`, ['*.gdi'])]),
        ],
        ['one folder in each place', [place('~/A/psx', ['*.cue']), place('~/B/psx', ['*.cue'])]],
    ])('writes everything out where the places differ or there is no set: %s', (_, places) => {
        const groups = readGroups(places);
        expect(groups.every(g => g.kind === 'files')).toBe(true);
        const shown = new Set(groups.flatMap(g => g.rows.map(r => r.folder)));
        expect(shown).toEqual(new Set(places.map(p => p.folder)));
    });
});

describe('FILES-37: found first, and nothing said where the PC said nothing', () => {
    it('orders the folder asked about, then found, unknown and not found', () => {
        const [group] = readGroups(
            [
                place('~/gone', ['x'], { here: false }),
                place('~/unknown', ['x']),
                place('~/found', ['x'], { here: true }),
                place('~/top', ['x']),
            ],
            { top: f => f === '~/top' },
        );
        expect(group?.rows.map(r => [r.path, r.here])).toEqual([
            ['~/top', undefined],
            ['~/found', true],
            ['~/unknown', undefined],
            ['~/gone', false],
        ]);
    });
});

describe('FILES-38: the home folder is put in only here', () => {
    it.each([
        ['~/Games/X', '/home/user', '/home/user/Games/X'],
        ['~', '/home/user', '/home/user'],
        ['~/Games/X', 'C:\\Users\\user', 'C:\\Users\\user\\Games\\X'],
        ['…/sdcard', '/home/user', '…/sdcard'],
        ['~user/x', '/home/user', '~user/x'],
        ['~/Games/X', undefined, '~/Games/X'],
    ])('%s with home %s is %s', (path, home, whole) => {
        expect(fullPath(path, home)).toBe(whole);
    });

    it('a PC that sends no places has its grants drawn, unmarked', () => {
        expect(placesOf(questionPlugin().files)).toEqual([
            { folder: '~/Games/oot', sub: null, files: ['*.o2r'] },
        ]);
    });
});
