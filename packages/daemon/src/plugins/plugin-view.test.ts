import { describe, expect, it } from 'vitest';
import type { PluginManifest } from '@gameslate/sdk';
import type { WindowsProgram } from '../attach/windows-programs.js';
import { readsOnWindows, worksWhere } from './plugin-view.js';

const manifest = (id: string, kinds: Array<'program' | 'image' | undefined>) =>
    ({
        id,
        games: [{ id: 'g', builds: kinds.map((kind, i) => ({ id: `b${i}`, name: 'x', kind })) }],
    }) as unknown as PluginManifest;
const listed = (pluginId: string) => [{ pluginId }] as unknown as WindowsProgram[];

describe('readsOnWindows (FIRSTRUN-32)', () => {
    it('is true for a game read inside an emulator, or one with no kind said (contract 4)', () => {
        expect(readsOnWindows(manifest('ps1', ['image']), [])).toBe(true);
        expect(readsOnWindows(manifest('old', [undefined]), [])).toBe(true);
    });

    it('is true for a plugin the core lists a Windows program for, and only that plugin', () => {
        expect(readsOnWindows(manifest('port', ['program']), listed('port'))).toBe(true);
        expect(readsOnWindows(manifest('port', ['program']), listed('other'))).toBe(false);
    });

    it('is false for a plugin of native programs with none listed', () => {
        expect(readsOnWindows(manifest('port', ['program', 'program']), [])).toBe(false);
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
