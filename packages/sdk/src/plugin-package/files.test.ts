import { describe, expect, it } from 'vitest';
import {
    declaredFiles,
    declaresFile,
    filePatternProblem,
    filePatternsProblem,
    isReachableFolderName,
    patternsNameTheirFiles,
    patternSubfolders,
} from './files.js';

describe('filePatternProblem', () => {
    it.each([
        '*.z64',
        'shipofharkinian.json',
        'mods/*.o2r',
        '*',
        'mods/*',
        'a*b*c*.bin',
        'Bin64/x',
        '*/*.gdi',
        '*/*',
    ])('FILES-02: %s is a pattern a manifest may declare', p =>
        expect(filePatternProblem(p)).toBeNull(),
    );

    it.each([
        ['a/b/c', 'more than one folder down'],
        ['../x', 'folder is not a plain name'],
        ['./x', 'folder is not a plain name'],
        ['.hidden', 'starts with "."'],
        ['mods/.hidden', 'starts with "."'],
        ['*.cfg?', 'other than letters'],
        ['[ab].bin', 'other than letters'],
        ['{a,b}.bin', 'other than letters'],
        ['**/x', 'folder is not a plain name'],
        ['d*/x.bin', 'folder is not a plain name'],
        ['*/*/x.bin', 'more than one folder down'],
        ['a b', 'other than letters'],
        ['a\\b', 'other than letters'],
        ['~x', 'other than letters'],
        ['a:b', 'other than letters'],
        ['x.', 'ending in "."'],
        ['nul.txt', "device's name"],
        ['COM1', "device's name"],
        ['aux/x.bin', "device's name"],
        ['x./a.bin', 'ending in "."'],
        ['', 'names no file'],
        ['mods/', 'names no file'],
        [`${'a'.repeat(65)}`, 'longer than 64'],
        ['*a*b*c*', 'more than 3'],
        ['**', 'side by side'],
        ['***', 'side by side'],
        ['a**.bin', 'side by side'],
    ])('FILES-02: %s is refused (%s)', (p, why) => {
        expect(filePatternProblem(p)).toContain(why);
    });

    it('FILES-02: a 64-character name passes', () => {
        expect(filePatternProblem('a'.repeat(64))).toBeNull();
    });
});

describe('declaresFile', () => {
    const patterns = ['*.z64', 'mods/*.o2r', 'shipofharkinian.json'];

    it.each([
        ['', 'game.z64', true],
        ['', 'Game.Z64', true],
        ['', 'SHIPOFHARKINIAN.JSON', true],
        ['', 'shipofharkinian.json.bak', false],
        ['', 'retroarch.cfg', false],
        ['', 'game.z64.bak', false],
        ['', 'a.o2r', false],
        ['mods', 'a.o2r', true],
        ['mods', 'A.O2R', true],
        ['MODS', 'a.o2r', false],
        ['mods', 'game.z64', false],
        ['other', 'a.o2r', false],
        ['', '.hidden.z64', false],
        ['mods', '.x.o2r', false],
    ])('FILES-03: in %j, %s matches: %s', (folder, name, want) => {
        expect(declaresFile(patterns, folder, name)).toBe(want);
    });

    it('FILES-03: letter case is folded for A-Z alone', () => {
        expect(declaresFile(['*.kmz'], '', 'map.KMZ')).toBe(true);
        /* the Kelvin sign folds to "k" in Unicode, not in ASCII */
        expect(declaresFile(['*.kmz'], '', 'map.\u212amz')).toBe(false);
    });

    it('FILES-03: a bare * takes every file there but a hidden one', () => {
        expect(declaresFile(['*'], '', 'retroarch.cfg')).toBe(true);
        expect(declaresFile(['*'], '', '.netrc')).toBe(false);
        expect(declaresFile(['*'], 'mods', 'x')).toBe(false);
    });

    it.each([
        ['a*b*c', 'abc', true],
        ['a*b*c', 'axxbyyc', true],
        ['a*b*c', 'acb', false],
        ['ab*ba', 'aba', false],
        ['ab*ba', 'abba', true],
        ['*.bin', '.bin', false],
        ['x*', 'x', true],
        /* the middle pieces in order, and never inside the suffix */
        ['a*b*c*d', 'acbd', false],
        ['a*b*c*d', 'abcd', true],
        ['a*c*c', 'ac', false],
        ['a*c*c', 'acc', true],
        ['*.bin', 'x.bin', true],
    ])('FILES-03: %s against %s: %s', (glob, name, want) => {
        expect(declaresFile([glob], '', name)).toBe(want);
    });
});

describe('declaredFiles', () => {
    it('FILES-12: files are taken as written', () => {
        expect(declaredFiles({ files: ['a.json', 'mods/*.o2r'] })).toEqual([
            'a.json',
            'mods/*.o2r',
        ]);
    });

    it('FILES-12: extensions and subfolders become the patterns they already meant', () => {
        expect(declaredFiles({ subfolders: ['mods'], extensions: ['.o2r', '.otr'] })).toEqual([
            '*.o2r',
            '*.otr',
            'mods/*.o2r',
            'mods/*.otr',
        ]);
    });

    it('FILES-12: no types is every file, at the top and in each subfolder', () => {
        expect(declaredFiles({ subfolders: ['Bin64'] })).toEqual(['*', 'Bin64/*']);
        expect(declaredFiles({})).toEqual(['*']);
    });
});

