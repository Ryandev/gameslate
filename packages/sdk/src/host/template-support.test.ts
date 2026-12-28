import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { initPlugin } from '../../build/init-plugin.mjs';
import { parseSupportFile, SDK_API } from '../index.js';
import { verifyOrWriteSupportDocs } from './index.js';

/* `gameslate-plugin init`'s template starts a plugin with its support record in a file. */

describe("the template's support record", () => {
    it('SUPPORT-10: starts a plugin with its support record in a file, and no YAML on its README', () => {
        const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-init-')), 'rec-plugin');
        initPlugin({
            dir,
            id: 'rec',
            name: 'Rec',
            sdkApi: SDK_API,
            sdkVersion: '9.9.9',
            coreVersion: '2.3.0',
        });
        const file = parseSupportFile(
            fs.readFileSync(path.join(dir, 'plugin/support.json'), 'utf8'),
        );
        expect(file.gameId).toBe('rec-game');
        expect(file.displayName).toBe('Rec');
        /* SUPPORT-07: a scaffold carries no picture, and no link to a game */
        expect(file.pictures).toEqual([]);
        expect(file.links).toEqual([]);
        const readme = fs.readFileSync(path.join(dir, 'plugin/README.md'), 'utf8');
        expect(readme.startsWith('---')).toBe(false);
        expect(readme).not.toContain('gameId:');
        expect(readme).toContain('<!-- gameslate:game-support:start -->');
        expect(readme).toContain('[Rec](README.md)');
        /* and its own check passes as it stands: the record, the README and the top table agree */
        expect(
            verifyOrWriteSupportDocs({
                gamesDir: path.join(dir, 'plugin'),
                topReadmePath: path.join(dir, 'README.md'),
            }),
        ).toMatchObject({ problems: [], reads: ['rec-game: read plugin/support.json'] });
    });
});
