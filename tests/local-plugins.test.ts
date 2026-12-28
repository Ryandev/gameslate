import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    installLocalPlugins,
    localPluginDirs,
    notInstalled,
    packLocalPlugins,
} from '../tools/local-plugins.mjs';
import { MAX_PLUGINS_BYTES, parsePlugins } from '../tools/remote-check-plugins.mjs';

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

describe('a build folder that is itself a link', () => {
    const linkTo = (dir: string, ...at: string[]) => {
        const link = path.join(tmp(), ...at);
        fs.mkdirSync(path.dirname(link), { recursive: true });
        fs.symlinkSync(dir, link);
        return link;
    };

    it('REMOTE-32: is judged by the folder it leads to, not by its own name', () => {
        const private_ = path.join(tmp(), 'private');
        fs.mkdirSync(private_);
        fs.writeFileSync(path.join(private_, 'manifest.json'), '{"id":"p","version":"0.1.0"}');
        expect(() => packLocalPlugins([linkTo(private_, 'dist', 'p')])).toThrow(
            /isn't a dist\/p: not sent/,
        );
        expect(packLocalPlugins([linkTo(built('p'), 'any-name')]).builds).toEqual([
            { id: 'p', version: '0.1.0' },
        ]);
    });

    it('REMOTE-32: is installed as the files, never as a link the daemon would follow', () => {
        const out = tmp();
        installLocalPlugins([linkTo(built('p'), 'dist', 'p')], out, () => {});
        expect(fs.lstatSync(path.join(out, 'p')).isDirectory()).toBe(true);
    });
});

describe('whether dist/plugins here is the builds named', () => {
    it('REMOTE-35: only when each is installed, file for file', () => {
        const [p, q] = [built('p', { 'a/live.js': 'one' }), built('q')];
        const out = tmp();
        expect(notInstalled([p], out)).toMatch(/p 0\.1\.0 .*build here first/);
        installLocalPlugins([p, q], out, () => {});
        expect(notInstalled([p, q], out)).toBeUndefined();
        expect(notInstalled([], tmp())).toBeUndefined();
        /* the same version, other bytes: the pin's release, or a build from before */
        fs.writeFileSync(path.join(p, 'a/live.js'), 'two');
        expect(notInstalled([q, p], out)).toMatch(/dist\/plugins\/p here isn't/);
        installLocalPlugins([p], out, () => {});
        expect(notInstalled([p], out)).toBeUndefined();
        fs.writeFileSync(path.join(out, 'p', 'extra.js'), 'x');
        expect(notInstalled([p], out)).toMatch(/dist\/plugins\/p here isn't/);
    });
});

describe('local plugins sent to the gaming PC', () => {
    it('REMOTE-32: holds each dist/<id> folder whole, and nothing of the repo beside it', () => {
        const dir = built('p', { 'live.js': 'code', 'registry/games/g/a.json': '{}' });
        const repo = path.dirname(path.dirname(dir));
        fs.writeFileSync(path.join(repo, '.env.local'), 'SECRET=1');
        fs.mkdirSync(path.join(repo, 'private'));
        fs.writeFileSync(path.join(repo, 'private', 'notes.txt'), 'mine');
        fs.writeFileSync(path.join(repo, 'dist', 'stray.txt'), 'stray');
        const { builds, plugins, text } = packLocalPlugins([dir]);
        expect(builds).toEqual([{ id: 'p', version: '0.1.0' }]);
        expect(plugins).toEqual(parsePlugins(text));
        const [sent] = parsePlugins(text);
        expect(sent?.id).toBe('p');
        expect(sent?.files.map(f => f.path).sort()).toEqual([
            'live.js',
            'manifest.json',
            'registry/games/g/a.json',
        ]);
        const live = sent?.files.find(f => f.path === 'live.js');
        expect(Buffer.from(live?.base64 ?? '', 'base64').toString()).toBe('code');
    });

    it("REMOTE-32: refuses a folder that isn't dist/<id>, such as a repo's plugin/ with its manifest", () => {
        const source = path.join(tmp(), 'plugin');
        fs.mkdirSync(source);
        fs.writeFileSync(path.join(source, 'manifest.json'), '{"id":"p","version":"0.1.0"}');
        expect(() => packLocalPlugins([source])).toThrow(/isn't a dist\/p: not sent/);
        const elsewhere = path.join(tmp(), 'p');
        fs.renameSync(source, elsewhere);
        expect(() => packLocalPlugins([elsewhere])).toThrow(/isn't a dist\/p: not sent/);
    });

    it('REMOTE-32: refuses a symlink, a dot file, no manifest and an id named twice', () => {
        const linked = built('p');
        fs.symlinkSync('/etc/hostname', path.join(linked, 'link.json'));
        expect(() => packLocalPlugins([linked])).toThrow(/holds a symlink, link\.json/);
        expect(() => packLocalPlugins([built('p', { 'a/.env.local': 'X=1' })])).toThrow(
            /"a\/\.env\.local" is refused/,
        );
        expect(() => packLocalPlugins([tmp()])).toThrow(/no manifest\.json/);
        expect(() => packLocalPlugins([built('p'), built('p')])).toThrow(/named twice/);
    });

    it('REMOTE-32: refuses builds over the size limit', () => {
        const dir = built('p');
        fs.writeFileSync(path.join(dir, 'big.bin'), Buffer.alloc(MAX_PLUGINS_BYTES));
        expect(() => packLocalPlugins([dir])).toThrow(/bytes to send, over/);
    });
});
