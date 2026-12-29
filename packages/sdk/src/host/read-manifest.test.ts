import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readPluginManifest } from './inspect.js';

/* SETTINGS-50, SETTINGS-832: the player reads the contract, not the schema's words */
const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe('readPluginManifest: a manifest of another contract', () => {
    it('says exactly "built for plugin contract 4, this core speaks 5" for a real contract-4 shape, unknown key and all', () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-contract-'));
        dirs.push(dir);
        fs.writeFileSync(
            path.join(dir, 'manifest.json'),
            JSON.stringify({
                id: 'demo',
                name: 'Demo',
                version: '1.0.0',
                sdkApi: 4,
                retiredKey: 'x',
                games: [{ id: 'g', title: 'G', builds: [{ id: 'NTST.2', name: 'G' }] }],
            }),
        );
        expect(readPluginManifest(dir)).toEqual({
            problem: 'built for plugin contract 4, this core speaks 5',
        });
    });
});
