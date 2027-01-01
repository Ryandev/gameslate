import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/* deploy/put-node-on-pc.sh: the gaming PC gets the Node the releases ship, over an older one too. Why: on
 * 2027-01-01 that PC still ran v22.14.0, which can't do what opening a plugin asks of it, and neither the
 * installer nor the deploy looked. */

const fromRoot = (name: string) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const read = (name: string) => fs.readFileSync(fromRoot(name), 'utf8');
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const nodeSaying = (version: string) => `#!/bin/sh\necho ${version}\n`;
const program = (folder: string, name: string, text: string) => {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, name), text, { mode: 0o755 });
};

/* a Node release whose program says `version` */
function release(version: string): Buffer {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-node-release-'));
    program(path.join(folder, 'node/bin'), 'node', nodeSaying(version));
    spawnSync('tar', ['-czf', path.join(folder, 'node.tar.gz'), '-C', folder, 'node']);
    return fs.readFileSync(path.join(folder, 'node.tar.gz'));
}

interface Pc {
    /* each Node folder there, and what its program says */
    there?: Record<string, string>;
    download: Buffer;
    pinned?: string;
}

/* runs the script against a made-up PC: `ssh` runs the command here with the PC's home folder, and `curl`
 * hands out `download` */
function putNode({ there = {}, download, pinned = sha256(download) }: Pc) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mabel-put-node-'));
    const home = path.join(root, 'home');
    const mabel = path.join(home, '.local/share/mabel');
    fs.mkdirSync(mabel, { recursive: true });
    for (const [name, version] of Object.entries(there))
        program(path.join(mabel, name, 'bin'), 'node', nodeSaying(version));
    fs.mkdirSync(path.join(root, 'deploy/linux'), { recursive: true });
    fs.copyFileSync(fromRoot('deploy/put-node-on-pc.sh'), path.join(root, 'deploy/put.sh'));
    fs.writeFileSync(
        path.join(root, 'deploy/linux/node-pin'),
        `v2.0.0 node-v2.0.0-linux-x64.tar.gz ${pinned}\n`,
    );
    fs.writeFileSync(path.join(root, 'download'), download);
    const bin = path.join(root, 'bin');
    program(bin, 'ssh', `#!/bin/sh\nHOME="${home}" exec bash -c "$2"\n`);
    program(
        bin,
        'curl',
        `#!/bin/sh\ntouch "${root}/fetched"\nwhile [ "$1" != -o ]; do shift; done\ncp "${root}/download" "$2"\n`,
    );
    const run = spawnSync('bash', [path.join(root, 'deploy/put.sh'), 'someone@pc'], {
        encoding: 'utf8',
        env: { PATH: `${bin}:${process.env.PATH ?? ''}` },
    });
    const node = path.join(mabel, 'node/bin/node');
    return {
        status: run.status,
        stderr: run.stderr,
        fetched: fs.existsSync(path.join(root, 'fetched')),
        version: fs.existsSync(node) ? spawnSync(node, { encoding: 'utf8' }).stdout.trim() : null,
        left: fs.readdirSync(mabel),
    };
}

describe("the gaming PC's Node", () => {
    it('is the one the releases ship: no script here names a version of its own', () => {
        expect(read('deploy/linux/node-pin')).toMatch(
            /^v[\d.]+ node-v[\d.]+-linux-x64\.tar\.gz [0-9a-f]{64}\n$/,
        );
        for (const name of ['put-node-on-pc.sh', 'install-chimeraos.sh'])
            expect(read(`deploy/${name}`)).not.toMatch(/\bv\d+\.\d+\.\d+/);
    });

    it.each([
        ['the deploy', 'tools/deploy-chimeraos.mjs', "'deploy/put-node-on-pc.sh'), [host]"],
        ['the installer', 'deploy/install-chimeraos.sh', 'deploy/put-node-on-pc.sh" "$HOST"'],
    ])('is put there by %s before the bundle that needs it', (_who, name, call) => {
        const script = read(name);
        expect(script).toContain(call);
        expect(script.indexOf(call)).toBeLessThan(script.indexOf('dist/mabel.mjs'));
    });

    it('takes the place of an older one', () => {
        const done = putNode({ there: { node: 'v1.0.0' }, download: release('v2.0.0') });
        expect(done).toMatchObject({ status: 0, stderr: '', version: 'v2.0.0', left: ['node'] });
    });

    it('is put there when there is none', () => {
        expect(putNode({ download: release('v2.0.0') })).toMatchObject({
            status: 0,
            version: 'v2.0.0',
            left: ['node'],
        });
    });

    it('is left alone, with nothing fetched, when it is already the right one', () => {
        const done = putNode({ there: { node: 'v2.0.0' }, download: Buffer.from('not node') });
        expect(done).toMatchObject({ status: 0, fetched: false, version: 'v2.0.0' });
    });

    it.each([
        ['does not match its sum', release('v2.0.0'), '0'.repeat(64), 'pinned sha256'],
        ['does not unpack', Buffer.from('not a tarball'), undefined, 'tar'],
        ['does not run here', release('something else'), undefined, "doesn't run on this PC"],
    ])('stays the old one when the new one %s', (_why, download, pinned, said) => {
        const done = putNode({ there: { node: 'v1.0.0' }, download, pinned });
        expect(done.status).not.toBe(0);
        expect(done.stderr).toContain(said);
        expect(done).toMatchObject({ version: 'v1.0.0', left: ['node'] });
    });

    it('comes back after a run cut off between its two moves, even with no new one to be had', () => {
        const done = putNode({
            there: { 'node.old': 'v1.0.0', 'node.new': 'v2.0.0' },
            download: Buffer.from('nothing'),
            pinned: '0'.repeat(64),
        });
        expect(done.status).not.toBe(0);
        expect(done).toMatchObject({ version: 'v1.0.0', left: ['node'] });
    });
});
