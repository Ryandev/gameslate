import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { registryFile } from './http/file-routes.js';

/* two plugins, each carrying one game's registry data */
function plugins() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-registry-'));
    const registry = new Map<string, string>();
    for (const [plugin, game] of [
        ['a', 'g'],
        ['b', 'h'],
    ] as const) {
        const dir = path.join(root, plugin, 'registry');
        fs.mkdirSync(path.join(dir, 'games', game, 'maps'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'games', game, 'manifest.json'), '{}');
        fs.writeFileSync(path.join(dir, 'games', game, 'maps', 'x.svg'), '<svg/>');
        registry.set(game, dir);
    }
    return { root, registry };
}

describe('registryFile', () => {
    it("finds a game's files in the plugin that carries it", () => {
        const { root, registry } = plugins();
        expect(registryFile(registry, 'games/g/manifest.json')).toBe(
            path.join(root, 'a/registry/games/g/manifest.json'),
        );
        expect(registryFile(registry, 'games/h/maps/x.svg?r=2')).toBe(
            path.join(root, 'b/registry/games/h/maps/x.svg'),
        );
    });

    it.each([
        ['a game no plugin carries', 'games/z/manifest.json'],
        ['a file the game lacks', 'games/g/hints.json'],
        ["another game's file through ..", 'games/g/../h/manifest.json'],
        ["another game's file through %2e%2e", 'games/g/%2e%2e/h/manifest.json'],
        ["another plugin's file", 'games/g/../../../b/registry/games/h/manifest.json'],
        ['a path outside games/', 'index.json'],
        ['the game folder itself', 'games/g/'],
    ])('serves nothing for %s', (_, rel) => {
        expect(registryFile(plugins().registry, rel)).toBeNull();
    });

    it('follows no symlink out of the plugin, to a file or a folder; one inside it still serves (L6)', () => {
        const { root, registry } = plugins();
        const game = path.join(root, 'a/registry/games/g');
        const outside = path.join(root, 'outside');
        fs.mkdirSync(outside);
        fs.writeFileSync(path.join(outside, 'config.json'), '{"token":"secret"}');
        fs.symlinkSync(path.join(outside, 'config.json'), path.join(game, 'leak.json'));
        fs.symlinkSync(outside, path.join(game, 'leaks'));
        fs.symlinkSync(path.join(game, 'manifest.json'), path.join(game, 'alias.json'));
        expect(registryFile(registry, 'games/g/leak.json')).toBeNull();
        expect(registryFile(registry, 'games/g/leaks/config.json')).toBeNull();
        /* served under the name asked for, so its type follows that name */
        expect(registryFile(registry, 'games/g/alias.json')).toBe(path.join(game, 'alias.json'));
        expect(registryFile(registry, 'games/g/manifest.json')).toBe(
            path.join(game, 'manifest.json'),
        );
    });
});
