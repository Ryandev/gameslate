import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { guard } from '@gameslate/sdk';
import type * as Sources from '@gameslate/sources';
import { describe, expect, it, vi } from 'vitest';
import type { PinnedSource } from '../config/build-pins.js';
import { ImageHashes } from '../pack/image-hashes.js';
import { matchPluginForPid } from './process-match.js';

/*
 * SETTINGS-104: GameSlate itself is refused by identity, not by a name the deployed layout
 * doesn't carry: the daemon and the wrappers run as `.../gameslate/node/bin/node` (or
 * `app\node\node.exe`), never as a program called `gameslate`.
 */
const table = new Map<number, { exe: string; args: string[] }>();
const GAME_PE = '/home/user/pfx/drive_c/Game/game.exe';

vi.mock('@gameslate/sources', async importOriginal => {
    const actual = await importOriginal<typeof Sources>();
    const real = actual.processesOf(actual.osFor('linux'));
    return {
        ...actual,
        currentOs: () => ({
            ...actual.osFor('linux'),
            processes: {
                ...real,
                exePath: (pid: number) => table.get(pid)?.exe ?? '',
                commandLine: (pid: number) => table.get(pid)?.args ?? [],
                workingDirectory: () => '/',
                executableBuildId: () => null,
                mappedPeExecutables: () => [{ exePath: GAME_PE, pe: { buildId: 'GAME-PE' } }],
            },
        }),
    };
});

const game: PinnedSource = {
    gameId: 'g',
    stateSchemaVersion: 1,
    capabilities: [],
    supportedBuildIds: new Map([['GAME-PE', { region: 'x' }]]),
    executableHints: [],
    createSession: () => null,
    pins: new Map([['GAME-PE', { kind: 'program' }]]),
};
const match = (pid: number) => {
    const matched = matchPluginForPid(
        pid,
        [game],
        new ImageHashes({ file: null, log: () => {} }),
        [],
    );
    guard(matched.kind === 'matched', 'the fake /proc refuses nothing');
    return matched.match;
};

describe('GameSlate itself, by identity', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'never-read-self-'));
    const bundled = (...parts: string[]) => {
        const file = path.join(dir, ...parts);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.symlinkSync(process.execPath, file);
        return file;
    };

    it.each([
        ['the Linux layout', ['share', 'gameslate', 'node', 'bin', 'node']],
        ['the older Windows layout', ['app', 'node', 'node.exe']],
    ])("SETTINGS-104: a process running GameSlate's bundled Node (%s) is refused", (_, parts) => {
        table.set(901, { exe: bundled(...parts), args: ['node', '/x/some-other-script.mjs'] });
        expect(match(901)).toEqual({ refused: true });
    });

    it('SETTINGS-104: a wrapper (it runs the daemon script) and the daemon itself are refused', () => {
        table.set(902, { exe: '/usr/bin/elsewhere', args: ['node', process.argv[1] ?? '?'] });
        expect(match(902)).toEqual({ refused: true });
        table.set(process.pid, { exe: '/usr/bin/elsewhere', args: [] });
        expect(match(process.pid)).toEqual({ refused: true });
    });

    it('SETTINGS-104: a game whose program is somewhere else is still matched', () => {
        table.set(903, { exe: '/usr/lib/wine/wine64-preloader', args: ['wine', 'game.exe'] });
        expect(match(903).plugin).toBe(game);
    });
});
