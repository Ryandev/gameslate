import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@mabelguide/sdk';
import type { WindowsProgram } from '../attach/windows-programs.js';
import { readsOnWindows, worksWhere } from './plugin-view.js';

type TestBuild = { id: string; name: string; kind: 'program' | 'image' };
const manifest = (id: string, builds: TestBuild[]) =>
    ({ id, games: [{ id: 'g', builds }] }) as unknown as PluginManifest;
const program = (name: string): TestBuild => ({ id: 'w1', name, kind: 'program' });
const image = (id: string): TestBuild => ({ id, name: 'x', kind: 'image' });
const listed = (pluginId: string) =>
    [{ pluginId, gameId: 'g', buildId: 'w1' }] as unknown as WindowsProgram[];

describe('readsOnWindows (FIRSTRUN-32, SETTINGS-887)', () => {
    it('is true for a PlayStation game, which an emulator Windows opens reads', () => {
        expect(readsOnWindows(manifest('ps1', [image('SLUS-01041.3d7086f2')]), [])).toBe(true);
    });

    it('is false for a console no Windows emulator is known for, and for a build no console claims', () => {
        expect(readsOnWindows(manifest('n64', [image('CZLE.2')]), [])).toBe(false);
        expect(readsOnWindows(manifest('gc', [image('GZLE01.00')]), [])).toBe(false);
        expect(readsOnWindows(manifest('new', [image('NOT-A-KNOWN-FORM')]), [])).toBe(false);
    });

    it('is true for a plugin the core lists a Windows program for, and only that plugin', () => {
        expect(readsOnWindows(manifest('port', [program('soh.exe')]), listed('port'))).toBe(true);
        expect(readsOnWindows(manifest('port', [program('soh.exe')]), listed('other'))).toBe(false);
    });

    it('is false for a plugin of native programs with none listed', () => {
        expect(readsOnWindows(manifest('port', [program('soh.exe')]), [])).toBe(false);
    });
});

describe('SETTINGS-833: where a PC game works, made from the manifest and the core list', () => {
    const game = (builds: Array<{ id: string; name: string; kind?: 'program' | 'image' }>) =>
        ({ id: 'g', title: 'G', builds }) as unknown as PluginManifest['games'][number];
    const inList = [
        { pluginId: 'port', gameId: 'g', exeName: 'soh.exe', buildId: 'w1' },
    ] as unknown as WindowsProgram[];

    it('a Linux-only game works on Linux', () => {
        expect(
            worksWhere('p', game([{ id: 'l1', name: 'Game.x86_64', kind: 'program' }]), []),
        ).toEqual(['linux']);
    });
    it('a Windows-only game the core does not list works through Proton', () => {
        expect(
            worksWhere('p', game([{ id: 'w1', name: 'Game.exe', kind: 'program' }]), []),
        ).toEqual(['proton']);
    });
    it('a game with both builds works on both', () => {
        const both = game([
            { id: 'l1', name: 'Game', kind: 'program' },
            { id: 'w1', name: 'Game.exe', kind: 'program' },
        ]);
        expect(worksWhere('p', both, [])).toEqual(['linux', 'proton']);
    });
    it('a Windows program the core lists for this plugin, game and build works on Windows, and not through Proton', () => {
        const soh = game([{ id: 'w1', name: 'soh.exe', kind: 'program' }]);
        expect(worksWhere('port', soh, inList)).toEqual(['windows']);
        /* another plugin's, another game's or another build's entry says nothing of this one */
        expect(worksWhere('other', soh, inList)).toEqual(['proton']);
        expect(
            worksWhere('port', game([{ id: 'w2', name: 'soh.exe', kind: 'program' }]), inList),
        ).toEqual(['proton']);
    });
    it('an emulated or disc game, or one with no builds, gets no fact', () => {
        expect(
            worksWhere('p', game([{ id: 'i', name: 'Game', kind: 'image' }]), []),
        ).toBeUndefined();
        expect(worksWhere('p', game([]), [])).toBeUndefined();
        expect(worksWhere('p', { id: 'g', title: 'G' } as never, [])).toBeUndefined();
    });
});