describe('patternSubfolders and patternsNameTheirFiles', () => {
    it('FILES-01: the subfolders patterns reach, once each', () => {
        expect(patternSubfolders(['*.z64', 'mods/*.o2r', 'mods/*.otr', 'Bin64/*'])).toEqual([
            'mods',
            'Bin64',
        ]);
    });

    it('FILES-03: only patterns that all name a type or a name get the larger limit', () => {
        expect(patternsNameTheirFiles(['*.iso', 'mods/*.o2r', 'a.json'])).toBe(true);
        expect(patternsNameTheirFiles(['*.iso', 'mods/*'])).toBe(false);
        expect(patternsNameTheirFiles(['*'])).toBe(false);
        expect(patternsNameTheirFiles(['*.*'])).toBe(false);
        expect(patternsNameTheirFiles(['game*'])).toBe(false);
        expect(patternsNameTheirFiles([])).toBe(false);
    });

    it('FILES-02: refuses one subfolder named in two letter cases', () => {
        expect(filePatternsProblem(['mods/*.o2r', 'Mods/*.otr'])).toContain('two letter cases');
        expect(filePatternsProblem(['mods/*.o2r', 'mods/*.otr', '*.json'])).toBeNull();
    });
});

describe('a * folder part', () => {
    it('FILES-24: takes any plain subfolder, never the top, a hidden or an odd name', () => {
        const p = ['*/*.gdi'];
        expect(declaresFile(p, 'Sonic_Adventure', 'disc.GDI')).toBe(true);
        expect(declaresFile(p, '', 'disc.gdi')).toBe(false);
        expect(declaresFile(p, '.hidden', 'disc.gdi')).toBe(false);
        expect(declaresFile(p, 'a\nb', 'disc.gdi')).toBe(false);
        expect(declaresFile(p, 'nul', 'disc.gdi')).toBe(false);
        expect(declaresFile(p, 'x', 'disc.bin')).toBe(false);
    });

    it('FILES-27: takes a disc folder named for its release', () => {
        expect(declaresFile(['*/*.gdi'], 'Sonic Adventure (USA)', 'disc.gdi')).toBe(true);
    });

    it('FILES-27: a folder a pattern names stays as strict as FILES-02', () => {
        expect(filePatternProblem('Sonic Adventure (USA)/disc.gdi')).not.toBeNull();
        expect(filePatternProblem('a b/disc.gdi')).not.toBeNull();
    });

    it.each([
        'Sonic Adventure (USA)',
        'Disc [Rev A]',
        "Director's Cut, Part 1 & 2!",
        'Mega+Man',
        'Sonic_Adventure-2.5',
        'Pokémon Stadion Ünïcode',
        '日本語のゲーム',
        '(first)',
        '[first]',
        '9 Lives',
        'a'.repeat(128),
    ])('FILES-27: %s is a folder name `*` reaches', name =>
        expect(isReachableFolderName(name)).toBe(true),
    );

    it.each([
        ['', 'empty'],
        ['.', 'dot'],
        ['..', 'dot dot'],
        ['.hidden', 'leading dot'],
        ['-rf', 'leading dash'],
        ["'x", 'leading apostrophe'],
        [' x', 'leading space'],
        ['x ', 'trailing space'],
        ['x.', 'trailing dot'],
        ['a/b', 'separator'],
        ['a\\b', 'backslash'],
        ['a:b', 'colon'],
        ['a*b', 'star'],
        ['a?b', 'question mark'],
        ['a"b', 'quote'],
        ['a<b', 'angle'],
        ['a|b', 'pipe'],
        ['a~b', 'tilde'],
        ['a#b', 'hash'],
        ['a\nb', 'newline'],
        ['a\tb', 'tab'],
        ['a\u0000b', 'nul character'],
        ['a‮b', 'bidi override'],
        ['a⁦b', 'bidi isolate'],
        ['a​b', 'zero-width space'],
        ['aㅤb', 'hangul filler'],
        ['a️b', 'variation selector'],
        ['a⠀b', 'braille blank'],
        ['a b', 'no-break space'],
        ['a　b', 'ideographic space'],
        ['a\u0085b', 'next line'],
        ['nul', 'device'],
        ['NUL.txt', 'device with extension'],
        ['nul .x', 'device with a space'],
        ['COM1', 'device'],
        ['a'.repeat(129), 'very long'],
        ['*', 'the any-folder part itself'],
    ])('FILES-27: %j (%s) is a folder name `*` does not reach', name =>
        expect(isReachableFolderName(name)).toBe(false),
    );

    it('FILES-24: names no subfolder of its own', () => {
        expect(patternSubfolders(['*/*.gdi', 'mods/*.o2r'])).toEqual(['mods']);
    });
});
