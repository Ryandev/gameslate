import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { stalePluginBuild } from './built-plugin.js';

function checkout(pinned: string, built: string): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-built-'));
    fs.writeFileSync(
        path.join(root, 'plugins.lock.json'),
        JSON.stringify({ plugins: [{ id: 'p', version: pinned }] }),
    );
    fs.mkdirSync(path.join(root, 'dist/plugins/p'), { recursive: true });
    fs.writeFileSync(
        path.join(root, 'dist/plugins/p/manifest.json'),
        JSON.stringify({ id: 'p', version: built }),
    );
    return root;
}

describe('the built plugin against its pin', () => {
    it('DEMO-43: a dist build older than the pin is named, with "run yarn build first"', () => {
        const message = stalePluginBuild(checkout('0.10.4', '0.10.3'), 'p');
        expect(message).toContain(
            'dist/plugins/p is 0.10.3 but plugins.lock.json pins 0.10.4: run yarn build first',
        );
        expect(message).toContain('GAMESLATE_LOCAL_PLUGINS');
    });

    it('DEMO-43: a build at the pinned version passes', () => {
        expect(stalePluginBuild(checkout('0.10.4', '0.10.4'), 'p')).toBeNull();
    });

    it("REMOTE-35: with an unreleased build named, that build's version passes, bumped past the pin, and the pin's doesn't", () => {
        expect(stalePluginBuild(checkout('0.10.4', '0.10.5'), 'p', '0.10.5')).toBeNull();
        expect(stalePluginBuild(checkout('0.10.4', '0.10.4'), 'p', '0.10.5')).toContain(
            'dist/plugins/p is 0.10.4, not the unreleased 0.10.5',
        );
    });
});
