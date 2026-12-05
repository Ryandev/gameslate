import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { pluginRsyncs } from '../tools/deploy-plugins.mjs';

describe('deploy: plugins', () => {
    it('syncs each built plugin into its own folder, never the whole plugins folder', () => {
        const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'plugins-'));
        fs.mkdirSync(path.join(dist, 'idtech1'));
        fs.mkdirSync(path.join(dist, 'perfect-dark'));
        fs.writeFileSync(path.join(dist, 'stray.txt'), '');
        const remote = 'pc:~/.local/share/gameslate/plugins';
        const calls = pluginRsyncs(dist, remote);
        expect(calls.map(c => c.at(-1)).sort()).toEqual([
            `${remote}/idtech1/`,
            `${remote}/perfect-dark/`,
        ]);
        /* a --delete onto the plugins folder itself would remove the PC's other plugins */
        expect(calls.some(c => c.includes(`${remote}/`))).toBe(false);
    });
});
