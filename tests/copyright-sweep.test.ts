import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reasonToLook, render, sweepFolder, sweepRepo } from '../tools/copyright-sweep.mjs';

const PNG = Buffer.from('\x89PNG\r\n\x1a\n made-up picture', 'latin1');
const outsideGit = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
};

let dir: string;
beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-copyright-sweep-'));
});
afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
});

const git = (...args: string[]) =>
    execFileSync('git', ['-C', dir, ...args], { env: outsideGit, encoding: 'utf8' });
const write = (name: string, bytes: Buffer | string) => {
    fs.writeFileSync(path.join(dir, name), bytes);
};
const commit = () => {
    git('add', '-A');
    git('-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'x');
};

describe('reasonToLook', () => {
    it.each([
        ['a picture under a source name', 'icons.ts', PNG, 'png'],
        ['a wav', 'a', Buffer.from('RIFF\0\0\0\0WAVEfmt ', 'latin1'), 'wav'],
        ['an N64 ROM', 'a', Buffer.from('\x80\x37\x12\x40rest', 'latin1'), 'n64-rom'],
        ['bytes of no known kind', 'a.json', Buffer.from('ab\0cd'), 'binary'],
        ['a picture written into code', 'a.ts', Buffer.from('A'.repeat(1500)), 'base64 in text'],
        ['a save by name', 'a.srm', Buffer.from('text'), 'by name'],
        ['a big table', 'a.json', Buffer.from('1, '.repeat(60_000)), 'large text'],
        ['ordinary code', 'a.ts', Buffer.from('const a = 1;'), undefined],
    ])('%s', (_what, name, bytes, why) => {
        expect(reasonToLook(name, bytes)).toBe(why);
    });
});

describe('sweepRepo', () => {
    it('finds a file deleted since, and one only on another branch', async () => {
        git('init', '-q', '-b', 'main');
        write('sprite.dat', PNG);
        write('kept.png', Buffer.concat([PNG, Buffer.from('kept')]));
        write('code.ts', 'const a = 1;');
        commit();
        fs.rmSync(path.join(dir, 'sprite.dat'));
        commit();
        git('checkout', '-q', '-b', 'other');
        write('other.bin', Buffer.concat([PNG, Buffer.from('other')]));
        commit();
        git('checkout', '-q', 'main');

        const { files, hits } = await sweepRepo(dir);
        expect(files).toBe(4);
        expect(hits.map(h => `${h.name} ${h.why} ${h.where}`).sort()).toEqual([
            'kept.png png now',
            'other.bin png history',
            'sprite.dat png history',
        ]);
    });

    it('reads files larger than one chunk without losing its place', async () => {
        git('init', '-q', '-b', 'main');
        write('big.bin', Buffer.concat([PNG, Buffer.alloc(3_000_000, 10)]));
        write('after.png', PNG);
        commit();
        const { hits } = await sweepRepo(dir);
        expect(hits.map(h => h.size).sort((a, b) => a - b)).toEqual([
            PNG.length,
            PNG.length + 3_000_000,
        ]);
    });

    it('refuses what it cannot fully read', async () => {
        await expect(sweepRepo(path.join(dir, 'missing'))).rejects.toThrow();
        git('init', '-q', '-b', 'main');
        write('a.ts', 'a');
        commit();
        write('a.ts', 'b');
        commit();
        const shallow = path.join(dir, 'shallow');
        execFileSync('git', ['clone', '-q', '--depth', '1', `file://${dir}`, shallow], {
            env: outsideGit,
        });
        await expect(sweepRepo(shallow)).rejects.toThrow(/shallow/);
    });
});

describe('sweepFolder', () => {
    it('reads every subfolder, and refuses an empty one', () => {
        expect(() => sweepFolder(dir)).toThrow(/no files/);
        fs.mkdirSync(path.join(dir, 'in/side'), { recursive: true });
        write('in/side/a.txt', PNG);
        write('b.ts', 'const b = 1;');
        const swept = sweepFolder(dir);
        expect(render('release', swept)).toBe(
            `== release: 2 files read, 1 to look at\npng\tnow\t${PNG.length}\t${path.join('in', 'side', 'a.txt')}`,
        );
    });
});
