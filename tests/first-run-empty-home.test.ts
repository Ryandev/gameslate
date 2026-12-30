import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PluginManifestSchema } from '@gameslate/sdk';
import type { PinnedSource } from '../packages/daemon/src/config/build-pins.js';
import { DiscSearch } from '../packages/daemon/src/game-folders/disc-search.js';
import { gameFolderRoots } from '../packages/daemon/src/game-folders/game-folders.js';

/*
 * FIRSTRUN-30: a new player's home folder holds none of the folders the plugins look in. Every
 * machine tried so far had some of them, so no test met the folder that isn't there (#870).
 */

const lock: { plugins: Array<{ id: string }> } = JSON.parse(
    fs.readFileSync(new URL('../plugins.lock.json', import.meta.url), 'utf8'),
);
const games = lock.plugins.flatMap(
    p =>
        PluginManifestSchema.parse(
            JSON.parse(
                fs.readFileSync(
                    new URL(`./fixtures/plugin-manifests/${p.id}.json`, import.meta.url),
                    'utf8',
                ),
            ),
        ).games,
);

let home = '';
beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-empty-home-')));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

describe('FIRSTRUN-30: an empty home folder', () => {
    it("makes no pinned plugin's patterns say a folder could not be read", () => {
        const log: string[] = [];
        const search = new DiscSearch({
            platforms: [],
            log: line => log.push(line),
            switches: () => ({ off: [], held: () => false }),
        });
        const readers = games.map(
            g => ({ gameId: g.id, supportedBuildIds: new Map() }) as unknown as PinnedSource,
        );
        const look = search.look(
            games,
            readers,
            gameFolderRoots(home, () => {}),
        );
        expect(games.length).toBeGreaterThan(5);
        expect(log).toEqual([]);
        expect(look).toMatchObject({ kind: 'none', notRead: [] });
    });
});
