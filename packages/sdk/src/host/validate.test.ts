import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SDK_API } from '../plugin-manifest.js';
import { validatePlugin } from './validate.js';

/* A built plugin with one game whose pack declares `declared` and whose registry map has a pin in
 * "keys", one in "secrets" and one with none. */
function builtPlugin(declared: string[]): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-validate-'));
    const catalogue = Object.fromEntries(
        ['items', 'counters', 'flagSets', 'inventoryLayouts', 'missions', 'collectibles']
            .concat(['reference', 'chips', 'pinRules'])
            .map(k => [k, []]),
    );
    const pinCategories = declared.map(id => ({ id, label: id, shownByDefault: true }));
    const pack = { id: 'g', title: 'G', world: { unitsPerMeter: 1 }, catalogue };
    const description = {
        id: 'demo',
        packs: [{ ...pack, catalogue: { ...catalogue, pinCategories } }],
        sources: [],
    };
    const code = `globalThis.__gs = { describe: () => ${JSON.stringify(JSON.stringify(description))} };\n`;
    fs.writeFileSync(path.join(dir, 'live.js'), code);
    const manifest = {
        id: 'demo',
        name: 'Demo',
        version: '1.0.0',
        sdkApi: SDK_API,
        testedWith: ['9.9.9'],
        code: { file: 'live.js', sha256: createHash('sha256').update(code).digest('hex') },
        games: [{ id: 'g', title: 'G' }],
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
    const game = path.join(dir, 'registry', 'games', 'g');
    fs.mkdirSync(path.join(game, 'maps'), { recursive: true });
    fs.writeFileSync(path.join(game, 'maps', 'a.svg'), '<svg><rect/></svg>');
    const pin = (id: string, category?: string) => ({ id, label: id, world: [0, 0, 0], category });
    const layer = {
        id: 'floor',
        name: 'Floor',
        priority: 0,
        rooms: [],
        svg: 'games/g/maps/a.svg',
        affine: [1, 0, 0, 0, 1, 0],
        headingOffsetDeg: 0,
        headingSign: 1,
        landmarks: [pin('a', 'keys'), pin('b', 'secrets'), pin('c')],
    };
    const registry = {
        schemaVersion: 1,
        gameId: 'g',
        requiresStateSchema: 2,
        title: 'G',
        capabilities: [],
        locations: { room: { name: 'Room', map: { viewBox: [1, 1], layers: [layer] } } },
        items: {},
    };
    fs.writeFileSync(path.join(game, 'manifest.json'), JSON.stringify(registry));
    return dir;
}

describe('validatePlugin', () => {
    it('passes a plugin whose registry pins name only declared categories', async () => {
        const v = await validatePlugin(builtPlugin(['keys', 'secrets']), { log: () => {} });
        expect(v.problems).toEqual([]);
        expect(v.report[0]).toBe(`demo 1.0.0 (contract ${SDK_API}): OK`);
    });

    /* Review fix: the pin problems hid the summary and the loader's warnings, labelled "refused". */
    it('reports an undeclared category as a problem, after the summary and warnings', async () => {
        const v = await validatePlugin(builtPlugin(['keys']), {
            coreVersion: '1.0.0',
            log: () => {},
        });
        expect(v.problems).toEqual([
            expect.stringMatching(/^pin category: g: 1 pin in category "secrets"/),
        ]);
        expect(v.report[0]).toMatch(/: loads, with the problems below$/);
        expect(v.report).toContainEqual('  registry: g');
        expect(v.report).toContainEqual(
            expect.stringMatching(/^ {2}warning: .*wasn't tested with core 1\.0\.0/),
        );
    });

    it('labels a plugin the core refuses as refused', async () => {
        const dir = builtPlugin([]);
        fs.appendFileSync(path.join(dir, 'live.js'), '// changed\n');
        expect(await validatePlugin(dir, { log: () => {} })).toEqual({
            report: [],
            problems: ["refused: live.js doesn't match its hash"],
        });
    });
});
