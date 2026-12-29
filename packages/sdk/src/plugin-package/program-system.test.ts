import { describe, expect, it } from 'vitest';
import { programSystem, programSystems } from './program-system.js';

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
