import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { GamePack } from '../pack/pack.js';
import type { GameManifest } from '../registry.js';
import { supportContextsFromPlugin } from './game-support.js';
import type { InspectedPlugin } from './inspect.js';

const pack = (id: string) => ({ id, catalogue: { pinRules: [] } }) as unknown as GamePack;

const dirs: string[] = [];
afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function builtDir(gameId: string, locations: GameManifest['locations']): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-support-'));
    dirs.push(dir);
    const file = path.join(dir, 'registry', 'games', gameId, 'manifest.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const manifest = {
        schemaVersion: 1,
        gameId,
        requiresStateSchema: 2,
        title: 'G',
        capabilities: ['location'],
        locations,
        items: {},
    };
    fs.writeFileSync(file, JSON.stringify(manifest));
    return dir;
}

describe('supportContextsFromPlugin', () => {
    it('gives a game its registry locations, and none to a game without registry data', () => {
        const locations = { room: { name: 'Room' } };
        const inspected = {
            live: { packs: [pack('g'), pack('h')], sources: [] },
            assets: null,
            registryGames: ['g'],
        } as unknown as Pick<InspectedPlugin, 'live' | 'assets' | 'registryGames'>;
        const contexts = supportContextsFromPlugin(inspected, builtDir('g', locations));
        expect(contexts.get('g')?.registryLocations).toEqual(locations);
        expect(contexts.get('h')).not.toHaveProperty('registryLocations');
    });
});
