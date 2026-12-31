import { describe, expect, it } from 'vitest';
import { PLATFORMS, type Platform } from '@mabelguide/sources';
import type { PluginManifest } from '@mabelguide/sdk';
import { WINDOWS_PROGRAMS, type WindowsProgram } from '../attach/windows-programs.js';
import { KNOWN_PLUGINS } from '../install/known-plugins.js';
import { findConsoleOfBuild, gameSystems } from './game-systems.js';

type Game = PluginManifest['games'][number];
type TestBuild = { id: string; name: string; kind: 'program' | 'image' };
const game = (builds: TestBuild[]) => ({ id: 'g', title: 'G', builds }) as unknown as Game;
const listed = [{ pluginId: 'p', gameId: 'g', buildId: 'w1' }] as unknown as WindowsProgram[];

describe('SETTINGS-887: on which systems a game can be read', () => {
    it('a PlayStation game reads on Windows and Linux; an N64 or GameCube game on Linux only', () => {
        const image = (id: string): TestBuild => ({ id, name: 'x', kind: 'image' });
        expect(gameSystems('p', game([image('SLUS-01041.3d7086f2')]), [])).toEqual([
            'windows',
            'linux',
        ]);
        expect(gameSystems('p', game([image('CZLE.2')]), [])).toEqual(['linux']);
        expect(gameSystems('p', game([image('GZLE01.00')]), [])).toEqual(['linux']);
    });

    it('a Windows program reads on Windows only where the core lists it, else on Linux through Proton', () => {
        const exe = game([{ id: 'w1', name: 'soh.exe', kind: 'program' }]);
        expect(gameSystems('p', exe, listed)).toEqual(['windows']);
        expect(gameSystems('p', exe, [])).toEqual(['linux']);
        expect(gameSystems('other', exe, listed)).toEqual(['linux']);
    });

    it('a Linux program reads on Linux, and a game with several kinds of build on all of theirs', () => {
        const both = game([
            { id: 'l1', name: 'Game.x86_64', kind: 'program' },
            { id: 'w1', name: 'Game.exe', kind: 'program' },
        ]);
        expect(gameSystems('p', both, [])).toEqual(['linux']);
        expect(gameSystems('p', both, listed)).toEqual(['windows', 'linux']);
    });

    it('a build no console claims is read nowhere', () => {
        expect(gameSystems('p', game([{ id: 'ZZZ', name: 'x', kind: 'image' }]), [])).toEqual([]);
    });

    it('a console is read on Windows only when it names an emulator, so a fake console that names none is not', () => {
        const fake: Platform = {
            id: 'fake',
            label: 'Fake',
            buildIdForm: /^FAKE-\d+$/,
            identify: () => null,
        };
        expect(
            gameSystems('p', game([{ id: 'FAKE-1', name: 'x', kind: 'image' }]), [], [fake]),
        ).toEqual(['linux']);
    });

    it('two consoles whose forms fit one build are refused', () => {
        const a: Platform = { id: 'a', label: 'A', buildIdForm: /^X/, identify: () => null };
        const b: Platform = { id: 'b', label: 'B', buildIdForm: /^XY/, identify: () => null };
        expect(() => findConsoleOfBuild('XY1', [a, b])).toThrow(/2 consoles/);
    });
});

describe('SETTINGS-888: a game that says a system it cannot be read on fails', () => {
    const builds = KNOWN_PLUGINS.flatMap(k =>
        k.manifest.games.flatMap(g =>
            (g.builds ?? []).map(build => ({ plugin: k.id, game: g.id, build })),
        ),
    );

    it('reads the pinned plugins, with games and image builds among them', () => {
        expect(KNOWN_PLUGINS.length).toBeGreaterThan(5);
        expect(builds.filter(b => b.build.kind === 'image').length).toBeGreaterThan(50);
    });

    it('every pinned image build has the id form of exactly one console', () => {
        const unplaced = builds
            .filter(b => b.build.kind === 'image')
            .filter(b => PLATFORMS.filter(p => p.buildIdForm?.test(b.build.id)).length !== 1)
            .map(b => `${b.plugin} ${b.game} ${b.build.id}`);
        expect(unplaced).toEqual([]);
    });

    it('every pinned game is read on some system', () => {
        const nowhere = KNOWN_PLUGINS.flatMap(k =>
            k.manifest.games
                .filter(g => gameSystems(k.id, g).length === 0)
                .map(g => `${k.id} ${g.id}`),
        );
        expect(nowhere).toEqual([]);
    });

    it('a game reads on Windows only through a listed program or a console with a Windows emulator', () => {
        const wrong = KNOWN_PLUGINS.flatMap(k =>
            k.manifest.games
                .filter(g => gameSystems(k.id, g).includes('windows'))
                .filter(g => {
                    const viaList = (g.builds ?? []).some(b =>
                        WINDOWS_PROGRAMS.some(
                            p => p.pluginId === k.id && p.gameId === g.id && p.buildId === b.id,
                        ),
                    );
                    const viaConsole = (g.builds ?? []).some(b => {
                        const platform = findConsoleOfBuild(b.id);
                        return (platform?.windowsEmulators ?? []).length > 0;
                    });
                    return !viaList && !viaConsole;
                })
                .map(g => `${k.id} ${g.id}`),
        );
        expect(wrong).toEqual([]);
    });

    it('every game the core lists reads on Windows', () => {
        const missing = WINDOWS_PROGRAMS.filter(p => {
            const entry = KNOWN_PLUGINS.find(k => k.id === p.pluginId);
            const g = entry?.manifest.games.find(x => x.id === p.gameId);
            return g === undefined || !gameSystems(p.pluginId, g).includes('windows');
        }).map(p => `${p.pluginId} ${p.gameId}`);
        expect(missing).toEqual([]);
    });
});
