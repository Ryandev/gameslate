import { PluginManifestSchema, pluginPermissions } from '@gameslate/sdk';
import { osFor, startGivenOs } from '@gameslate/sources';
import { beforeAll, describe, expect, it } from 'vitest';
import { PERMISSION_CONTEXT } from './build-pins.js';

/* SETTINGS-173 over the real wiring: the context every permission list is made with
 * (`PERMISSION_CONTEXT`) asks the OS the daemon runs on, each time; one wired to a constant
 * fails here on one of the two systems. */

const linux = osFor('linux');
let windows = false;

beforeAll(() => {
    startGivenOs({
        ...linux,
        get network() {
            return { ...linux.network, findsRunningGames: windows };
        },
    });
});

const manifest = PluginManifestSchema.parse({
    id: 'p',
    name: 'P',
    version: '1.0.0',
    sdkApi: 5,
    code: { file: 'live.js', sha256: 'a'.repeat(64) },
    games: [
        {
            id: 'g',
            title: 'Game',
            builds: [{ id: 'a'.repeat(32), name: 'game.exe', kind: 'program' }],
        },
    ],
});
const label = () => pluginPermissions(manifest, PERMISSION_CONTEXT)[0]?.label;

describe('SETTINGS-173: the permission words follow the PC the daemon runs on', () => {
    it('a Windows PC says the game is read when it is started, and GameSlate asks', () => {
        windows = true;
        expect(label()).toMatch(/when you start it, and GameSlate asks$/);
    });

    it('another PC says the game is read when it is launched through GameSlate', () => {
        windows = false;
        expect(label()).toMatch(/when you launch it through GameSlate$/);
    });
});
