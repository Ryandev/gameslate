import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SAMPLE_PACK } from '../../game-support/testing/sample-game.js';
import { SDK_API } from '../../plugin-package/manifest.js';

/* A made-up built plugin and a folder of built maps, as files: for the tools that read both. */

/** A new folder holding these files, each given as text or as what its JSON says. */
export function folderOf(files: Record<string, unknown>): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sample-plugin-'));
    for (const [name, content] of Object.entries(files)) {
        const file = path.join(dir, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    }
    return dir;
}

const pack = {
    ...SAMPLE_PACK,
    catalogue: {
        ...SAMPLE_PACK.catalogue,
        reference: [],
        /* one that says where it is and one that doesn't: a count leaves the second out */
        collectibles: [
            {
                id: 'coins',
                title: 'Coins',
                noun: 'coin',
                entries: [
                    { id: 'a', name: 'First', where: 'In the keep' },
                    { id: 'b', name: 'Second' },
                ],
            },
        ],
    },
    theme: { logo: 'logo' },
};

export function samplePlugin(): string {
    const description = JSON.stringify({ id: 'sample', packs: [pack], sources: [] });
    const code = `globalThis.__gs = { describe: () => ${JSON.stringify(description)} };\n`;
    return folderOf({
        'live.js': code,
        'manifest.json': {
            id: 'sample',
            name: 'Sample',
            version: '1.0.0',
            sdkApi: SDK_API,
            testedWith: ['9.9.9'],
            code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
            games: [{ id: 'sample-game', title: 'Sample Game' }],
        },
    });
}

/** The sample game's built maps, with these pictures and one enemy, an Imp. */
export const sampleMaps = (icons: string[]): string =>
    folderOf({
        'sample-game/manifest.json': { schemaVersion: 1, gameId: 'sample-game', locations: {} },
        'sample-game/assets-manifest.json': { icons, actors: [] },
        'sample-game/notes/foes.json': { schemaVersion: 1, actors: { imp: { name: 'Imp' } } },
    });

/** Puts a mark of an Imp on the sample game's built map. */
export function markAnEnemy(mapsDir: string): void {
    const layer = {
        id: 'keep',
        name: 'Keep',
        priority: 0,
        rooms: [],
        svg: '',
        affine: [1, 0, 0, 1, 0, 0],
        headingOffsetDeg: 0,
        headingSign: 1,
        landmarks: [
            { id: 'd1', label: 'Door', kind: 'exit', world: [1, 0, 0] },
            { id: 'd2', label: 'Gate', kind: 'exit', world: [2, 0, 0] },
            { id: 'e1', label: 'Imp', kind: 'enemy', world: [0, 0, 0] },
        ],
    };
    const map = { viewBox: [100, 100], hysteresisMs: 0, layers: [layer] };
    const manifest = {
        schemaVersion: 1,
        gameId: 'sample-game',
        locations: { keep: { name: 'The Keep', map } },
    };
    fs.writeFileSync(path.join(mapsDir, 'sample-game', 'manifest.json'), JSON.stringify(manifest));
}
