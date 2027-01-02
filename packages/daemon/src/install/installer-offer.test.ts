import { describe, expect, it } from 'vitest';
import {
    FILE_LINES_INTRO,
    fileLines,
    PluginManifestSchema,
    pluginFileGrants,
    pluginPermissions,
} from '@mabelguide/sdk';
import { permissionContextFor } from '../config/build-pins.js';
import { commandOf, usageFor } from '../cli/commands.js';
import { pinFor } from '../testing/first-start-rig.js';
import { runLoopbackCommand } from '../loopback-commands.js';
import { installerOffer, offerJson } from './installer-offer.js';
import { KNOWN_PLUGINS } from './known-plugins.js';

/*
 * What the Windows installer's Plugins page lists (PLUGINS-84): the index's plugins in the
 * core's words, from the same lines the Known plugins install shows.
 */

describe('PLUGINS-84: the installer offer', () => {
    const index = [pinFor('demo').entry, pinFor('other').entry];

    it("PLUGINS-84: each plugin's id, name, games and permission lines, as Windows says them", () => {
        const offer = installerOffer(index);
        expect(offer.map(o => o.id)).toEqual(['demo', 'other']);
        const [first] = index;
        expect(first).toBeDefined();
        const lines = pluginPermissions(
            first!.manifest,
            permissionContextFor(() => true),
        ).map(p => p.label);
        expect(offer[0]).toEqual({
            id: 'demo',
            name: first!.manifest.name,
            games: first!.manifest.games.map(g => g.title),
            permissions: lines,
            files: [],
        });
    });

    it('PLUGINS-84: a plugin that reads files has the lines Settings shows under "It may:", the folder and its files', () => {
        const base = pinFor('files').entry;
        const sha = '0'.repeat(64);
        const manifest = PluginManifestSchema.parse({
            ...base.manifest,
            minSdk: '0.15.0',
            assets: { file: 'assets.js', sha256: sha },
            games: [
                {
                    id: 'a',
                    title: 'A',
                    inputs: [{ label: 'Port', folders: ['~/Games/soh'], files: ['a.json'] }],
                },
            ],
        });
        const [one] = installerOffer([{ ...base, manifest }]);
        const lines = fileLines(pluginFileGrants(manifest));
        expect(lines.length).toBeGreaterThan(0);
        expect(one?.files).toEqual([
            FILE_LINES_INTRO,
            ...lines.map(l => `${l.folder}: ${l.files}`),
        ]);
        expect(one?.files[1]).toBe('~/Games/soh: a.json');
    });

    it('PLUGINS-84: the printed offer is JSON the packager reads back', () => {
        expect(JSON.parse(offerJson(index))).toEqual(installerOffer(index));
    });

    it("PLUGINS-84: the command prints the core's own index, asking no daemon", async () => {
        const said: string[] = [];
        const code = await runLoopbackCommand('installer-offer', [], 1, {
            appDir: undefined,
            configDir: '/home/user/.config/mabel',
            say: line => said.push(line),
            command: '~/.local/bin/mabel',
        });
        expect(code).toBe(0);
        expect(JSON.parse(said.join('\n'))).toEqual(installerOffer(KNOWN_PLUGINS));
    });

    it('PLUGINS-84: `mabel installer-offer` is a command, listed in the usage', () => {
        expect(commandOf(['installer-offer'], '~/.local/bin/mabel')).toBe('installer-offer');
        expect(usageFor('~/.local/bin/mabel')).toContain('installer-offer');
    });
});
