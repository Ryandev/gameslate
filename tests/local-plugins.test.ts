import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { installLocalPlugins, localPluginDirs } from '../tools/local-plugins.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gs-local-plugins-'));

function built(id: string, extra: Record<string, string> = {}): string {
    const dir = path.join(tmp(), 'dist', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ id, version: '0.1.0' }));
    for (const [rel, text] of Object.entries(extra)) {
        fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
        fs.writeFileSync(path.join(dir, rel), text);
    }
    return dir;
}

describe('local plugins', () => {
    it('lists the folders the variable names', () => {
        expect(localPluginDirs(undefined)).toEqual([]);
        expect(localPluginDirs('/home/user/a/dist/a:/home/user/b/dist/b')).toEqual([
            '/home/user/a/dist/a',
            '/home/user/b/dist/b',
        ]);
    });

    it('copies each built plugin over the preset of the same id, registry included', () => {
        const out = tmp();
        fs.mkdirSync(path.join(out, 'p'));
        fs.writeFileSync(path.join(out, 'p', 'old.js'), 'released');
        const lines: string[] = [];
        const dir = built('p', { 'registry/games/g/manifest.json': '{}' });
        expect(installLocalPlugins([dir], out, l => lines.push(l))).toEqual(['p']);
        expect(fs.existsSync(path.join(out, 'p', 'old.js'))).toBe(false);
        expect(fs.existsSync(path.join(out, 'p', 'registry/games/g/manifest.json'))).toBe(true);
        expect(lines.join('\n')).toMatch(/Local plugin p 0\.1\.0/);
    });

    it('refuses a folder that is not a built plugin', () => {
        expect(() => installLocalPlugins([tmp()], tmp(), () => {})).toThrow(/no manifest\.json/);
        const bad = built('p');
        fs.writeFileSync(path.join(bad, 'manifest.json'), JSON.stringify({ id: '../x' }));
        expect(() => installLocalPlugins([bad], tmp(), () => {})).toThrow(/no valid id/);
    });

    it('refuses a built plugin holding a symlink, naming it, and copies nothing (L6)', () => {
        const dir = built('p', { 'registry/games/g/manifest.json': '{}' });
        const secret = path.join(tmp(), 'config.json');
        fs.writeFileSync(secret, '{"token":"secret"}');
        fs.symlinkSync(secret, path.join(dir, 'registry/games/g/leak.json'));
        const out = tmp();
        expect(() => installLocalPlugins([dir], out, () => {})).toThrow(
            /holds a symlink, registry\/games\/g\/leak\.json/,
        );
        expect(fs.existsSync(path.join(out, 'p'))).toBe(false);
    });
});
