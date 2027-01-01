import { describe, expect, it } from 'vitest';
import { programSystem, programSystems } from './program-system.js';
import { worksWhere } from './program-system-schema.js';

describe('programSystem', () => {
    it.each([
        ['Game.exe', 'Windows'],
        ['GAME.EXE', 'Windows'],
        ['Game.x86_64', 'Linux'],
        ['Game', 'Linux'],
        ['exe', 'Linux'],
        ['game.exe.bak', 'Linux'],
    ])('PLUGINS-68, SHELL-72: %s is a %s program', (name, system) => {
        expect(programSystem(name)).toBe(system);
    });

    it('PLUGINS-68: a list covers each system once', () => {
        expect([...programSystems(['a.exe', 'b.exe', 'c'])].sort()).toEqual(['Linux', 'Windows']);
    });
});

describe('SETTINGS-833: worksWhere', () => {
    const b = (id: string, name: string, kind = 'program') => ({ id, name, kind });
    it('reads the systems of the program builds, and the core list for Windows', () => {
        expect(worksWhere([b('1', 'G.x86_64')], () => false)).toEqual(['linux']);
        expect(worksWhere([b('1', 'G.exe')], () => false)).toEqual(['proton']);
        /* a listed Windows build was tested on real Windows only: it never says Proton */
        expect(worksWhere([b('1', 'G.exe')], () => true)).toEqual(['windows']);
        expect(worksWhere([b('1', 'G'), b('2', 'G.exe')], id => id === '2')).toEqual([
            'linux',
            'windows',
        ]);
        expect(worksWhere([b('1', 'G.exe'), b('2', 'H.exe')], id => id === '2')).toEqual([
            'proton',
            'windows',
        ]);
        expect(worksWhere([b('1', 'G.exe', 'image')], () => true)).toBeUndefined();
    });
});
